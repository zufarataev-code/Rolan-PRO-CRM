import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";

// Dec 8 2026: the on-server `next build` (10-15 minutes on 2 cores) made the
// CRM stop answering phones. GitHub Actions now builds .next and uploads it to
// the server; deploy/watch-production.sh unpacks it instead of building, and
// still builds on the server when the archive is missing or wrong. These tests
// source the watcher (sourcing does not start it) and drive build_release with
// a fake checkout, fake npm/prisma and real tar/sha256sum.

const SCRIPT = "deploy/watch-production.sh";
const WORKFLOW = ".github/workflows/deploy-production.yml";
const SHA = "abc1234def5678";

function runScenario(body: string) {
  const prelude = `
set -uo pipefail
work=$(mktemp -d)
export ROLANPRO_PREBUILT_DIR="$work/prebuilt"
source ${SCRIPT}
set +e
RELEASES_DIR="$work/releases"; mkdir -p "$RELEASES_DIR" "$PREBUILT_DIR"
APP_DIR="$work/app"; mkdir -p "$APP_DIR"
APPLIED_MIGRATIONS_DIR="$work/applied"
ENV_BACKUP="$work/env"; echo 'NEXT_PUBLIC_X=1' >"$ENV_BACKUP"
log() { printf 'LOG %s\\n' "$*"; }
supervise_next() { :; }
wait_for_database() { return 0; }
backup_database() { return 0; }
# Fake checkout: package files plus prisma/tsx stand-ins that succeed.
fixture="$work/fixture"; mkdir -p "$fixture/node_modules/.bin" "$fixture/prisma"
printf '#!/bin/sh\\nexit 0\\n' >"$fixture/node_modules/.bin/prisma"
printf '#!/bin/sh\\nexit 0\\n' >"$fixture/node_modules/.bin/tsx"
chmod +x "$fixture/node_modules/.bin/prisma" "$fixture/node_modules/.bin/tsx"
git() { tar -cf - -C "$fixture" .; }
# npm and prisma generate are recorded, everything else (tar) really runs.
run_guarded() {
  case " $* " in
    *" npm run build"*) echo "LOCAL_BUILD"; mkdir -p "$2/.next"; echo local >"$2/.next/BUILD_ID"; return 0 ;;
    *" npm "*|*"prisma generate"*) return 0 ;;
  esac
  "$@"
}
make_archive() { # sha written into ROLANPRO_COMMIT
  local src="$work/build-$1"; mkdir -p "$src/.next/server"
  echo github >"$src/.next/BUILD_ID"; echo "$1" >"$src/.next/ROLANPRO_COMMIT"
  tar -czf "$PREBUILT_DIR/${SHA}.tar.gz" -C "$src" .next
  sha256sum "$PREBUILT_DIR/${SHA}.tar.gz" | cut -d' ' -f1 >"$PREBUILT_DIR/${SHA}.tar.gz.sha256"
}
`;
  const result = spawnSync("bash", ["-c", prelude + body], { encoding: "utf8", timeout: 30000 });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  return result.stdout;
}

test("a GitHub-built release is unpacked and the server build is skipped", () => {
  const out = runScenario(`
make_archive ${SHA}
build_release ${SHA}; echo "RC=$?"
echo "BUILD_ID=$(cat "$RELEASES_DIR/${SHA}/.next/BUILD_ID")"
echo "LEFT=$(ls -A "$PREBUILT_DIR" | wc -l | tr -d ' ')"
`);
  assert.match(out, /Using release abc1234def5678 built by GitHub/);
  assert.doesNotMatch(out, /LOCAL_BUILD/);
  assert.match(out, /RC=0/);
  assert.match(out, /BUILD_ID=github/);
  assert.match(out, /LEFT=0/, "the used archive is removed after publishing");
});

test("no archive means the server builds as before", () => {
  const out = runScenario(`
build_release ${SHA}; echo "RC=$?"
echo "BUILD_ID=$(cat "$RELEASES_DIR/${SHA}/.next/BUILD_ID")"
`);
  assert.match(out, /No GitHub-built release/);
  assert.match(out, /LOCAL_BUILD/);
  assert.match(out, /RC=0/);
  assert.match(out, /BUILD_ID=local/);
});

test("an archive with a wrong checksum is discarded and the server builds", () => {
  const out = runScenario(`
make_archive ${SHA}
echo 0000 >"$PREBUILT_DIR/${SHA}.tar.gz.sha256"
build_release ${SHA}; echo "RC=$?"
echo "BUILD_ID=$(cat "$RELEASES_DIR/${SHA}/.next/BUILD_ID")"
`);
  assert.match(out, /failed its checksum/);
  assert.match(out, /LOCAL_BUILD/);
  assert.match(out, /BUILD_ID=local/);
});

