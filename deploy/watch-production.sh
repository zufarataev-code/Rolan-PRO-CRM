#!/usr/bin/env bash
set -uo pipefail

APP_DIR="/home/runcloud/webapps/rolanpro-crm"
RUNTIME_DIR="/home/runcloud/rolanpro-runtime"
RELEASES_DIR="/home/runcloud/rolanpro-crm-releases"
# GitHub Actions builds each release (.next) and uploads it here as
# <sha>.tar.gz plus <sha>.tar.gz.sha256, before production advances to that
# commit. The watcher then skips the 10-15 minute on-server Next.js build that
# pushed the 2-core droplet into overload. A missing or bad archive falls back
# to the on-server build.
PREBUILT_DIR="${ROLANPRO_PREBUILT_DIR:-/home/runcloud/rolanpro-crm-prebuilt}"
# Archives older than this (minutes) are removed after a successful release.
PREBUILT_KEEP_MINUTES=2880
# Dec 13 2026: the server's checkout can move to a merged commit minutes after
# the merge, before GitHub has built it (every merge on Dec 13 was then built on
# the server again). A new commit without its archive waits this long (seconds)
# for GitHub's build; the CRM keeps serving the current release meanwhile.
# Only after that does the server build it itself.
PREBUILT_WAIT_SECONDS="${ROLANPRO_PREBUILT_WAIT_SECONDS:-1800}"
STATE_FILE="/home/runcloud/.rolanpro-crm-active-release"
ENV_BACKUP="/home/runcloud/.rolanpro-crm.env.production.local"
POLL_SECONDS=15
TICK_SECONDS=5
BACKUP_DIR="/home/runcloud/backups/crm-db"
HEALTH_PATH="/api/health"
# Zero-pause deploys: deploy/port-switch.mjs owns the port nginx proxies to
# (3000) and forwards to the active release, which runs on 3001 or 3002. A new
# release starts on the free port, is health-checked there, traffic is moved,
# and only then the old release stops. UPSTREAM_FILE holds the active release
# port; while it is missing the watcher runs a release directly on port 3000
# (the pre-switch layout, kept as the fallback).
PROXY_PORT=3000
BACKEND_PORTS="3001 3002"
UPSTREAM_FILE="/home/runcloud/.rolanpro-crm-upstream-port"
PROXY_SCRIPT="port-switch.mjs"
# Requests already sent to the old release get this long to finish.
SWITCH_DRAIN_SECONDS=10
# Releases (Dec 10 2026, owner's rule): every deploy is a numbered release and
# the previous one can come back in one step. Built releases stay on disk (the
# active one plus the newest others, KEEP_RELEASES in total), so going back is
# a port switch of seconds, with no rebuild. deploy/rollback.sh writes the
# wanted commit into SWITCH_REQUEST_FILE; the watcher switches and writes the
# outcome into SWITCH_RESULT_FILE. While HOLD_FILE names the commit production
# went back from, that commit is not deployed again; the next merged commit is.
# Every migration is copied into APPLIED_MIGRATIONS_DIR just before it runs, so
# a rollback is checked against what the database has seen, not only against
# the release serving now.
KEEP_RELEASES="${ROLANPRO_KEEP_RELEASES:-3}"
HISTORY_FILE="/home/runcloud/.rolanpro-crm-release-history"
SWITCH_REQUEST_FILE="/home/runcloud/.rolanpro-crm-switch-request"
SWITCH_RESULT_FILE="/home/runcloud/.rolanpro-crm-switch-result"
HOLD_FILE="/home/runcloud/.rolanpro-crm-hold"
APPLIED_MIGRATIONS_DIR="/home/runcloud/.rolanpro-crm-applied-migrations"
HEALTH_FAILURES_BEFORE_RESTART=3
# Runtime heap cap: when the CRM leaks or a huge payload arrives, Node dies and
# this watcher restarts it, instead of the kernel OOM-killer picking a victim
# (possibly PostgreSQL) while the whole droplet swaps.
NEXT_MAX_OLD_SPACE_MB="${ROLANPRO_NEXT_MAX_OLD_SPACE_MB:-1024}"
# A failed release build is retried after this pause, not on every poll: an
# endless npm ci + next build loop kept the 4 GB droplet in swap.
DEPLOY_RETRY_SECONDS=300

export PATH="$RUNTIME_DIR/bin:$PATH"
export NODE_ENV="production"

child_pid=""
proxy_pid=""
active_dir=""
active_sha=""
# Port of the active release behind the switch; empty = release on port 3000.
active_port=""
health_failures=0
restart_failures=0
next_restart_at=0
last_health_check_at=0
guarded_job=""
failed_deploy_sha=""
failed_deploy_at=0
SELF_PATH="$(readlink -f "${BASH_SOURCE[0]}")"
SELF_HASH="$(sha256sum "$SELF_PATH" | cut -d' ' -f1)"

log() {
  printf '[%s] %s\n' "$(date -u +'%Y-%m-%dT%H:%M:%SZ')" "$*"
}

now_epoch() {
  date +%s
}

# Port the active release itself listens on.
serving_port() {
  printf '%s' "${active_port:-$PROXY_PORT}"
}

