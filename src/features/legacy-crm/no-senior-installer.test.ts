import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

// Owner, 2026-12-28: «просто монтажники, все, никаких, я больше не буду никаких поблажек делать».
const legacy = ["private/legacy/rolanpro-crm-cloud.html", ...readdirSync("private/legacy").filter((name) => name.endsWith(".js")).map((name) => `private/legacy/${name}`)]
  .map((path) => ({ path, text: readFileSync(path, "utf8") }));

test("nobody is a senior installer: no title, no star, no extra percent anywhere in the CRM", () => {
  for (const { path, text } of legacy) {
    assert.doesNotMatch(text, /installerLevel|seniorInstaller|installerSeniorFactor|teamIsSeniorInstaller|INSTALLER_SENIOR|installer_senior|\bsiteLead\b/, path);
    assert.doesNotMatch(text, /Старш(ий|его|ему) (монтажник|в бригаде)|Надбавка старш|старшему/i, path);
  }
  const field = readFileSync("src/features/legacy-crm/field-workspace.ts", "utf8");
  assert.doesNotMatch(field, /siteLead|seniorInstaller/);
});

test("the stored senior mark stays: the migration deletes nothing", () => {
  const sql = readFileSync("prisma/migrations/20261229060000_no_senior_installer/migration.sql", "utf8");
  assert.match(sql, /installerLevel/);
  assert.match(sql, /left in the workspace/);
  assert.doesNotMatch(sql, /\b(DELETE|DROP|TRUNCATE|UPDATE)\b|jsonb_set|#-/i);
});

test("any installer of the project goes by the order on site, and the crew shares one order", () => {
  const store = readFileSync("src/features/installer-day/site-store.ts", "utf8");
  assert.doesNotMatch(store, /Старший|старший|where: \{ user_id: userId/);
  const day = readFileSync("private/legacy/installer-day.js", "utf8");
  assert.doesNotMatch(day, /installerDayLeads/);
});
