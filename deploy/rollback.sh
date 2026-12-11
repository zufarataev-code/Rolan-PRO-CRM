#!/usr/bin/env bash
# Rollback of the production CRM to a kept release, in one step.
#
#   deploy/rollback.sh                 back to the previous release
#   deploy/rollback.sh v2026.12.11-2   to a release by its number
#   deploy/rollback.sh 1a2b3c4         to a release by commit (7+ characters)
#   deploy/rollback.sh --list          releases kept on the server
#   add --force to go back past a database change the older release may not
#   read correctly (see the check below); without it such a rollback stops.
#
# Runs on the server as runcloud (the "Rollback production" GitHub workflow
# calls it over SSH). It only asks the watcher (deploy/watch-production.sh)
# to switch; the watcher starts the kept release next to the current one,
# checks its health, moves traffic and stops the current one. Nothing is
# rebuilt and the database is not touched.
set -uo pipefail

HOME_DIR="${ROLANPRO_HOME:-/home/runcloud}"
APP_DIR="${ROLANPRO_APP_DIR:-$HOME_DIR/webapps/rolanpro-crm}"
RELEASES_DIR="${ROLANPRO_RELEASES_DIR:-$HOME_DIR/rolanpro-crm-releases}"
STATE_FILE="$HOME_DIR/.rolanpro-crm-active-release"
HISTORY_FILE="$HOME_DIR/.rolanpro-crm-release-history"
VERSIONS_FILE="$HOME_DIR/.rolanpro-crm-release-versions"
SWITCH_REQUEST_FILE="$HOME_DIR/.rolanpro-crm-switch-request"
SWITCH_RESULT_FILE="$HOME_DIR/.rolanpro-crm-switch-result"
HOLD_FILE="$HOME_DIR/.rolanpro-crm-hold"
APPLIED_DIR="${ROLANPRO_APPLIED_MIGRATIONS_DIR:-$HOME_DIR/.rolanpro-crm-applied-migrations}"
WAIT_SECONDS="${ROLANPRO_ROLLBACK_WAIT_SECONDS:-1500}"

say() { printf '%s\n' "$*"; }
fail() { printf 'ROLLBACK FAILED: %s\n' "$*" >&2; exit 1; }

active_sha() {
  [ -s "$STATE_FILE" ] && cut -f1 "$STATE_FILE" | head -n 1
}

# Release number given by the deploy workflow (v2026.12.11-2), if known.
version_of() {
  [ -s "$VERSIONS_FILE" ] || return 0
  awk -F'\t' -v sha="$1" '$1 == sha { v = $2 } END { if (v) print v }' "$VERSIONS_FILE"
}

is_kept() {
  [ -f "$RELEASES_DIR/$1/.next/BUILD_ID" ]
}

subject_of() {
  git -C "$APP_DIR" log -1 --format=%s "$1" 2>/dev/null | cut -c1-80
}

