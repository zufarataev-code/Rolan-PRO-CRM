import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import type { AddressInfo } from "node:net";
import net from "node:net";
import test from "node:test";

// Dec 10 2026, owner's rule: every CRM update is a numbered release and the
// previous release comes back in one step. The watcher keeps built releases
// on disk and switches to one when deploy/rollback.sh asks; these tests drive
// the real functions with stubbed process control and throwaway directories.

const WATCHER = "deploy/watch-production.sh";
const ROLLBACK = "deploy/rollback.sh";

const SHA = {
  a: "a".repeat(40),
  b: "b".repeat(40),
  c: "c".repeat(40),
  d: "d".repeat(40),
  e: "e".repeat(40),
};

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

function bash(script: string) {
  const result = spawnSync("bash", ["-c", script], { encoding: "utf8", timeout: 30000 });
  return { status: result.status, out: result.stdout, err: result.stderr };
}

// The watcher's functions, with its files in a temp dir and a git repo whose
// HEAD stands for the newest merged commit.
function watcher(body: string) {
  const prelude = `
set -uo pipefail
source ${WATCHER}
set +e
log() { printf 'LOG %s\\n' "$*"; }
log_memory() { :; }
clear_stale_next() { :; }
work=$(mktemp -d)
RELEASES_DIR="$work/releases"; mkdir -p "$RELEASES_DIR"
STATE_FILE="$work/state"
UPSTREAM_FILE="$work/upstream"
HISTORY_FILE="$work/history"
SWITCH_REQUEST_FILE="$work/request"
SWITCH_RESULT_FILE="$work/result"
HOLD_FILE="$work/hold"
APPLIED_MIGRATIONS_DIR="$work/applied"
SWITCH_DRAIN_SECONDS=0
APP_DIR="$work/app"; mkdir -p "$APP_DIR"
git -C "$APP_DIR" init -q
git -C "$APP_DIR" -c user.email=t@example.com -c user.name=t commit -q --allow-empty -m head
HEAD_SHA=$(git -C "$APP_DIR" rev-parse HEAD)
kept() { mkdir -p "$RELEASES_DIR/$1/.next"; touch "$RELEASES_DIR/$1/.next/BUILD_ID"; }
write_upstream() { printf '%s\\n' "$1" >"$UPSTREAM_FILE"; }
stop_next() { [ -n "$child_pid" ] && kill "$child_pid" 2>/dev/null; child_pid=""; }
sleep 60 & proxy_pid=$!
sleep 60 & child_pid=$!
active_port=3001
`;
  const result = bash(prelude + body + `\nkill "$child_pid" "$proxy_pid" 2>/dev/null; rm -rf "$work"`);
  assert.equal(result.status, 0, result.err + result.out);
  return result.out;
}

test("the watcher keeps the active release and the newest others, three in all by default", () => {
  const out = watcher(`
for s in ${SHA.a} ${SHA.b} ${SHA.c} ${SHA.d}; do kept "$s"; sleep 0.05; touch "$RELEASES_DIR/$s"; done
mkdir -p "$RELEASES_DIR/${SHA.e}"   # a broken build without BUILD_ID
clean_old_releases "$RELEASES_DIR/${SHA.b}"
ls "$RELEASES_DIR" | sort | tr '\\n' ' '; echo
KEEP_RELEASES=1; kept ${SHA.a}; touch "$RELEASES_DIR/${SHA.a}"
clean_old_releases "$RELEASES_DIR/${SHA.b}"
echo "MIN $(ls "$RELEASES_DIR" | wc -l)"
`);
  // active b + the two newest others (d, c); a (oldest) and the broken e go
  assert.match(out, new RegExp(`^${SHA.b} ${SHA.c} ${SHA.d} $`, "m"));
  // never fewer than two: the active one and one to go back to
  assert.match(out, /MIN 2/);
});