# HTTP status of the health endpoint on a port (default: the active release);
# "000" when nothing answers there.
health_status() {
  local port="${1:-$(serving_port)}" code
  code="$(curl --silent --output /dev/null --write-out '%{http_code}' --max-time 5 "http://127.0.0.1:${port}${HEALTH_PATH}" 2>/dev/null)"
  printf '%s' "${code:-000}"
}

# The Next.js process answers HTTP. 503 means "running, database unreachable":
# restarting Next.js would not fix that, so it counts as answering. An older
# release without /api/health answers 404 or a redirect, which also counts.
server_answers() {
  case "$(health_status "$@")" in
    000|502|504) return 1 ;;
    *) return 0 ;;
  esac
}

process_rss_mb() {
  awk '/^VmRSS:/ { printf "%d", $2 / 1024 }' "/proc/$1/status" 2>/dev/null || printf '?'
}

log_memory() {
  local summary
  summary="$(free -m 2>/dev/null | awk '/^Mem:/ { printf "RAM used %s/%s MB", $3, $2 } /^Swap:/ { printf ", swap used %s/%s MB", $3, $2 }')"
  [ -n "$summary" ] && log "Memory: $summary"
  return 0
}

# Reaps a finished Next.js process and records why it stopped.
note_child_exit() {
  local pid="$1" rc
  wait "$pid" 2>/dev/null
  rc=$?
  if [ "$rc" -eq 127 ]; then
    log "Next.js process $pid stopped (exit code unknown: process adopted after watcher re-exec)"
  elif [ "$rc" -gt 128 ]; then
    log "Next.js process $pid was killed by signal $((rc - 128)) (exit code $rc)"
  else
    log "Next.js process $pid exited with code $rc"
  fi
}

restart_delay() {
  case "$1" in
    1) echo 5 ;;
    2) echo 15 ;;
    3) echo 30 ;;
    4) echo 60 ;;
    *) echo 120 ;;
  esac
}

# Keeps the active release serving. Called every tick of the main loop and
# while a release builds, so the CRM is never left down until the next commit:
#  - a dead process is restarted, with growing pauses between failed attempts
#    and no limit on the number of attempts;
#  - a live process that stops answering HTTP three checks in a row is
#    restarted too.
supervise_next() {
  local now delay pid
  if [ -z "$active_dir" ] || [ ! -f "$active_dir/.next/BUILD_ID" ]; then
    return 0
  fi
  now="$(now_epoch)"
  supervise_proxy

  if [ -n "$child_pid" ] && ! kill -0 "$child_pid" 2>/dev/null; then
    log "Next.js exited unexpectedly"
    note_child_exit "$child_pid"
    log_memory
    child_pid=""
    health_failures=0
  fi

  if [ -z "$child_pid" ]; then
    if [ "$now" -lt "$next_restart_at" ]; then
      return 0
    fi
    log "Restarting Next.js (attempt $((restart_failures + 1)))"
    clear_stale_next "$(serving_port)"
    if start_next "$active_dir" "$(serving_port)"; then
      return 0
    fi
    restart_failures=$((restart_failures + 1))
    delay="$(restart_delay "$restart_failures")"
    next_restart_at=$(( $(now_epoch) + delay ))
    log "Next.js restart failed; next attempt in ${delay}s"
    return 0
  fi

  if [ $((now - last_health_check_at)) -lt "$POLL_SECONDS" ]; then
    return 0
  fi
  last_health_check_at="$now"
  if server_answers; then
    health_failures=0
    return 0
  fi

  health_failures=$((health_failures + 1))
  log "Next.js did not answer the health check ($health_failures/$HEALTH_FAILURES_BEFORE_RESTART)"
  if [ "$health_failures" -ge "$HEALTH_FAILURES_BEFORE_RESTART" ]; then
    pid="$child_pid"
    log "Next.js process $pid is unresponsive (RSS $(process_rss_mb "$pid") MB); restarting"
    log_memory
    stop_next
    clear_stale_next "$(serving_port)"
    health_failures=0
    next_restart_at=0
  fi
}

# Keeps the port switch running while releases sit behind it. The release
# keeps serving on its own port meanwhile; nginx only sees a short gap.
supervise_proxy() {
  if [ -z "$active_port" ] || proxy_running; then
    return 0
  fi
  if [ -n "$proxy_pid" ]; then
    log "Port switch exited unexpectedly"
    note_child_exit "$proxy_pid"
    proxy_pid=""
  fi
  clear_stale_next "$PROXY_PORT"
  write_upstream "$active_port"
  start_proxy || log "Port switch restart failed; retrying on the next check"
}

# Runs a long build step in the background while the active release stays
# supervised, so a crash during a 10-15 minute build is repaired within
# seconds instead of after the build.
run_guarded() {
  local rc
  "$@" &
  guarded_job=$!
  while kill -0 "$guarded_job" 2>/dev/null; do
    sleep 2
    supervise_next
  done
  wait "$guarded_job"
  rc=$?
  guarded_job=""
  return "$rc"
}

# True while a pid exists and has not already exited (a zombie counts as gone).
process_running() {
  local state
  state="$(ps -o stat= -p "$1" 2>/dev/null | tr -d ' ')"
  [ -n "$state" ] && [ "${state#Z}" = "$state" ]
}