test("an archive built from another commit is not used", () => {
  const out = runScenario(`
make_archive someothercommit
build_release ${SHA}; echo "RC=$?"
echo "BUILD_ID=$(cat "$RELEASES_DIR/${SHA}/.next/BUILD_ID")"
`);
  assert.match(out, /from another commit/);
  assert.match(out, /LOCAL_BUILD/);
  assert.match(out, /BUILD_ID=local/);
});

test("the GitHub build job holds no secrets and the upload comes before production advances", () => {
  const workflow = readFileSync(WORKFLOW, "utf8");
  const buildJob = workflow.split("\n  build:\n")[1].split("\n  deploy:\n")[0];
  assert.doesNotMatch(buildJob, /secrets\./);
  assert.doesNotMatch(buildJob, /environment:/);
  assert.match(buildJob, /ROLANPRO_COMMIT/);
  assert.match(buildJob, /--exclude=\.next\/cache/);

  const upload = workflow.indexOf("      - name: Upload the GitHub-built release to the server\n");
  const advance = workflow.indexOf("      - name: Advance production to verified main commit\n");
  assert.ok(upload > 0 && advance > upload, "archive must reach the server before the watcher sees the commit");
  assert.match(workflow, /continue-on-error: true/);
  assert.match(workflow, /!cancelled\(\)/);

  const watcher = readFileSync(SCRIPT, "utf8");
  assert.match(watcher, /PREBUILT_DIR="\$\{ROLANPRO_PREBUILT_DIR:-\/home\/runcloud\/rolanpro-crm-prebuilt\}"/);
});

// Dec 13 2026: the server's checkout moved to each merge minutes before GitHub
// had built it, so the server built all four merges itself. A new commit now
// waits for its archive (the CRM keeps serving meanwhile) and is built on the
// server only when the wait runs out.
test("a new commit waits for GitHub's build, then deploys as soon as it arrives", () => {
  const out = runScenario(`
PREBUILT_WAIT_SECONDS=1800
clock=1000; now_epoch() { echo "$clock"; }
prebuilt_is_pending ${SHA}; echo "FIRST=$?"
clock=1600; prebuilt_is_pending ${SHA}; echo "STILL=$?"
make_archive ${SHA}
clock=1700; prebuilt_is_pending ${SHA}; echo "ARRIVED=$?"
`);
  assert.match(out, /no GitHub-built release yet; waiting up to 30 min/);
  assert.match(out, /FIRST=0/);
  assert.match(out, /STILL=0/);
  assert.match(out, /ARRIVED=1/);
});

test("the wait runs out and the server builds; a newer commit starts its own wait", () => {
  const out = runScenario(`
PREBUILT_WAIT_SECONDS=1800
clock=1000; now_epoch() { echo "$clock"; }
prebuilt_is_pending ${SHA}; echo "FIRST=$?"
clock=2800; prebuilt_is_pending ${SHA}; echo "TIMEOUT=$?"
clock=2810; prebuilt_is_pending newercommit; echo "NEWER=$?"
mkdir -p "$RELEASES_DIR/built/.next"; echo x >"$RELEASES_DIR/built/.next/BUILD_ID"
prebuilt_is_pending built; echo "ALREADY_BUILT=$?"
PREBUILT_WAIT_SECONDS=0; prebuilt_is_pending another; echo "DISABLED=$?"
`);
  assert.match(out, /FIRST=0/);
  assert.match(out, /did not arrive in 30 min/);
  assert.match(out, /TIMEOUT=1/);
  assert.match(out, /NEWER=0/);
  assert.match(out, /ALREADY_BUILT=1/);
  assert.match(out, /DISABLED=1/);
});

test("the watcher loop checks for a pending GitHub build before deploying", () => {
  const watcher = readFileSync(SCRIPT, "utf8");
  const loop = watcher.slice(watcher.indexOf("  while true; do"));
  const pending = loop.indexOf('prebuilt_is_pending "$current_sha"');
  const deploy = loop.indexOf('deploy_sha "$current_sha"');
  assert.ok(pending > 0 && deploy > pending, "the wait must come before the deploy");
  assert.match(watcher, /PREBUILT_WAIT_SECONDS="\$\{ROLANPRO_PREBUILT_WAIT_SECONDS:-1800\}"/);
});
