import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { directProjectMenuHtml } from "./direct-project-menu";

const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const route = readFileSync("app/legacy-crm/route.ts", "utf8");

const menuOf = (html: string) => {
  const json = /window\.__RP_CRM_MENU_HTML__ = (".*?");\n/.exec(html)?.[1];
  assert.ok(json, "menu HTML is set before the CRM starts");
  return JSON.parse(json) as string;
};

test("the directly opened project card shows the /crm menu, Projects marked open", () => {
  const menu = menuOf(directProjectMenuHtml("manager"));
  assert.match(menu, /data-rp-crm-menu="1"/);
  assert.match(menu, /<a class="nav-item active" href="\/crm\/projects"/);
  assert.match(menu, /href="\/crm\/leads"/);
  assert.match(menu, /\/brand\/menu\/projects\.webp/);
  assert.doesNotMatch(menu, /Пульс бизнеса|CRM Operating System/);
});

test("a manager does not see owner-only items; the owner does", () => {
  assert.doesNotMatch(menuOf(directProjectMenuHtml("manager")), /Центр управления|Счета и карты/);
  assert.match(menuOf(directProjectMenuHtml("owner")), /Центр управления/);
});

test("leaving by the menu waits for unsent changes, like the card's other exits", () => {
  const html = directProjectMenuHtml("manager");
  assert.match(html, /cloudHasPendingChanges/);
  assert.match(html, /6000/);
  assert.doesNotMatch(menuOf(html), /<\/script/i);
});

test("the working CRM draws the given menu and keeps its own menu everywhere else", () => {
  assert.match(legacy, /typeof window\.__RP_CRM_MENU_HTML__ === 'string' \? window\.__RP_CRM_MENU_HTML__ : `\$\{navItems\.map/);
  assert.match(route, /directProjectMenuHtml\(session\.roles\.includes\(ROLE_CODES\.OWNER\) \? "owner" : "manager"\)/);
  assert.match(route, /privilegedWorkspace && !session\.preview && directProject\s*\?\s*directProjectMenuHtml/);
});