# Prints a pid and all of its descendants (children first found, then theirs).
process_tree() {
  local pid child
  for pid in "$@"; do
    echo "$pid"
    for child in $(pgrep -P "$pid" 2>/dev/null); do
      process_tree "$child"
    done
  done
}

# Stops the whole guarded build (wrapper, npm, prisma, next build), not only
# the wrapper, so a replacement watcher never builds on top of a leftover one.
stop_guarded_job() {
  local pids pid waited=0
  if [ -n "$guarded_job" ]; then
    pids="$(process_tree "$guarded_job")"
    for pid in $pids; do
      kill -TERM "$pid" 2>/dev/null || true
    done
    while [ "$waited" -lt 10 ]; do
      local alive=""
      for pid in $pids; do
        if process_running "$pid"; then
          alive="yes"
        fi
      done
      [ -z "$alive" ] && break
      sleep 1
      waited=$((waited + 1))
    done
    for pid in $pids; do
      kill -KILL "$pid" 2>/dev/null || true
    done
    wait "$guarded_job" 2>/dev/null || true
  fi
  guarded_job=""
}

in_dir() {
  local dir="$1"
  shift
  (cd "$dir" && "$@")
}

# Builds yield CPU and disk to the live CRM and PostgreSQL.
low_priority() {
  if command -v ionice >/dev/null 2>&1; then
    nice -n 10 ionice -c2 -n7 "$@"
  else
    nice -n 10 "$@"
  fi
}

# Frees a port held by a process this watcher does not know (left over from a
# previous watcher). Default: port 3000.
clear_stale_next() {
  local port="${1:-$PROXY_PORT}"
  if ! fuser -s "$port/tcp"; then
    return 0
  fi

  log "Stopping stale process on port $port"
  fuser -k -TERM "$port/tcp" >/dev/null 2>&1 || true

  for _ in $(seq 1 15); do
    fuser -s "$port/tcp" || return 0
    sleep 1
  done

  fuser -k -KILL "$port/tcp" >/dev/null 2>&1 || true
}

# TERM, up to 30 s to finish, then KILL. Checked every 0.2 s: during the
# first move behind the port switch, port 3000 is closed until this returns.
stop_process() {
  local pid="$1"
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null || return 0
  kill "$pid" 2>/dev/null || true

  for _ in $(seq 1 150); do
    process_running "$pid" || break
    sleep 0.2
  done

  kill -9 "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
}

stop_next() {
  if [ -n "$child_pid" ] && kill -0 "$child_pid" 2>/dev/null; then
    log "Stopping Next.js process $child_pid"
    stop_process "$child_pid"
  fi

  child_pid=""
}

proxy_running() {
  [ -n "$proxy_pid" ] && kill -0 "$proxy_pid" 2>/dev/null
}

stop_proxy() {
  if proxy_running; then
    log "Stopping port switch $proxy_pid"
    stop_process "$proxy_pid"
  fi
  proxy_pid=""
}

# Points the port switch at a release port. Replaced with mv, so the switch
# never reads a half-written file.
write_upstream() {
  local temporary="${UPSTREAM_FILE}.tmp"
  printf '%s\n' "$1" >"$temporary" && mv "$temporary" "$UPSTREAM_FILE"
}

# The release port that is not in use by the active release.
next_backend_port() {
  local port
  for port in $BACKEND_PORTS; do
    if [ "$port" != "$active_port" ]; then
      printf '%s' "$port"
      return 0
    fi
  done
}

# Starts the port switch on port 3000; the target file must already point at
# a healthy release. Healthy = a health check through the switch answers.
start_proxy() {
  local script
  script="$(dirname "$SELF_PATH")/$PROXY_SCRIPT"
  if [ ! -f "$script" ]; then
    log "Port switch script is missing: $script"
    return 1
  fi

  log "Starting port switch on port $PROXY_PORT"
  PORT_SWITCH_LISTEN_PORT="$PROXY_PORT" PORT_SWITCH_TARGET_FILE="$UPSTREAM_FILE" \
    node "$script" &
  proxy_pid=$!

  for _ in $(seq 1 15); do
    if ! kill -0 "$proxy_pid" 2>/dev/null; then
      note_child_exit "$proxy_pid"
      proxy_pid=""
      return 1
    fi
    if server_answers "$PROXY_PORT"; then
      log "Port switch is serving port $PROXY_PORT (pid $proxy_pid)"
      return 0
    fi
    sleep 1
  done

  stop_proxy
  return 1
}