# Kept releases, newest made active first.
kept_releases() {
  local dir
  for dir in $(ls -1dt "$RELEASES_DIR"/* 2>/dev/null); do
    [ -f "$dir/.next/BUILD_ID" ] && basename "$dir"
  done
}

# The release deployed before the current one that is still kept and that
# production never went back from. Only releases deployed earlier than the
# current one count, so repeated rollbacks keep going back, never forward to
# a release that was already rolled back. With no history for the current
# release, the newest other kept release.
previous_release() {
  local current="$1" held="" sha candidates
  [ -s "$HOLD_FILE" ] && held="$(tr -d '[:space:]' <"$HOLD_FILE")"
  if [ -s "$HISTORY_FILE" ] && candidates="$(earlier_releases "$current")"; then
    for sha in $candidates; do
      [ "$sha" = "$held" ] && continue
      is_kept "$sha" && { printf '%s\n' "$sha"; return 0; }
    done
    return 0
  fi
  for sha in $(kept_releases); do
    [ "$sha" = "$current" ] || [ "$sha" = "$held" ] && continue
    printf '%s\n' "$sha"
    return 0
  done
}

# Releases whose last deploy came before the current release's last deploy,
# newest first, without those production rolled back from after that deploy.
# Fails when the history never shows the current release deployed.
earlier_releases() {
  awk -F'\t' -v c="$1" '
    $3 == "deploy" { last[$2] = NR; order[NR] = $2; cur = $2; next }
    $3 == "rollback" { if (cur != "" && cur != $2) bad[cur] = NR; cur = $2 }
    END {
      if (!(c in last)) exit 1
      for (i = last[c] - 1; i >= 1; i--) {
        if (!(i in order)) continue
        s = order[i]
        if (s == c || last[s] != i) continue
        if ((s in bad) && bad[s] > i) continue
        print s
      }
    }' "$HISTORY_FILE"
}

# A release number, a full commit or a commit prefix (7+) -> a kept release.
resolve_target() {
  local wanted="$1" sha matches
  case "$wanted" in
    v*)
      sha="$([ -s "$VERSIONS_FILE" ] && awk -F'\t' -v v="$wanted" '$2 == v { s = $1 } END { if (s) print s }' "$VERSIONS_FILE")"
      [ -n "$sha" ] || fail "release $wanted is unknown on the server"
      ;;
    *)
      case "$wanted" in *[!0-9a-f]*) fail "not a release number or commit: $wanted" ;; esac
      [ "${#wanted}" -ge 7 ] || fail "give at least 7 characters of the commit"
      matches="$(kept_releases | grep "^$wanted" || true)"
      [ -n "$matches" ] || fail "no kept release matches $wanted"
      [ "$(printf '%s\n' "$matches" | wc -l)" -eq 1 ] || fail "$wanted matches several releases"
      sha="$matches"
      ;;
  esac
  is_kept "$sha" || fail "release $wanted ($sha) is no longer kept on the server"
  printf '%s\n' "$sha"
}

label() {
  local v
  v="$(version_of "$1")"
  printf '%s (%s)' "${v:-no number}" "${1:0:7}"
}

list_releases() {
  local current sha mark
  current="$(active_sha)"
  say "Releases kept on the server, newest first:"
  for sha in $(kept_releases); do
    mark="  "
    [ "$sha" = "$current" ] && mark="* "
    say "$mark$(label "$sha")  $(subject_of "$sha")"
  done
  say "* = serving now"
}

# Database changes the target release has not seen: the migrations of the
# release serving now and every migration the watcher ever ran (APPLIED_DIR,
# <name>.sql), so an earlier forced rollback or a deploy that failed after its
# migrations is not missed. Adding tables, columns with a default, or indexes
# is safe for an older release: it simply does not use them. Dropping or
# renaming something, making a column required, adding a required column
# without a default, or changing a column type can break an older release
# (renaming an index or a constraint is harmless). Prints one line per risky
# statement and returns 1 if any.
check_migrations() {
  local from_dir="$1" to_dir="$2" name sql risky=0 found
  for name in $(migrations_seen "$from_dir"); do
    [ -d "$to_dir/prisma/migrations/$name" ] && continue
    sql="$from_dir/prisma/migrations/$name/migration.sql"
    [ -f "$sql" ] || sql="$APPLIED_DIR/$name.sql"
    found="$(risky_statements "$sql")"
    if [ -n "$found" ]; then
      risky=1
      printf '%s\n' "$found" | sed "s|^|  $name: |"
    else
      say "  $name: safe for the older release (adds only)"
    fi
  done
  return "$risky"
}

# Names of the migrations the database may have run, sorted.
migrations_seen() {
  local sql
  {
    for sql in "$1"/prisma/migrations/*/migration.sql; do
      [ -f "$sql" ] && basename "$(dirname "$sql")"
    done
    for sql in "$APPLIED_DIR"/*.sql; do
      [ -f "$sql" ] && basename "$sql" .sql
    done
  } | sort -u
}

risky_statements() {
  # One SQL statement per record, comments removed, whitespace folded.
  sed 's/--.*$//' "$1" | tr '\n' ' ' | awk 'BEGIN { RS = ";" }
    {
      s = $0; gsub(/[ \t]+/, " ", s); sub(/^ /, "", s); u = toupper(s)
      if (u ~ /DROP (TABLE|COLUMN|TYPE|VIEW)/ ||
          (u ~ /RENAME/ && u !~ /^ALTER INDEX/ && u !~ /RENAME CONSTRAINT/) ||
          u ~ /ALTER COLUMN [^ ]+ (SET NOT NULL|TYPE|SET DATA TYPE)/ ||
          (u ~ /ADD COLUMN/ && u ~ /NOT NULL/ && u !~ /DEFAULT/)) {
        print substr(s, 1, 140)
      }
    }'
}

main() {
  local wanted="" force=0 arg current target current_dir target_dir waited result request
  if [ "${1:-}" = "--check-migrations" ]; then
    # Used by the watcher just before it switches: <serving dir> <target dir>.
    [ "$#" -eq 3 ] || fail "--check-migrations needs the serving and the target release directories"
    check_migrations "$2" "$3"
    exit "$?"
  fi
  for arg in "$@"; do
    case "$arg" in
      --list|list) list_releases; exit 0 ;;
      --force) force=1 ;;
      -h|--help) sed -n '2,9p' "$0"; exit 0 ;;
      *) [ -z "$wanted" ] || fail "only one release can be named"; wanted="$arg" ;;
    esac
  done

  current="$(active_sha)"
  [ -n "$current" ] || fail "no active release recorded in $STATE_FILE"

  if [ -z "$wanted" ]; then
    target="$(previous_release "$current")"
    [ -n "$target" ] || fail "no earlier release is kept on the server to go back to"
  else
    target="$(resolve_target "$wanted")" || exit 1
  fi

  if [ "$target" = "$current" ]; then
    say "Release $(label "$target") is already serving. Nothing to do."
    exit 0
  fi

  current_dir="$(cut -f2 "$STATE_FILE" | head -n 1)"
  target_dir="$RELEASES_DIR/$target"
  say "Serving now: $(label "$current")  $(subject_of "$current")"
  say "Going back to: $(label "$target")  $(subject_of "$target")"
  say "Database changes the older release has not seen:"
  if ! check_migrations "$current_dir" "$target_dir"; then
    if [ "$force" -ne 1 ]; then
      fail "the changes above can break the older release. Data stays as it is. Fix forward with a new release, or run again with --force if the older release does not use these columns."
    fi
    say "  --force given: going back anyway."
  fi

  rm -f "$SWITCH_RESULT_FILE"
  request="$target"
  [ "$force" -eq 1 ] && request="$target force"
  printf '%s\n' "$request" >"${SWITCH_REQUEST_FILE}.tmp" && mv "${SWITCH_REQUEST_FILE}.tmp" "$SWITCH_REQUEST_FILE" \
    || fail "could not write the request for the watcher"
  say "Asked the watcher to switch. Waiting for it..."

  waited=0
  while [ "$waited" -lt "$WAIT_SECONDS" ]; do
    if [ -s "$SWITCH_RESULT_FILE" ]; then
      result="$(cat "$SWITCH_RESULT_FILE")"
      case "$result" in
        "ok $target")
          say "ROLLBACK DONE: $(label "$target") is serving. The newer commit stays on hold until the next merge to main."
          exit 0
          ;;
        "failed $target risky-migrations")
          fail "a database change arrived after the check above (a deploy ran in between). The release that was serving keeps serving. Run the rollback again to see the change."
          ;;
        *) fail "the watcher answered: $result. The release that was serving keeps serving." ;;
      esac
    fi
    sleep 2
    waited=$((waited + 2))
    if [ $((waited % 60)) -eq 0 ]; then
      say "Still waiting ($waited s): the watcher may be finishing a deploy first."
    fi
  done
  # Withdraw the request, so the switch does not happen later by surprise.
  if [ "$(head -n 1 "$SWITCH_REQUEST_FILE" 2>/dev/null)" = "$request" ]; then
    rm -f "$SWITCH_REQUEST_FILE"
    fail "the watcher did not answer in $WAIT_SECONDS s; the request was withdrawn and nothing changed. Try again later."
  fi
  fail "the watcher took the request but did not answer in $WAIT_SECONDS s. Check with --list which release is serving."
}

if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  main "$@"
fi