test("a rollback request switches to the kept release, holds the newer commit and reports ok", () => {
  const out = watcher(`
kept ${SHA.a}; kept "$HEAD_SHA"
active_sha="$HEAD_SHA"; active_dir="$RELEASES_DIR/$HEAD_SHA"
start_next() { echo "START $1 on $2"; sleep 60 & child_pid=$!; return 0; }
printf '%s\\n' ${SHA.a} >"$SWITCH_REQUEST_FILE"
handle_switch_request; echo "RC=$?"
echo "ACTIVE $active_sha port=$active_port upstream=$(cat "$UPSTREAM_FILE")"
echo "STATE $(cut -f1 "$STATE_FILE")"
echo "RESULT $(cat "$SWITCH_RESULT_FILE")"
echo "HOLD $( [ "$(cat "$HOLD_FILE")" = "$HEAD_SHA" ] && echo head)"
echo "REQUEST_LEFT $([ -e "$SWITCH_REQUEST_FILE" ] && echo yes || echo no)"
echo "HISTORY $(tail -n 1 "$HISTORY_FILE" | cut -f2,3)"
deploy_is_held "$HEAD_SHA" && echo "HEAD_HELD yes"
`);
  assert.match(out, new RegExp(`START .*/${SHA.a} on 3002`));
  assert.match(out, /RC=0/);
  assert.match(out, new RegExp(`ACTIVE ${SHA.a} port=3002 upstream=3002`));
  assert.match(out, new RegExp(`STATE ${SHA.a}`));
  assert.match(out, new RegExp(`RESULT ok ${SHA.a}`));
  assert.match(out, /HOLD head/);
  assert.match(out, /REQUEST_LEFT no/);
  assert.match(out, new RegExp(`HISTORY ${SHA.a}\\trollback`));
  assert.match(out, /Rollback to a+ completed/);
  assert.match(out, /HEAD_HELD yes/);
});

test("a newer commit lifts the hold and deploys as usual", () => {
  const out = watcher(`
printf '%s\\n' ${SHA.b} >"$HOLD_FILE"
deploy_is_held ${SHA.b} && echo "SAME held"
deploy_is_held ${SHA.c} || echo "NEW deploys"
echo "HOLD_LEFT $([ -e "$HOLD_FILE" ] && echo yes || echo no)"
`);
  assert.match(out, /SAME held/);
  assert.match(out, /NEW deploys/);
  assert.match(out, /HOLD_LEFT no/);
});

test("a request for a release that is not kept changes nothing", () => {
  const out = watcher(`
active_sha="$HEAD_SHA"; active_dir="$RELEASES_DIR/$HEAD_SHA"
start_next() { echo START; return 0; }
printf '%s\\n' ${SHA.c} >"$SWITCH_REQUEST_FILE"
handle_switch_request; echo "RC=$?"
printf 'rm -rf /\\n' >"$SWITCH_REQUEST_FILE"
handle_switch_request; echo "RC=$?"
echo "ACTIVE_IS_HEAD $([ "$active_sha" = "$HEAD_SHA" ] && echo yes) HOLD $([ -e "$HOLD_FILE" ] && echo yes || echo no)"
echo "RESULT $(cat "$SWITCH_RESULT_FILE")"
`);
  assert.doesNotMatch(out, /START/);
  assert.equal(out.match(/RC=1/g)?.length, 2);
  assert.match(out, /ACTIVE_IS_HEAD yes HOLD no/);
  assert.match(out, /RESULT failed rm not-kept/);
});

test("a kept release that fails its health check leaves the current one serving", () => {
  const out = watcher(`
kept ${SHA.a}
active_sha="$HEAD_SHA"; active_dir="$RELEASES_DIR/$HEAD_SHA"; running=$child_pid
start_next() { child_pid=""; return 1; }
printf '%s\\n' ${SHA.a} >"$SWITCH_REQUEST_FILE"
handle_switch_request; echo "RC=$?"
echo "ACTIVE_IS_HEAD $([ "$active_sha" = "$HEAD_SHA" ] && echo yes) port=$active_port running_kept=$([ "$child_pid" = "$running" ] && echo yes)"
echo "RESULT $(cat "$SWITCH_RESULT_FILE") HOLD $([ -e "$HOLD_FILE" ] && echo yes || echo no)"
`);
  assert.match(out, /RC=1/);
  assert.match(out, /ACTIVE_IS_HEAD yes port=3001 running_kept=yes/);
  assert.match(out, new RegExp(`RESULT failed ${SHA.a} unhealthy HOLD no`));
});

