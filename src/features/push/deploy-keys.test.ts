import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { pushConfig } from "./config";

function remoteScript() {
  const workflow = readFileSync(".github/workflows/deploy-production.yml", "utf8");
  const step = workflow.split("      - name: Ensure phone push keys exist on the server\n")[1].split("\n      - name:")[0];
  assert.doesNotMatch(step, /secrets\./, "keys are made on the server, not stored in GitHub");
  const run = step.split("        run: |\n")[1].replace(/^          /gm, "");
  return run.split("<<'REMOTE'\n")[1].split("\nREMOTE")[0];
}

function readEnv(file: string) {
  const out = execFileSync("bash", ["-c", 'set -a; . "$1"; printf "%s\\n%s\\n%s" "$VAPID_PUBLIC_KEY" "$VAPID_PRIVATE_KEY" "$UNRELATED_SETTING"', "_", file], { encoding: "utf8" });
  const [publicKey, privateKey, unrelated] = out.split("\n");
  return { publicKey, privateKey, unrelated };
}

test("deploy makes valid push keys on the server once, keeps them after, and never prints them", () => {
  const directory = mkdtempSync(join(tmpdir(), "push-keys-"));
  const envFile = join(directory, "production.env");
  const script = remoteScript().replaceAll("/home/runcloud/.rolanpro-crm.env.production.local", join(directory, "production.env"));
  try {
    // Copied from .env.example: quoted empty keys are missing keys, not existing ones.
    writeFileSync(envFile, 'UNRELATED_SETTING=preserved\nVAPID_PUBLIC_KEY=""\nVAPID_PRIVATE_KEY=""\n', { mode: 0o600 });
    execFileSync("bash", ["-n", "-c", script]);
    const first = execFileSync("bash", ["-c", script], { encoding: "utf8" });
    assert.equal(first.trim(), "Push keys created on the server.");
    const keys = readEnv(envFile);
    assert.equal(keys.unrelated, "preserved");
    assert.ok(pushConfig({ NODE_ENV: "test", VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey }), "pushes turn on with these keys");
    assert.ok(!first.includes(keys.privateKey));
    assert.equal(statSync(envFile).mode & 0o777, 0o600);
    assert.equal(readdirSync(directory).filter((name) => name.includes("push-backup")).length, 1);

    const second = execFileSync("bash", ["-c", script], { encoding: "utf8" });
    assert.match(second, /already on the server/);
    assert.deepEqual(readEnv(envFile), keys, "a later deploy never replaces the keys (phones would have to re-subscribe)");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
