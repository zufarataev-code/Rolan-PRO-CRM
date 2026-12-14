import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

// Dec 11 2026: the first numbered release (v2026.12.10-1) went live, but its
// GitHub release was not published. With no release yet, `gh api
// releases/latest` answers 404 and prints the error body on stdout, which the
// step took as the previous tag. These tests run the two release steps of the
// deploy workflow with stand-in `gh` and `ssh`.

const SHA = "a".repeat(40);
const OTHER = "b".repeat(40);

function step(name: string) {
  const source = readFileSync(".github/workflows/deploy-production.yml", "utf8");
  return source
    .split(`      - name: ${name}\n`)[1]
    .split("        run: |\n")[1]
    .split("\n      - name: ")[0]
    .replace(/^          /gm, "");
}

// gh: GH_RELEASES (JSON list), GH_LATEST ("" = 404), GH_TAGS (refs, one per
// line); every call is logged. ssh prints SSH_OUT.
function run(script: string, env: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "crm-release-"));
  const calls = join(dir, "calls");
  writeFileSync(
    join(dir, "gh"),
    `#!/usr/bin/env bash
printf '%s\\n' "$*" >>"${calls}"
case "$*" in
  *releases/latest*)
    if [ -z "$GH_LATEST" ]; then echo '{"message":"Not Found","status":"404"}'; echo 'gh: Not Found (HTTP 404)' >&2; exit 1; fi
    echo "$GH_LATEST" ;;
  *releases/tags/*) echo '{"message":"Not Found"}'; exit 1 ;;
  *releases/generate-notes*) echo "notes since $GH_LATEST" ;;
  *"-X POST"*releases*) echo "https://github.com/x/y/releases/tag/new" ;;
  *"releases?per_page"*) printf '%s' "$GH_RELEASES" | jq -r '.[] | select(.target_commitish == "'"$EXPECTED_SHA"'") | .tag_name' ;;
  *matching-refs*) printf '%s' "$GH_TAGS" ;;
esac
`,
    { mode: 0o700 },
  );
  writeFileSync(join(dir, "ssh"), '#!/usr/bin/env bash\nprintf "%b" "$SSH_OUT"\n', { mode: 0o700 });
  writeFileSync(calls, "");
  const output = join(dir, "output");
  writeFileSync(output, "");
  const result = spawnSync("bash", [], {
    input: script,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      HOME: dir,
      GITHUB_REPOSITORY: "x/y",
      GITHUB_OUTPUT: output,
      GITHUB_STEP_SUMMARY: join(dir, "summary"),
      EXPECTED_SHA: SHA,
      GH_RELEASES: "[]",
      GH_LATEST: "",
      GH_TAGS: "",
      SSH_OUT: "",
      ...env,
    },
  });
  const log = readFileSync(calls, "utf8");
  const out = readFileSync(output, "utf8");
  rmSync(dir, { recursive: true, force: true });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, calls: log, output: out };
}

const today = spawnSync("bash", ["-c", "TZ=America/Los_Angeles date +%Y.%m.%d"], { encoding: "utf8" }).stdout.trim();

test("the first release is published without a previous tag", () => {
  const result = run(step("Publish the numbered release"), {
    SSH_OUT: `${SHA}\n`,
    RELEASE_VERSION: "v2026.12.10-1",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.calls, /previous_tag_name/);
  assert.doesNotMatch(result.calls, /generate-notes/);
  assert.match(result.calls, /-X POST repos\/x\/y\/releases -f tag_name=v2026\.12\.10-1/);
  assert.match(result.calls, /Первый релиз с номером/);
});

test("a later release lists the changes since the previous release", () => {
  const result = run(step("Publish the numbered release"), {
    SSH_OUT: `${SHA}\n`,
    RELEASE_VERSION: "v2026.12.11-1",
    GH_LATEST: "v2026.12.10-1",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.calls, /generate-notes .*previous_tag_name=v2026\.12\.10-1/);
  assert.match(result.calls, /notes since v2026\.12\.10-1/);
});

test("nothing is published when the server does not run the commit", () => {
  const result = run(step("Publish the numbered release"), { SSH_OUT: `${OTHER}\n`, RELEASE_VERSION: "v2026.12.10-1" });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /no release is published/);
  assert.doesNotMatch(result.calls, /-X POST/);
});

test("the release number counts numbers the server already gave, not only GitHub releases", () => {
  const fresh = run(step("Pick the release number"), {});
  assert.equal(fresh.status, 0, fresh.stderr);
  assert.match(fresh.output, new RegExp(`version=v${today.replace(/\./g, "\\.")}-1`));

  const afterServer = run(step("Pick the release number"), {
    SSH_OUT: `${OTHER}\\tv${today}-1\\n`,
  });
  assert.equal(afterServer.status, 0, afterServer.stderr);
  assert.match(afterServer.output, new RegExp(`version=v${today.replace(/\./g, "\\.")}-2`));

  const afterTags = run(step("Pick the release number"), {
    SSH_OUT: `${OTHER}\\tv${today}-1\\n`,
    GH_TAGS: `refs/tags/v${today}-3\n`,
  });
  assert.match(afterTags.output, new RegExp(`version=v${today.replace(/\./g, "\\.")}-4`));
});

test("a re-run keeps the number the commit already has, on GitHub or on the server", () => {
  const onServer = run(step("Pick the release number"), { SSH_OUT: `${SHA}\\tv2026.12.10-1\\n` });
  assert.match(onServer.output, /version=v2026\.12\.10-1/);

  const onGitHub = run(step("Pick the release number"), {
    GH_RELEASES: JSON.stringify([{ target_commitish: SHA, tag_name: "v2026.12.09-2" }]),
  });
  assert.match(onGitHub.output, /version=v2026\.12\.09-2/);
});
