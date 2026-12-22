import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const workflow = () => readFileSync(".github/workflows/deploy-production.yml", "utf8");

/**
 * Деплой падал на проверке доступности уже ПОСЛЕ того, как сервер активировал
 * релиз: GitHub runner не открывал TCP до публичного адреса (curl 28), хотя
 * CRM на сервере отвечала. Решает проверка с самого сервера: /login и
 * /api/health на 127.0.0.1:3000. Публичный запрос только пишется в лог.
 */

test("main CI is keyed by commit so an older re-run cannot cancel the current main run", () => {
  const source = readFileSync(".github/workflows/ci.yml", "utf8");
  assert.match(source, /ci-main-\{0\}', github\.sha/);
  assert.match(source, /ci-pr-\{0\}', github\.event\.pull_request\.number/);
  assert.doesNotMatch(source, /group: ci-\$\{\{ github\.workflow \}\}-\$\{\{ github\.ref \}\}/);
});

test("only a successful main CI run shares the production deploy lock", () => {
  const source = workflow();
  assert.match(source, /branches:\n      - main/);
  assert.match(source, /group: \$\{\{ github\.event\.workflow_run\.conclusion == 'success' && 'production'/);
  assert.match(source, /cancel-in-progress: false/);
  assert.match(source, /production-idle-/);
});

test("the health check retries and asks the server itself", () => {
  const source = workflow();

  assert.match(source, /for health in \$\(seq 1 20\); do/);
  assert.match(source, /http:\/\/127\.0\.0\.1:3000\/login/);
  assert.match(source, /http:\/\/127\.0\.0\.1:3000\/api\/health/);
  assert.match(source, /sslip\.io\/login/);
  assert.match(source, /Health check \$health\/20 did not answer yet/);
  assert.match(source, /did not answer on the server within the extended warm-up window/);
  assert.match(source, /The release never became active on the server/);
});

test("an activated release is reported before the site is probed", () => {
  const source = workflow();
  const activation = source.indexOf("is active on the server. Checking that it answers.");
  const probe = source.indexOf("for health in");

  assert.ok(activation > 0, "the workflow announces that the release is active");
  assert.ok(probe > activation, "the announcement comes before the health probe");
});

test("a runner that cannot reach the public page does not fail a release the server is serving", () => {
  const script = workflow().split("      - name: Wait for server deployment\n")[1].split("        run: |\n")[1].replace(/^          /gm, "");
  const directory = mkdtempSync(join(tmpdir(), "crm-deploy-health-"));
  const capture = join(directory, "calls");
  writeFileSync(join(directory, "ssh"), `#!/bin/sh
remote=""
for arg in "$@"; do remote="$arg"; done
case "$remote" in
  *active-release*) printf '%s\\n' "$EXPECTED_SHA" ;;
  *api/health*)
    if [ "$HEALTH_TEST_LOCAL" = ok ]; then printf '%s' '{"ok":true}'; else printf '%s' ''; fi ;;
  */login*)
    if [ "$HEALTH_TEST_LOCAL" = ok ]; then printf '%s' '200'; else printf '%s' '000'; fi ;;
  *) printf '%s\\n' "$EXPECTED_SHA" ;;
esac
`, { mode: 0o700 });
  writeFileSync(join(directory, "sleep"), "#!/bin/sh\nexit 0\n", { mode: 0o700 });
  writeFileSync(join(directory, "curl"), '#!/bin/sh\nprintf "probe\\n" >> "$HEALTH_TEST_CAPTURE"\necho "External health http=000 tcp=0 tls=0 total=20"\necho "fixture connection timeout" >&2\nexit 28\n', { mode: 0o700 });
  const env = { ...process.env, PATH: directory + ":" + process.env.PATH, EXPECTED_SHA: "a".repeat(40), HEALTH_TEST_CAPTURE: capture };
  try {
    const serving = spawnSync("bash", [], { input: script, encoding: "utf8", env: { ...env, HEALTH_TEST_LOCAL: "ok" } });
    assert.equal(serving.status, 0, serving.stderr);
    assert.match(serving.stdout, /Production is serving/);
    assert.match(serving.stdout, /public probe from this runner did not connect/);
    assert.equal(readFileSync(capture, "utf8").trim().split("\n").length, 1);

    rmSync(capture);
    const down = spawnSync("bash", [], { input: script, encoding: "utf8", env: { ...env, HEALTH_TEST_LOCAL: "down" } });
    assert.equal(down.status, 1);
    assert.match(down.stderr, /did not answer on the server within the extended warm-up window/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