# Starts a release and sets child_pid. With a port it listens only on
# 127.0.0.1:<port> behind the port switch; without one it listens on port
# 3000 itself (fallback layout).
start_next() {
  local release_dir="$1"
  local listen_port="${2:-$PROXY_PORT}"
  local listen_host="0.0.0.0"
  [ "$listen_port" = "$PROXY_PORT" ] || listen_host="127.0.0.1"

  log "Starting Next.js from $release_dir on port $listen_port"
  (
    cd "$release_dir" || exit 1
    # Secrets can be rotated independently of a code release. Always load the
    # canonical protected environment immediately before starting Next.js so a
    # prebuilt release never inherits stale variables from the long-running
    # watcher process or an older copied .env.production.local file.
    set -a
    # shellcheck disable=SC1090
    . "$ENV_BACKUP" || exit 1
    set +a
    case " ${NODE_OPTIONS:-} " in
      *--max-old-space-size*) ;;
      *) export NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--max-old-space-size=$NEXT_MAX_OLD_SPACE_MB" ;;
    esac
    exec ./node_modules/.bin/next start -H "$listen_host" -p "$listen_port"
  ) &
  child_pid=$!

  for _ in $(seq 1 60); do
    if ! kill -0 "$child_pid" 2>/dev/null; then
      note_child_exit "$child_pid"
      child_pid=""
      return 1
    fi

    if server_answers "$listen_port"; then
      sleep 1
      if kill -0 "$child_pid" 2>/dev/null; then
        log "Next.js is healthy on port $listen_port (pid $child_pid)"
        health_failures=0
        restart_failures=0
        next_restart_at=0
        return 0
      fi
    fi

    sleep 1
  done

  stop_next
  return 1
}

wait_for_database() {
  for attempt in $(seq 1 60); do
    if pg_isready -h 127.0.0.1 -p 5433 -d rolanpro >/dev/null 2>&1; then
      return 0
    fi

    if [ "$attempt" -eq 60 ]; then
      log "PostgreSQL did not become ready in time"
      return 1
    fi

    sleep 1
  done
}

# Connection details reach libpq through the environment of a subshell
# (readable only by this user), never through argv where `ps` shows them.
pg_dump_from_env() {
  local file="$1"
  (
    set -a
    . "$ENV_BACKUP" || exit 1
    set +a
    eval "$(python3 -c '
import os, shlex, urllib.parse as u
p = u.urlsplit(os.environ["DATABASE_URL"])
q = dict(u.parse_qsl(p.query))
vals = {"PGHOST": p.hostname or q.get("host", ""), "PGPORT": str(p.port or ""), "PGUSER": u.unquote(p.username or ""), "PGPASSWORD": u.unquote(p.password or ""), "PGDATABASE": u.unquote(p.path.lstrip("/"))}
for k, v in vals.items():
    if v: print("export %s=%s" % (k, shlex.quote(v)))
')" || exit 1
    unset DATABASE_URL
    [ -n "${PGHOST:-}" ] && [ -n "${PGDATABASE:-}" ] || exit 1
    pg_dump --format=custom --no-owner --no-privileges --file="$file"
  )
}

backup_database() {
  local sha="$1"
  local backup_dir="$BACKUP_DIR"
  local name partial
  install -d -m 700 "$backup_dir" || return 1
  # A failed migration is retried on the next poll. The first dump of this
  # commit is the clean pre-migration state: keep it, never replace it with a
  # dump of a half-migrated database (and never let retries rotate it out).
  # Keyed by the full commit hash: short prefixes are not guaranteed unique.
  if ls "$backup_dir"/rolanpro-*-"${sha}"-premigrate.dump >/dev/null 2>&1; then
    log "Pre-migration backup for ${sha:0:7} already exists; keeping the first one"
    return 0
  fi
  name="rolanpro-$(date -u +%Y%m%dT%H%M%SZ)-${sha}-premigrate.dump"
  partial="$backup_dir/.partial-$name"
  # Only one watcher runs: any partial left by an interrupted dump is garbage.
  rm -f "$backup_dir"/.partial-*
  if ! pg_dump_from_env "$partial" \
    || ! chmod 600 "$partial" \
    || ! test -s "$partial" \
    || ! pg_restore --list "$partial" > /dev/null; then
    rm -f "$partial"
    return 1
  fi
  mv "$partial" "$backup_dir/$name" || return 1
  log "Database backup before migrations: $backup_dir/$name"
  ls -1t "$backup_dir"/rolanpro-*.dump | tail -n +31 | xargs -r rm -f
  return 0
}

# Unpacks the .next built by GitHub Actions for $sha into $target. Returns 1
# (leaving no .next behind) when the archive is missing, its checksum does not
# match, or it was built from another commit; the caller then builds locally.
use_prebuilt_release() {
  local sha="$1"
  local target="$2"
  local archive="$PREBUILT_DIR/$sha.tar.gz"
  local checksum_file="$archive.sha256"
  local expected actual built_from

  if [ ! -f "$archive" ] || [ ! -f "$checksum_file" ]; then
    log "No GitHub-built release for $sha; building on the server"
    return 1
  fi

  expected="$(awk '{print $1; exit}' "$checksum_file" 2>/dev/null)"
  actual="$(sha256sum "$archive" 2>/dev/null | awk '{print $1}')"
  if [ -z "$expected" ] || [ "$expected" != "$actual" ]; then
    log "GitHub-built release for $sha failed its checksum; building on the server"
    rm -f -- "$archive" "$checksum_file"
    return 1
  fi

  rm -rf -- "$target/.next"
  if ! run_guarded low_priority tar -xzf "$archive" -C "$target" .next; then
    log "Could not unpack GitHub-built release for $sha; building on the server"
    rm -rf -- "$target/.next"
    return 1
  fi

  built_from="$(cat "$target/.next/ROLANPRO_COMMIT" 2>/dev/null)"
  if [ ! -f "$target/.next/BUILD_ID" ] || [ "$built_from" != "$sha" ]; then
    log "GitHub-built release for $sha is incomplete or from another commit; building on the server"
    rm -rf -- "$target/.next"
    return 1
  fi

  return 0
}