test("the watcher checks database changes again before it switches, unless the rollback was forced", () => {
  const out = watcher(`
kept ${SHA.a}; kept "$HEAD_SHA"
mkdir -p "$RELEASES_DIR/$HEAD_SHA/prisma/migrations/20261212000000_drop"
printf 'ALTER TABLE "Lead" DROP COLUMN "legacy";\\n' >"$RELEASES_DIR/$HEAD_SHA/prisma/migrations/20261212000000_drop/migration.sql"
active_sha="$HEAD_SHA"; active_dir="$RELEASES_DIR/$HEAD_SHA"
start_next() { echo "START $1"; sleep 60 & child_pid=$!; return 0; }
printf '%s\\n' ${SHA.a} >"$SWITCH_REQUEST_FILE"
handle_switch_request; echo "RC=$?"
echo "RESULT1 $(cat "$SWITCH_RESULT_FILE") ACTIVE_IS_HEAD $([ "$active_sha" = "$HEAD_SHA" ] && echo yes) HOLD $([ -e "$HOLD_FILE" ] && echo yes || echo no)"
printf '%s force\\n' ${SHA.a} >"$SWITCH_REQUEST_FILE"
handle_switch_request; echo "RC=$?"
echo "RESULT2 $(cat "$SWITCH_RESULT_FILE") ACTIVE $active_sha"
`);
  assert.match(out, /20261212000000_drop: ALTER TABLE "Lead" DROP COLUMN "legacy"/);
  assert.match(out, new RegExp(`RESULT1 failed ${SHA.a} risky-migrations ACTIVE_IS_HEAD yes HOLD no`));
  assert.match(out, /Rollback requested \(forced\)/);
  assert.match(out, new RegExp(`RESULT2 ok ${SHA.a} ACTIVE ${SHA.a}`));
  assert.equal(out.match(/START /g)?.length, 1);
});

test("the watcher records each migration before it runs, once", () => {
  const out = watcher(`
dir="$work/build"
mkdir -p "$dir/prisma/migrations/20261201000000_a" "$dir/prisma/migrations/20261202000000_b"
echo 'CREATE TABLE "A" ("id" TEXT);' >"$dir/prisma/migrations/20261201000000_a/migration.sql"
echo 'CREATE TABLE "B" ("id" TEXT);' >"$dir/prisma/migrations/20261202000000_b/migration.sql"
record_applied_migrations "$dir"; echo "RC=$?"
echo 'changed later' >"$dir/prisma/migrations/20261201000000_a/migration.sql"
record_applied_migrations "$dir"
ls "$APPLIED_MIGRATIONS_DIR" | tr '\\n' ' '; echo
echo "A=$(cat "$APPLIED_MIGRATIONS_DIR/20261201000000_a.sql")"
`);
  assert.match(out, /RC=0/);
  assert.match(out, /^20261201000000_a\.sql 20261202000000_b\.sql $/m);
  assert.match(out, /A=CREATE TABLE "A"/);
});

// rollback.sh with its files in a temp home.
function rollback(setup: string, args: string) {
  const script = `
set -uo pipefail
home=$(mktemp -d)
export ROLANPRO_HOME="$home" ROLANPRO_APP_DIR="$home/app" ROLANPRO_RELEASES_DIR="$home/releases" ROLANPRO_ROLLBACK_WAIT_SECONDS=6
mkdir -p "$home/releases" "$home/app"
kept() { mkdir -p "$home/releases/$1/.next" "$home/releases/$1/prisma/migrations"; touch "$home/releases/$1/.next/BUILD_ID"; }
migration() { mkdir -p "$home/releases/$1/prisma/migrations/$2"; printf '%s\\n' "$3" >"$home/releases/$1/prisma/migrations/$2/migration.sql"; }
active() { printf '%s\\t%s\\n' "$1" "$home/releases/$1" >"$home/.rolanpro-crm-active-release"; }
event() { printf '2026-12-11T00:00:0%sZ\\t%s\\tdeploy\\n' "$1" "$2" >>"$home/.rolanpro-crm-release-history"; }
${setup}
bash ${ROLLBACK} ${args} 2>&1
echo "EXIT=$?"
echo "REQUEST=$(cat "$home/.rolanpro-crm-switch-request" 2>/dev/null)"
wait
rm -rf "$home"
`;
  const result = bash(script);
  return result.out + result.err;
}

