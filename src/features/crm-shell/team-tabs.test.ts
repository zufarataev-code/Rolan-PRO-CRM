import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { crmNavFor, crmTeamFrame } from "./nav";

test("Команда opens the staff and outside-worker tabs, and Подрядчики stays its own screen", () => {
  const owner = crmNavFor("owner").flatMap((group) => group.items);
  assert.equal(owner.find((item) => item.title === "Команда")?.href, "/crm/team");
  assert.equal(owner.find((item) => item.title === "Подрядчики")?.href, "/crm/contractors");
  assert.deepEqual(crmTeamFrame("/crm/team", "owner", false), { title: "Команда", src: "/legacy-crm#/section/team" });
  assert.equal(crmTeamFrame("/crm/team", "owner", true), null);
  assert.equal(crmTeamFrame("/crm/team", "manager", false), null);
  const team = readFileSync("app/crm/team/page.tsx", "utf8");
  assert.match(team, /Штатные/);
  assert.match(team, /Внештатные/);
  assert.match(team, /ContractorsDirectory offstaff/);
  assert.doesNotMatch(team, /WorkingFrame/);
  assert.match(readFileSync("src/features/crm-shell/nav.ts", "utf8"), /crmTeamFrame/);
  assert.match(readFileSync("src/features/crm-shell/shell.tsx", "utf8"), /crmTeamFrame/);
  const directory = readFileSync("src/features/contractors/directory.tsx", "utf8");
  assert.match(directory, /\+ Внештатный/);
  assert.match(directory, /активен/);
  assert.match(directory, /в архиве/);
  assert.match(directory, /Ставка:/);
  assert.match(readFileSync("app/crm/contractors/page.tsx", "utf8"), /ContractorsDirectory/);
});