# True while $sha should keep waiting for its GitHub-built archive: no archive
# yet, not built before, and the wait for this commit has not run out. A newer
# commit starts its own wait. Does not block: the main loop keeps supervising.
prebuilt_wait_sha=""
prebuilt_wait_since=0
prebuilt_is_pending() {
  local sha="$1" now

  if [ -f "$PREBUILT_DIR/$sha.tar.gz" ] && [ -f "$PREBUILT_DIR/$sha.tar.gz.sha256" ]; then
    return 1
  fi
  if [ -f "$RELEASES_DIR/$sha/.next/BUILD_ID" ] || [ "$PREBUILT_WAIT_SECONDS" -le 0 ] 2>/dev/null; then
    return 1
  fi

  now="$(now_epoch)"
  if [ "$sha" != "$prebuilt_wait_sha" ]; then
    prebuilt_wait_sha="$sha"
    prebuilt_wait_since="$now"
    log "Commit $sha has no GitHub-built release yet; waiting up to $((PREBUILT_WAIT_SECONDS / 60)) min for it"
    return 0
  fi
  if [ $((now - prebuilt_wait_since)) -lt "$PREBUILT_WAIT_SECONDS" ]; then
    return 0
  fi
  log "GitHub-built release for $sha did not arrive in $((PREBUILT_WAIT_SECONDS / 60)) min"
  return 1
}

# Removes the archive of a published release and any stale archives.
clean_prebuilt() {
  local sha="$1"

  [ -d "$PREBUILT_DIR" ] || return 0
  rm -f -- "$PREBUILT_DIR/$sha.tar.gz" "$PREBUILT_DIR/$sha.tar.gz.sha256"
  find "$PREBUILT_DIR" -maxdepth 1 -type f -mmin +"$PREBUILT_KEEP_MINUTES" -delete 2>/dev/null
  return 0
}

