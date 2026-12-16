import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { crmNavFor } from "./nav";

test("owner and manager both see «Новые лиды» at the top of the menu and on the phone dock", () => {
  for (const role of ["owner", "manager"] as const) {
    const groups = crmNavFor(role);
    const first = groups[0];
    assert.equal(first?.title, "Главное");
    assert.equal(first?.items[1]?.title, "Новые лиды");
    assert.equal(first?.items[1]?.href, "/crm/leads");
    assert.equal(first?.items[1]?.ownerOnly, undefined);
    const sales = groups.find((group) => group.title === "Продажи");
    assert.ok(sales);
    assert.ok(!sales.items.some((item) => item.href === "/crm/leads"));
  }
  const shell = readFileSync("src/features/crm-shell/shell.tsx", "utf8");
  assert.match(shell, /href: "\/crm\/leads"/);
  assert.match(shell, /grid-cols-5/);
  assert.match(shell, /label: "Лиды"/);
});

test("«Новый лид» saves through the existing lead API", () => {
  const button = readFileSync("src/features/crm-shell/new-lead-button.tsx", "utf8");
  const page = readFileSync("app/crm/leads/page.tsx", "utf8");
  const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(button, /method: "POST"/);
  assert.match(button, /\/api\/v1\/leads/);
  assert.match(button, /\+ Новый лид/);
  assert.match(page, /<NewLeadButton onCreated=\{reload\} \/>/);
  assert.match(legacy, /tile\('Новый лид', 'имя и телефон'/);
  assert.match(legacy, /openManualLeadModal\(\)/);
  assert.match(legacy, /async function saveManualLead/);
  assert.match(legacy, /method: 'POST'/);
  assert.doesNotMatch(legacy, /tile\('Лиды'/);
});