// A stand-in for the watcher: answers the first request it sees.
const FAKE_WATCHER = `
( for i in $(seq 1 40); do
    if [ -s "$home/.rolanpro-crm-switch-request" ]; then
      t=$(cut -d" " -f1 "$home/.rolanpro-crm-switch-request"); rm -f "$home/.rolanpro-crm-switch-request"
      printf 'ok %s\\n' "$t" >"$home/.rolanpro-crm-switch-result"; break
    fi; sleep 0.2; done ) &
`;

test("rollback with no arguments goes back to the previous release", () => {
  const out = rollback(
    `kept ${SHA.a}; kept ${SHA.b}; kept ${SHA.c}; event 1 ${SHA.a}; event 2 ${SHA.b}; event 3 ${SHA.c}; active ${SHA.c}
printf '%s\\tv2026.12.10-1\\n%s\\tv2026.12.11-1\\n' ${SHA.b} ${SHA.c} >"$home/.rolanpro-crm-release-versions"
${FAKE_WATCHER}`,
    "",
  );
  assert.match(out, /Serving now: v2026\.12\.11-1 \(ccccccc\)/);
  assert.match(out, /Going back to: v2026\.12\.10-1 \(bbbbbbb\)/);
  assert.match(out, /ROLLBACK DONE: v2026\.12\.10-1/);
  assert.match(out, /EXIT=0/);
});

test("a second rollback goes one more release back, past the held commit", () => {
  const out = rollback(
    `kept ${SHA.a}; kept ${SHA.b}; kept ${SHA.c}; event 1 ${SHA.a}; event 2 ${SHA.b}; event 3 ${SHA.c}
printf '2026-12-11T00:00:04Z\\t%s\\trollback\\n' ${SHA.b} >>"$home/.rolanpro-crm-release-history"
active ${SHA.b}; printf '%s\\n' ${SHA.c} >"$home/.rolanpro-crm-hold"
${FAKE_WATCHER}`,
    "",
  );
  assert.match(out, /Going back to: no number \(aaaaaaa\)/);
  assert.match(out, /EXIT=0/);
});

test("rollback never goes forward: after two rollbacks there is no earlier release", () => {
  const out = rollback(
    `kept ${SHA.a}; kept ${SHA.b}; kept ${SHA.c}; event 1 ${SHA.a}; event 2 ${SHA.b}; event 3 ${SHA.c}
printf '2026-12-11T00:00:04Z\\t%s\\trollback\\n2026-12-11T00:00:05Z\\t%s\\trollback\\n' ${SHA.b} ${SHA.a} >>"$home/.rolanpro-crm-release-history"
active ${SHA.a}; printf '%s\\n' ${SHA.c} >"$home/.rolanpro-crm-hold"`,
    "",
  );
  assert.match(out, /no earlier release is kept[\s\S]*EXIT=1/);
  assert.match(out, /REQUEST=$/m);
});

test("rollback skips a release production already went back from", () => {
  const out = rollback(
    `kept ${SHA.a}; kept ${SHA.b}; kept ${SHA.d}; event 1 ${SHA.a}; event 2 ${SHA.b}
printf '2026-12-11T00:00:03Z\\t%s\\trollback\\n' ${SHA.a} >>"$home/.rolanpro-crm-release-history"
event 4 ${SHA.d}; active ${SHA.d}
${FAKE_WATCHER}`,
    "",
  );
  assert.match(out, /Going back to: no number \(aaaaaaa\)/);
  assert.match(out, /EXIT=0/);
});