# Copies each migration of a release (once) into APPLIED_MIGRATIONS_DIR as
# <name>.sql: the database's own record, as far as rollbacks are concerned.
record_applied_migrations() {
  local dir="$1" sql name
  mkdir -p "$APPLIED_MIGRATIONS_DIR" || return 1
  for sql in "$dir"/prisma/migrations/*/migration.sql; do
    [ -f "$sql" ] || continue
    name="$(basename "$(dirname "$sql")")"
    [ -f "$APPLIED_MIGRATIONS_DIR/$name.sql" ] && continue
    cp "$sql" "$APPLIED_MIGRATIONS_DIR/.$name.tmp" &&
      mv "$APPLIED_MIGRATIONS_DIR/.$name.tmp" "$APPLIED_MIGRATIONS_DIR/$name.sql" || return 1
  done
  return 0
}

build_release() {
  local sha="$1"
  local release_dir="$RELEASES_DIR/$sha"
  local temporary_dir="$RELEASES_DIR/.${sha}.tmp"

  if [ -f "$release_dir/.next/BUILD_ID" ]; then
    log "Release $sha is already built"
    return 0
  fi

  case "$temporary_dir" in
    "$RELEASES_DIR"/*) rm -rf -- "$temporary_dir" ;;
    *) log "Refusing to clean unexpected temporary path"; return 1 ;;
  esac

  mkdir -p "$temporary_dir"
  log "Exporting Git commit $sha"
  if ! (cd "$APP_DIR" && git archive "$sha") | tar -x -C "$temporary_dir"; then
    log "Could not export Git commit $sha"
    return 1
  fi

  if ! install -m 600 "$ENV_BACKUP" "$temporary_dir/.env.production.local"; then
    log "Could not restore production environment"
    return 1
  fi

  set -a
  # shellcheck disable=SC1090
  . "$temporary_dir/.env.production.local"
  set +a

  log "Installing dependencies for $sha"
  if ! run_guarded in_dir "$temporary_dir" low_priority env -u NODE_ENV npm ci; then
    log "Dependency installation failed for $sha"
    return 1
  fi

  if ! run_guarded in_dir "$temporary_dir" low_priority ./node_modules/.bin/prisma generate; then
    log "Prisma client generation failed for $sha"
    return 1
  fi

  if use_prebuilt_release "$sha" "$temporary_dir"; then
    log "Using release $sha built by GitHub"
  else
    log "Building Next.js release $sha"
    # The current CRM route graph exceeds a 768 MB V8 heap during Next.js type/build analysis.
    # Keep this bounded below total server memory while leaving room for the active release.
    if ! run_guarded in_dir "$temporary_dir" low_priority env NODE_OPTIONS=--max-old-space-size=1024 npm run build; then
      log "Next.js build failed for $sha"
      return 1
    fi
  fi

  if ! wait_for_database; then
    return 1
  fi

  # Backup taken immediately before migrations (after the long build), so a
  # restore loses at most the seconds between this dump and the migration.
  # The deploy workflow also takes one before the release starts building.
  if ! backup_database "$sha"; then
    log "Database backup failed for $sha; migrations not applied"
    return 1
  fi

  # Recorded before the run, so a migration that applies and then fails is
  # still known to deploy/rollback.sh.
  if ! record_applied_migrations "$temporary_dir"; then
    log "Could not record migrations for rollback checks; migrations not applied for $sha"
    return 1
  fi

  log "Applying database migrations for $sha"
  if ! (cd "$temporary_dir" && ./node_modules/.bin/prisma migrate deploy); then
    log "Database migration failed for $sha"
    return 1
  fi

  log "Seeding production reference data for $sha"
  if ! (cd "$temporary_dir" && ./node_modules/.bin/tsx prisma/seed.ts); then
    log "Reference data seed failed for $sha"
    return 1
  fi

  if ! mv "$temporary_dir" "$release_dir"; then
    log "Could not publish release $sha"
    return 1
  fi

  clean_prebuilt "$sha"
  return 0
}

write_state() {
  local sha="$1"
  local release_dir="$2"
  local temporary_state="${STATE_FILE}.tmp"

  printf '%s\t%s\n' "$sha" "$release_dir" >"$temporary_state"
  mv "$temporary_state" "$STATE_FILE"
}

# Keeps the active release and the newest others (by the time each was last
# made active), KEEP_RELEASES in total, so a rollback needs no rebuild.
clean_old_releases() {
  local keep_dir="$1"
  local keep="$KEEP_RELEASES" kept=1 old_dir

  case "$keep" in
    ''|*[!0-9]*) keep=3 ;;
  esac
  [ "$keep" -ge 2 ] || keep=2

  # Newest first. Release directories are named by commit hash (no spaces).
  for old_dir in $(ls -1dt "$RELEASES_DIR"/* 2>/dev/null); do
    [ -d "$old_dir" ] || continue
    [ "$old_dir" = "$keep_dir" ] && continue
    if [ -f "$old_dir/.next/BUILD_ID" ] && [ "$kept" -lt "$keep" ]; then
      kept=$((kept + 1))
      continue
    fi

    case "$old_dir" in
      "$RELEASES_DIR"/*) rm -rf -- "$old_dir" ;;
    esac
  done
}

# One line per release made active: UTC time, commit, how (deploy|rollback).
record_release_event() {
  printf '%s\t%s\t%s\n' "$(date -u +'%Y-%m-%dT%H:%M:%SZ')" "$1" "$2" >>"$HISTORY_FILE" 2>/dev/null || true
  if [ -f "$HISTORY_FILE" ] && [ "$(wc -l <"$HISTORY_FILE")" -gt 500 ]; then
    tail -n 300 "$HISTORY_FILE" >"${HISTORY_FILE}.tmp" && mv "${HISTORY_FILE}.tmp" "$HISTORY_FILE"
  fi
  return 0
}

deploy_sha() {
  local sha="$1"

  if ! build_release "$sha"; then
    case "$RELEASES_DIR/.${sha}.tmp" in
      "$RELEASES_DIR"/*) rm -rf -- "$RELEASES_DIR/.${sha}.tmp" ;;
    esac
    return 1
  fi

  serve_release "$sha" "$RELEASES_DIR/$sha" deploy
}

# Makes a built release the active one: a fresh deploy, or a rollback to a
# kept release (no build, no migrations: its migrations already ran).
serve_release() {
  local sha="$1"
  local release_dir="$2"
  local how="${3:-deploy}"
  local previous_dir="$active_dir"
  local previous_pid="$child_pid"
  local new_port new_pid

  # The new release starts next to the old one, which keeps serving until the
  # new one is healthy. A release that fails its check changes nothing.
  new_port="$(next_backend_port)"
  clear_stale_next "$new_port"
  if ! start_next "$release_dir" "$new_port"; then
    log "Release $sha failed its health check; the current release keeps serving"
    child_pid="$previous_pid"
    return 1
  fi
  new_pid="$child_pid"

  if [ -n "$active_port" ] && proxy_running; then
    write_upstream "$new_port"
    log "Traffic moved to release $sha on port $new_port"
    sleep "$SWITCH_DRAIN_SECONDS"
    child_pid="$previous_pid"
    stop_next
  elif ! move_behind_proxy "$previous_pid" "$new_port"; then
    child_pid="$new_pid"
    stop_next
    if serve_directly "$release_dir"; then
      activate_release "$sha" "$release_dir" "" "$how"
      return 0
    fi
    log "Release $sha could not be served"
    if [ -n "$previous_dir" ] && [ -f "$previous_dir/.next/BUILD_ID" ]; then
      log "Rolling back to $previous_dir"
      serve_directly "$previous_dir" || true
    fi
    return 1
  fi

  child_pid="$new_pid"
  activate_release "$sha" "$release_dir" "$new_port" "$how"
  return 0
}

activate_release() {
  active_sha="$1"
  active_dir="$2"
  active_port="$3"
  local how="${4:-deploy}"
  write_state "$active_sha" "$active_dir"
  # The time a release was last made active orders the kept releases.
  touch "$active_dir" 2>/dev/null || true
  record_release_event "$active_sha" "$how"
  clean_old_releases "$active_dir"
  if [ "$how" = rollback ]; then
    log "Rollback to $active_sha completed"
  else
    log "Deployment $active_sha completed"
  fi
}

write_switch_result() {
  printf '%s\n' "$*" >"${SWITCH_RESULT_FILE}.tmp" && mv "${SWITCH_RESULT_FILE}.tmp" "$SWITCH_RESULT_FILE"
}

# A commit hash: 40 lowercase hex characters (release directory names).
is_full_sha() {
  case "$1" in
    *[!0-9a-f]*|'') return 1 ;;
  esac
  [ "${#1}" -eq 40 ]
}

# deploy/rollback.sh asked for a kept release: switch to it the same way a
# deploy does (new release healthy first, then traffic moves), without a
# build and without migrations. The commit production went back from is held,
# so the watcher does not deploy it again on the next tick.
handle_switch_request() {
  local request target force dir head checked
  [ -s "$SWITCH_REQUEST_FILE" ] || return 0
  request="$(head -n 1 "$SWITCH_REQUEST_FILE" 2>/dev/null)"
  rm -f "$SWITCH_REQUEST_FILE"
  target="${request%% *}"
  force=""
  [ "$request" = "$target force" ] && force="force"
  dir="$RELEASES_DIR/$target"

  if ! is_full_sha "$target" || [ ! -f "$dir/.next/BUILD_ID" ]; then
    target="$(printf '%s' "$target" | tr -cd '0-9a-zA-Z./-' | cut -c1-40)"
    log "Rollback request ignored: release ${target:-?} is not kept on the server"
    write_switch_result "failed ${target:-?} not-kept"
    return 1
  fi

  # Checked again here: a deploy may have run between deploy/rollback.sh's
  # check and this switch.
  if [ -z "$force" ] && [ "$target" != "$active_sha" ]; then
    if ! checked="$(rollback_migrations_check "$dir")"; then
      printf '%s\n' "$checked" | while IFS= read -r line; do log "$line"; done
      log "Rollback to $target refused: database changes it may not read; $active_sha keeps serving"
      write_switch_result "failed $target risky-migrations"
      return 1
    fi
  fi

  head="$(cd "$APP_DIR" && git rev-parse HEAD 2>/dev/null || true)"
  if [ "$target" != "$active_sha" ]; then
    log "Rollback requested${force:+ (forced)}: switching from $active_sha to kept release $target"
    if ! serve_release "$target" "$dir" rollback; then
      log "Rollback to $target failed its health check; $active_sha keeps serving"
      write_switch_result "failed $target unhealthy"
      return 1
    fi
  fi

  if [ -n "$head" ] && [ "$head" != "$target" ]; then
    printf '%s\n' "$head" >"${HOLD_FILE}.tmp" && mv "${HOLD_FILE}.tmp" "$HOLD_FILE"
    log "Holding commit $head: it is not deployed again until a newer commit arrives"
  else
    rm -f "$HOLD_FILE"
  fi
  write_switch_result "ok $target"
  return 0
}

# deploy/rollback.sh's migration check, against the serving release and every
# migration the database has seen.
rollback_migrations_check() {
  ROLANPRO_RELEASES_DIR="$RELEASES_DIR" ROLANPRO_APPLIED_MIGRATIONS_DIR="$APPLIED_MIGRATIONS_DIR" \
    bash "$(dirname "$SELF_PATH")/rollback.sh" --check-migrations "$active_dir" "$1" 2>&1
}

# True while the commit is the one production was rolled back from. A newer
# commit (a fix) lifts the hold and deploys as usual.
deploy_is_held() {
  local held
  [ -s "$HOLD_FILE" ] || return 1
  held="$(tr -d '[:space:]' <"$HOLD_FILE" 2>/dev/null)"
  if [ "$held" = "$1" ]; then
    return 0
  fi
  log "Commit $1 arrived after the rollback hold on $held; deploying it"
  rm -f "$HOLD_FILE"
  return 1
}

# The switch is not running yet (first deploy with it, or it died): whatever
# holds port 3000 (the previous release in the old layout) is stopped and the
# switch takes the port over. A pause of a second or two, once.
move_behind_proxy() {
  local old_pid="$1" new_port="$2"
  write_upstream "$new_port"
  child_pid="$old_pid"
  stop_next
  stop_proxy
  clear_stale_next "$PROXY_PORT"
  if start_proxy; then
    return 0
  fi
  log "Port switch did not start; serving releases on port $PROXY_PORT directly"
  rm -f "$UPSTREAM_FILE"
  return 1
}

# Fallback layout: the release itself listens on port 3000.
serve_directly() {
  stop_proxy
  rm -f "$UPSTREAM_FILE"
  clear_stale_next "$PROXY_PORT"
  active_port=""
  start_next "$1"
}

cleanup_partials() {
  rm -f "$BACKUP_DIR"/.partial-* 2>/dev/null || true
}

# A deploy that changes this script re-executes it, so new deploy steps (like
# the pre-migration backup) apply to the very next release. The running
# Next.js child is handed over, not restarted.
reexec_if_script_changed() {
  local hash
  hash="$(sha256sum "$SELF_PATH" 2>/dev/null | cut -d' ' -f1)"
  if [ -n "$hash" ] && [ "$hash" != "$SELF_HASH" ] && bash -n "$SELF_PATH"; then
    log "Watcher script changed; re-executing"
    export ROLANPRO_ADOPT_CHILD_PID="$child_pid"
    export ROLANPRO_ADOPT_PROXY_PID="$proxy_pid"
    exec "$SELF_PATH"
  fi
}

record_failed_deploy() {
  failed_deploy_sha="$1"
  failed_deploy_at="$(now_epoch)"
  log "Deployment $1 failed; retrying in ${DEPLOY_RETRY_SECONDS}s"
}

deploy_is_backing_off() {
  [ "$1" = "$failed_deploy_sha" ] && [ $(( $(now_epoch) - failed_deploy_at )) -lt "$DEPLOY_RETRY_SECONDS" ]
}

# Active release port from UPSTREAM_FILE; empty when missing or not a release
# port (then the release runs on port 3000 itself).
read_upstream_port() {
  local port="" candidate
  [ -s "$UPSTREAM_FILE" ] && port="$(tr -d '[:space:]' <"$UPSTREAM_FILE")"
  for candidate in $BACKEND_PORTS; do
    if [ "$port" = "$candidate" ]; then
      printf '%s' "$port"
      return 0
    fi
  done
}

# Starts the active release in the layout recorded on disk.
start_active() {
  if [ -z "$active_port" ]; then
    start_next "$active_dir"
    return
  fi
  start_next "$active_dir" "$active_port" || return 1
  proxy_running && return 0
  clear_stale_next "$PROXY_PORT"
  start_proxy && return 0
  log "Port switch did not start; serving on port $PROXY_PORT directly"
  stop_next
  rm -f "$UPSTREAM_FILE"
  serve_directly "$active_dir"
}

main() {
  trap 'stop_guarded_job; cleanup_partials; stop_next; stop_proxy; exit 0' INT TERM

  mkdir -p "$RELEASES_DIR"

  if [ ! -s "$ENV_BACKUP" ]; then
    log "Missing production environment backup: $ENV_BACKUP"
    exit 1
  fi

  cleanup_partials

  current_sha="$(cd "$APP_DIR" && git rev-parse HEAD)"

  if [ -s "$STATE_FILE" ]; then
    IFS=$'\t' read -r active_sha active_dir <"$STATE_FILE" || true
  fi
  active_port="$(read_upstream_port)"

  adopt_pid="${ROLANPRO_ADOPT_CHILD_PID:-}"
  adopt_proxy_pid="${ROLANPRO_ADOPT_PROXY_PID:-}"
  unset ROLANPRO_ADOPT_CHILD_PID ROLANPRO_ADOPT_PROXY_PID
  if [ -n "$adopt_pid" ] && kill -0 "$adopt_pid" 2>/dev/null && [ -n "$active_sha" ]; then
    # Re-executed after a script update: keep serving from the running process.
    child_pid="$adopt_pid"
    log "Adopted running Next.js process $child_pid for $active_sha"
    if [ -n "$active_port" ] && [ -n "$adopt_proxy_pid" ] && kill -0 "$adopt_proxy_pid" 2>/dev/null; then
      proxy_pid="$adopt_proxy_pid"
      log "Adopted running port switch $proxy_pid"
    fi
  else
    clear_stale_next "$PROXY_PORT"
    for port in $BACKEND_PORTS; do
      clear_stale_next "$port"
    done
  fi

  # A failed first start no longer exits the watcher (supervisord gives up
  # after a few quick exits and leaves the CRM down): the loop below keeps
  # retrying with growing pauses.
  if [ -n "$child_pid" ]; then
    :
  elif [ -n "$active_sha" ] && [ -f "$active_dir/.next/BUILD_ID" ]; then
    start_active || log "Initial Next.js start failed; the watcher will keep retrying"
  elif [ -z "$active_sha" ] && [ -f "$APP_DIR/.next/BUILD_ID" ]; then
    active_sha="$current_sha"
    active_dir="$APP_DIR"
    active_port=""
    write_state "$active_sha" "$active_dir"
    start_next "$active_dir" || log "Initial Next.js start failed; the watcher will keep retrying"
  else
    deploy_sha "$current_sha" || record_failed_deploy "$current_sha"
  fi

  while true; do
    sleep "$TICK_SECONDS"

    supervise_next
    handle_switch_request

    current_sha="$(cd "$APP_DIR" && git rev-parse HEAD 2>/dev/null || true)"
    if [ -z "$current_sha" ] || [ "$current_sha" = "$active_sha" ]; then
      continue
    fi
    if deploy_is_held "$current_sha"; then
      continue
    fi
    if deploy_is_backing_off "$current_sha"; then
      continue
    fi
    reexec_if_script_changed
    if prebuilt_is_pending "$current_sha"; then
      continue
    fi

    log "Detected new Git commit $current_sha"
    if deploy_sha "$current_sha"; then
      failed_deploy_sha=""
    else
      record_failed_deploy "$current_sha"
    fi
  done
}

# Sourcing the script (tests) defines the functions without starting the watcher.
if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  main "$@"
fi
