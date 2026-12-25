import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { crmNavFor, crmSectionSrc } from "./nav";

test("Команда opens the staff and outside-worker tabs, and Подрядчики stays its own screen", () => {
  const owner = crmNavFor("owner").flatMap((group) => group.items);
  assert.equal(owner.find((item) => item.title === "Команда")?.href, "/crm/team");
  assert.equal(owner.find((item) => item.title === "Подрядчики")?.href, "/crm/contractors");
  const team = readFileSync("app/crm/team/page.tsx", "utf8");
  assert.match(team, /Штатные/);
  assert.match(team, /Внештатные/);
  assert.match(team, /ContractorsDirectory offstaff/);
  assert.match(team, /<PersonCard /, "«Штатные» shows the staff cards");
  assert.doesNotMatch(team, /WorkingFrame/);
  const directory = readFileSync("src/features/contractors/directory.tsx", "utf8");
  assert.match(directory, /\+ Внештатный/);
  assert.match(directory, /активен/);
  assert.match(directory, /в архиве/);
  assert.match(directory, /Ставка:/);
  assert.match(readFileSync("app/crm/contractors/page.tsx", "utf8"), /ContractorsDirectory/);
});

test("the previous team screen opens for the owner only, for edits, photo, pay, access and archive", () => {
  assert.deepEqual(crmSectionSrc("team", "owner"), { title: "Команда", src: "/legacy-crm#/section/team" });
  assert.equal(crmSectionSrc("team", "manager"), null);
  assert.match(readFileSync("app/crm/team/page.tsx", "utf8"), /const LEGACY_TEAM = "\/crm\/section\/team";/);
  assert.doesNotMatch(readFileSync("app/crm/section/[key]/page.tsx", "utf8"), /router\.replace\("\/crm\/team"\)/);
});