test("rollback checks every migration the database has seen, not only the serving release's", () => {
  // c dropped a column, production was forced back to b; going to a must still stop.
  const setup = `kept ${SHA.a}; kept ${SHA.b}; active ${SHA.b}
mkdir -p "$home/.rolanpro-crm-applied-migrations"
printf 'ALTER TABLE "Lead" DROP COLUMN "legacy";\\n' >"$home/.rolanpro-crm-applied-migrations/20261212000000_drop.sql"
printf 'CREATE INDEX "i" ON "Lead"("x");\\n' >"$home/.rolanpro-crm-applied-migrations/20261212000001_index.sql"`;
  const refused = rollback(setup, "aaaaaaa");
  assert.match(refused, /20261212000000_drop: ALTER TABLE "Lead" DROP COLUMN "legacy"/);
  assert.match(refused, /20261212000001_index: safe for the older release/);
  assert.match(refused, /can break the older release[\s\S]*EXIT=1/);

  const forced = rollback(`${setup}
( for i in $(seq 1 40); do
    if [ -s "$home/.rolanpro-crm-switch-request" ]; then
      cp "$home/.rolanpro-crm-switch-request" "$home/seen"; rm -f "$home/.rolanpro-crm-switch-request"
      printf 'ok %s\\n' ${SHA.a} >"$home/.rolanpro-crm-switch-result"; break
    fi; sleep 0.2; done ) &`, "aaaaaaa --force; echo \"SEEN=$(cat \"$home/seen\")\"");
  assert.match(forced, /ROLLBACK DONE/);
  assert.match(forced, new RegExp(`SEEN=${SHA.a} force`));
});

test("rollback reports when a deploy brought a risky change after its check", () => {
  const out = rollback(
    `kept ${SHA.a}; kept ${SHA.b}; active ${SHA.b}
( for i in $(seq 1 40); do
    if [ -s "$home/.rolanpro-crm-switch-request" ]; then
      rm -f "$home/.rolanpro-crm-switch-request"
      printf 'failed %s risky-migrations\\n' ${SHA.a} >"$home/.rolanpro-crm-switch-result"; break
    fi; sleep 0.2; done ) &`,
    "aaaaaaa",
  );
  assert.match(out, /a database change arrived after the check above[\s\S]*EXIT=1/);
});

test("rollback finds a release by its number or by a commit prefix, and refuses unknown ones", () => {
  const setup = `kept ${SHA.a}; kept ${SHA.b}; active ${SHA.b}
printf '%s\\tv2026.12.09-3\\n' ${SHA.a} >"$home/.rolanpro-crm-release-versions"`;
  assert.match(rollback(`${setup}\n${FAKE_WATCHER}`, "v2026.12.09-3"), /ROLLBACK DONE: v2026\.12\.09-3 \(aaaaaaa\)/);
  assert.match(rollback(`${setup}\n${FAKE_WATCHER}`, "aaaaaaa"), /ROLLBACK DONE/);
  const unknown = rollback(setup, "v2026.01.01-1");
  assert.match(unknown, /release v2026\.01\.01-1 is unknown/);
  assert.match(unknown, /EXIT=1/);
  assert.match(unknown, /REQUEST=$/m);
  assert.match(rollback(setup, "ccccccc"), /no kept release matches ccccccc[\s\S]*EXIT=1/);
  assert.match(rollback(setup, "abc"), /at least 7 characters[\s\S]*EXIT=1/);
  assert.match(rollback(setup, "'; rm -rf /'"), /not a release number or commit[\s\S]*EXIT=1/);
});

test("rollback stops before a database change the older release may not read, unless forced", () => {
  const setup = `kept ${SHA.a}; kept ${SHA.b}; active ${SHA.b}
migration ${SHA.a} 20261201000000_old 'CREATE TABLE "Old" ("id" TEXT);'
migration ${SHA.b} 20261201000000_old 'CREATE TABLE "Old" ("id" TEXT);'
migration ${SHA.b} 20261210000000_add 'ALTER TABLE "Lead" ADD COLUMN "tag" TEXT NOT NULL DEFAULT '"''"';
CREATE INDEX "Lead_tag_idx" ON "Lead"("tag");
ALTER INDEX "a" RENAME TO "b";'
migration ${SHA.b} 20261211000000_drop '-- remove the old field
ALTER TABLE "Lead" DROP COLUMN "legacy";'`;
  const refused = rollback(setup, "aaaaaaa");
  assert.match(refused, /20261210000000_add: safe for the older release/);
  assert.match(refused, /20261211000000_drop: ALTER TABLE "Lead" DROP COLUMN "legacy"/);
  assert.match(refused, /can break the older release[\s\S]*EXIT=1/);
  assert.match(refused, /REQUEST=$/m);
  assert.doesNotMatch(refused, /20261201000000_old/);

  const forced = rollback(`${setup}\n${FAKE_WATCHER}`, "aaaaaaa --force");
  assert.match(forced, /--force given[\s\S]*ROLLBACK DONE[\s\S]*EXIT=0/);
});

