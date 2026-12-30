import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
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

test("deploy names Danil and Misha by their CRM team card ids", () => {
  const boxes = gmailAliasMailboxes({ CRM_GMAIL_ALIASES: step().value })!;
  assert.deepEqual(boxes.map(box => [box.address, box.userId]), [
    ["info@rolan-pro.com", null],
    ["danil@rolan-pro.com", "u_m1"],
    ["michael@rolan-pro.com", "u_srv_a4ec8fef2e2b42ac8c"],
  ]);
});

// Stand-in for the server's psql: the CRM people as the database knows them. Danil's card is linked
// (legacy_user_ids), Misha's id is the one generated from his CRM user id.
const PEOPLE = { u_m1: "0d5b2c1e-7f3a-4c11-9e2a-5b6c7d8e9f01", u_srv_a4ec8fef2e2b42ac8c: "a4ec8fef-2e2b-42ac-8c3d-112233445566" };
const FAKE_PSQL = `#!/usr/bin/env bash
set -euo pipefail
id=""
for arg in "$@"; do case "$arg" in id=*) id="\${arg#id=}" ;; esac; done
sql="$(cat)"
[ -n "\${PGPASSWORD:-}" ] && [ "\$PGDATABASE" = crm ] || { echo "no database settings" >&2; exit 2; }
case "$sql" in
  *"ANY(legacy_user_ids) OR"*) [ "$id" = u_m1 ] && echo ${PEOPLE.u_m1} ;;
  *u_srv_*) [ "$id" = u_srv_a4ec8fef2e2b42ac8c ] && echo ${PEOPLE.u_srv_a4ec8fef2e2b42ac8c} ;;
esac
exit 0
`;

test("deploy writes the managers' addresses with their CRM user ids once, keeps one backup and the other settings", () => {
  const { value, run } = step();
  const directory = mkdtempSync(join(tmpdir(), "gmail-aliases-"));
  const envFile = join(directory, "production.env");
  const bin = join(directory, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "psql"), FAKE_PSQL);
  chmodSync(join(bin, "psql"), 0o755);
  const env = (aliases: string) => ({ ...process.env, PATH: `${bin}:${process.env.PATH}`, CRM_GMAIL_ALIASES: aliases });
  // The ssh pipe is replaced by a local bash on a copy of the server's file.
  const script = run
    .replaceAll("/home/runcloud/.rolanpro-crm.env.production.local", envFile)
    .replace(/\| ssh .*'bash -s'/, "| bash -s");
  try {
    writeFileSync(envFile, "UNRELATED_SETTING=preserved\nDATABASE_URL=postgresql://crm:secret@127.0.0.1:5432/crm\nCRM_GMAIL_ALIASES=\n", { mode: 0o600 });
    execFileSync("bash", ["-n", "-c", script]);
    execFileSync("bash", ["-c", script], { env: env(value) });
    const [aliases, unrelated] = readAliases(envFile);
    assert.equal(unrelated, "preserved");
    // The server keeps CRM user ids, which this release and the one before it both read.
    assert.deepEqual(JSON.parse(aliases), [
      { address: "danil@rolan-pro.com", user_id: PEOPLE.u_m1, label: "Данил" },
      { address: "michael@rolan-pro.com", user_id: PEOPLE.u_srv_a4ec8fef2e2b42ac8c, label: "Майкл" },
    ]);
    assert.deepEqual(gmailAliasMailboxes({ CRM_GMAIL_ALIASES: aliases })!.map(box => box.userId), [null, PEOPLE.u_m1, PEOPLE.u_srv_a4ec8fef2e2b42ac8c]);
    assert.equal(statSync(envFile).mode & 0o777, 0o600);
    const again = execFileSync("bash", ["-c", script], { env: env(value), encoding: "utf8" });
    assert.match(again, /already set/);
    assert.equal(readdirSync(directory).filter(name => name.includes("gmail-aliases-backup")).length, 1);
    assert.equal(readFileSync(envFile, "utf8").match(/^CRM_GMAIL_ALIASES=/gm)!.length, 1);
    // An address outside the company domain stops the release before the server is touched.
    assert.throws(() => execFileSync("bash", ["-c", script], {
      env: env('[{"address":"x@gmail.com","user_id":"u","label":"X"}]'),
      stdio: "ignore",
    }));
    // A card id that leads to no one in the CRM stops the release and leaves the file as it was.
    const before = readFileSync(envFile, "utf8");
    assert.throws(() => execFileSync("bash", ["-c", script], {
      env: env('[{"address":"danil@rolan-pro.com","user_id":"u_unknown","label":"X"}]'),
      stdio: "ignore",
    }));
    assert.equal(readFileSync(envFile, "utf8"), before);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
