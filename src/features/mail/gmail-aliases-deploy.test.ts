import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { gmailAliasMailboxes } from "./gmail-aliases-core";

function step() {
  const workflow = readFileSync(".github/workflows/deploy-production.yml", "utf8");
  const body = workflow.split("      - name: Sync managers' mail addresses\n")[1].split("\n      - name:")[0];
  assert.doesNotMatch(body, /secrets\./, "the addresses are public and reviewed in Git");
  const value = body.match(/CRM_GMAIL_ALIASES: '(.+)'\n/)![1];
  const run = body.split("        run: |\n")[1].replace(/^          /gm, "");
  return { value, run };
}

function readAliases(file: string) {
  return execFileSync("bash", ["-c", 'set -a; . "$1"; printf "%s\\n%s" "$CRM_GMAIL_ALIASES" "$UNRELATED_SETTING"', "_", file], { encoding: "utf8" }).split("\n");
}

test("deploy gives Danil and Misha their own boxes by their CRM team ids", () => {
  const boxes = gmailAliasMailboxes({ CRM_GMAIL_ALIASES: step().value })!;
  assert.deepEqual(boxes.map(box => [box.address, box.userId]), [
    ["info@rolan-pro.com", null],
    ["danil@rolan-pro.com", "u_m1"],
    ["michael@rolan-pro.com", "u_srv_a4ec8fef2e2b42ac8c"],
  ]);
});

test("deploy writes the managers' addresses once, keeps one backup and the other settings", () => {
  const { value, run } = step();
  const directory = mkdtempSync(join(tmpdir(), "gmail-aliases-"));
  const envFile = join(directory, "production.env");
  // The ssh pipe is replaced by a local bash on a copy of the server's file.
  const script = run
    .replaceAll("/home/runcloud/.rolanpro-crm.env.production.local", envFile)
    .replace(/\| ssh .*'bash -s'/, "| bash -s");
  try {
    writeFileSync(envFile, "UNRELATED_SETTING=preserved\nCRM_GMAIL_ALIASES=\n", { mode: 0o600 });
    execFileSync("bash", ["-n", "-c", script]);
    execFileSync("bash", ["-c", script], { env: { ...process.env, CRM_GMAIL_ALIASES: value } });
    const [aliases, unrelated] = readAliases(envFile);
    assert.equal(unrelated, "preserved");
    assert.deepEqual(JSON.parse(aliases), JSON.parse(value));
    assert.equal(statSync(envFile).mode & 0o777, 0o600);
    const again = execFileSync("bash", ["-c", script], { env: { ...process.env, CRM_GMAIL_ALIASES: value }, encoding: "utf8" });
    assert.match(again, /already set/);
    assert.equal(readdirSync(directory).filter(name => name.includes("gmail-aliases-backup")).length, 1);
    assert.equal(readFileSync(envFile, "utf8").match(/^CRM_GMAIL_ALIASES=/gm)!.length, 1);
    // An address outside the company domain stops the release before the server is touched.
    assert.throws(() => execFileSync("bash", ["-c", script], {
      env: { ...process.env, CRM_GMAIL_ALIASES: '[{"address":"x@gmail.com","user_id":"u","label":"X"}]' },
      stdio: "ignore",
    }));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