test("risky statements: drops, renames, required columns and type changes; adding is safe", () => {
  const sql = [
    'CREATE TABLE "T" ("id" TEXT NOT NULL);',
    'ALTER TABLE "T" ADD COLUMN "a" TEXT;',
    'ALTER TABLE "T" ADD COLUMN "b" INTEGER NOT NULL DEFAULT 0;',
    'ALTER TABLE "T" ADD COLUMN "c" TEXT NOT NULL;',
    'ALTER TABLE "T" RENAME COLUMN "x" TO "y";',
    'ALTER TABLE "T" ALTER COLUMN "z" SET NOT NULL;',
    'ALTER TABLE "T" ALTER COLUMN "w" TYPE BIGINT;',
    'ALTER TABLE "T" RENAME CONSTRAINT "k1" TO "k2";',
    'DROP TABLE "Gone";',
    'DROP INDEX "i";',
  ].join("\n");
  const result = bash(`source ${ROLLBACK}; f=$(mktemp); cat >"$f" <<'SQL'\n${sql}\nSQL\nrisky_statements "$f"; rm -f "$f"`);
  assert.equal(result.status, 0, result.err);
  const lines = result.out.trim().split("\n");
  assert.deepEqual(lines, [
    'ALTER TABLE "T" ADD COLUMN "c" TEXT NOT NULL',
    'ALTER TABLE "T" RENAME COLUMN "x" TO "y"',
    'ALTER TABLE "T" ALTER COLUMN "z" SET NOT NULL',
    'ALTER TABLE "T" ALTER COLUMN "w" TYPE BIGINT',
    'DROP TABLE "Gone"',
  ]);
});

test("rollback says so when there is nothing to go back to, and withdraws an unanswered request", () => {
  const only = rollback(`kept ${SHA.a}; active ${SHA.a}`, "");
  assert.match(only, /no earlier release is kept[\s\S]*EXIT=1/);

  const already = rollback(`kept ${SHA.a}; kept ${SHA.b}; active ${SHA.a}`, "aaaaaaa");
  assert.match(already, /already serving[\s\S]*EXIT=0/);

  const silent = rollback(`kept ${SHA.a}; kept ${SHA.b}; active ${SHA.b}`, "aaaaaaa");
  assert.match(silent, /request was withdrawn and nothing changed[\s\S]*EXIT=1/);
  assert.match(silent, /REQUEST=$/m);
});

test("end to end: the real watcher functions answer the real rollback script", { timeout: 60000 }, () => {
  const out = watcher(`
kept ${SHA.a}; kept "$HEAD_SHA"
active_sha="$HEAD_SHA"; active_dir="$RELEASES_DIR/$HEAD_SHA"
write_state "$active_sha" "$active_dir"
record_release_event ${SHA.a} deploy; record_release_event "$HEAD_SHA" deploy
start_next() { sleep 60 & child_pid=$!; return 0; }
home="$work"
ln -s "$STATE_FILE" "$home/.rolanpro-crm-active-release"
ln -s "$HISTORY_FILE" "$home/.rolanpro-crm-release-history"
ROLANPRO_HOME="$home" ROLANPRO_APP_DIR="$APP_DIR" ROLANPRO_RELEASES_DIR="$RELEASES_DIR" ROLANPRO_ROLLBACK_WAIT_SECONDS=20 \\
  bash ${ROLLBACK} >"$work/rollback.out" 2>&1 & rollback_pid=$!
SWITCH_REQUEST_FILE="$home/.rolanpro-crm-switch-request"
SWITCH_RESULT_FILE="$home/.rolanpro-crm-switch-result"
HOLD_FILE="$home/.rolanpro-crm-hold"
for i in $(seq 1 50); do [ -s "$SWITCH_REQUEST_FILE" ] && break; sleep 0.2; done
handle_switch_request
wait "$rollback_pid"; echo "ROLLBACK_EXIT=$?"
cat "$work/rollback.out"
echo "ACTIVE_IS_A $([ "$active_sha" = ${SHA.a} ] && echo yes)"
deploy_is_held "$HEAD_SHA" && echo "HEAD_HELD yes"
`);
  assert.match(out, /ROLLBACK_EXIT=0/);
  assert.match(out, /ROLLBACK DONE: no number \(aaaaaaa\)/);
  assert.match(out, /ACTIVE_IS_A yes/);
  assert.match(out, /HEAD_HELD yes/);
});

test("end to end under traffic: deploy, then roll back to the kept release with no failed request", { timeout: 90000 }, async () => {
  const [proxyPort, portA, portB] = [await freePort(), await freePort(), await freePort()];
  const result = spawnSync(
    "bash",
    [
      "-c",
      `
set -uo pipefail
source ${WATCHER}
set +e
log() { printf 'LOG %s\\n' "$*"; }
log_memory() { :; }
work=$(mktemp -d)
PROXY_PORT=${proxyPort}
BACKEND_PORTS="${portA} ${portB}"
UPSTREAM_FILE="$work/upstream"
ENV_BACKUP="$work/env"; : >"$ENV_BACKUP"
RELEASES_DIR="$work/releases"
STATE_FILE="$work/state"
HISTORY_FILE="$work/history"
SWITCH_REQUEST_FILE="$work/request"
SWITCH_RESULT_FILE="$work/result"
HOLD_FILE="$work/hold"
APPLIED_MIGRATIONS_DIR="$work/applied"
SWITCH_DRAIN_SECONDS=1
APP_DIR="$work/app"; mkdir -p "$APP_DIR"
git -C "$APP_DIR" init -q
git -C "$APP_DIR" -c user.email=t@example.com -c user.name=t commit -q --allow-empty -m head
fake_release() {
  mkdir -p "$RELEASES_DIR/$1/.next" "$RELEASES_DIR/$1/node_modules/.bin"
  touch "$RELEASES_DIR/$1/.next/BUILD_ID"
  cat >"$RELEASES_DIR/$1/node_modules/.bin/next" <<'JS'
#!/usr/bin/env node
const a = process.argv, port = Number(a[a.indexOf("-p") + 1]), host = a[a.indexOf("-H") + 1];
const name = require("path").basename(process.cwd()).slice(0, 7);
require("http").createServer((q, r) => { r.setHeader("connection", "close"); r.end(name); }).listen(port, host);
process.on("SIGTERM", () => process.exit(0));
JS
  chmod +x "$RELEASES_DIR/$1/node_modules/.bin/next"
}
build_release() { fake_release "$1"; }
fake_release ${SHA.a}
active_sha=${SHA.a}; active_dir="$RELEASES_DIR/${SHA.a}"; active_port=${portA}
write_upstream ${portA}
start_next "$active_dir" ${portA} || { echo FIRST_START_FAILED; exit 1; }
start_proxy || { echo PROXY_FAILED; exit 1; }
deploy_sha ${SHA.b}; echo "DEPLOY=$? SERVED=$(curl -s "http://127.0.0.1:$PROXY_PORT/")"
echo "KEPT=$(ls "$RELEASES_DIR" | wc -l)"
traffic() {
  while [ ! -e "$work/stop" ]; do
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "http://127.0.0.1:$PROXY_PORT/" 2>/dev/null)
    echo "$code" >>"$work/codes"
  done
}
traffic & t=$!
sleep 0.5
printf '%s\\n' ${SHA.a} >"$SWITCH_REQUEST_FILE"
handle_switch_request; echo "ROLLBACK=$?"
sleep 0.5
touch "$work/stop"; wait "$t"
echo "SERVED_AFTER=$(curl -s "http://127.0.0.1:$PROXY_PORT/") RESULT=$(cat "$SWITCH_RESULT_FILE")"
awk '$1 == 200 { ok++ } $1 != 200 { fail++ } END { printf "FAIL=%d OK=%d\\n", fail, ok }' "$work/codes"
stop_next; stop_proxy
rm -rf "$work"
`,
    ],
    { encoding: "utf8", timeout: 85000 },
  );
  const out = result.stdout + result.stderr;
  assert.equal(result.status, 0, out);
  assert.match(out, /DEPLOY=0 SERVED=bbbbbbb/, out);
  assert.match(out, /KEPT=2/, out);
  assert.match(out, /ROLLBACK=0/, out);
  assert.match(out, new RegExp(`SERVED_AFTER=aaaaaaa RESULT=ok ${SHA.a}`), out);
  assert.match(out, /FAIL=0 OK=[1-9]/, out);
});
