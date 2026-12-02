import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const start = html.indexOf("function renderClients() {");
const page = html.slice(start, html.indexOf("\n}\n", start));

// Owner, 2026-12-02: «вижу карточку, но не могу провалиться в проект».
test("the client card counts the client's own projects, not every project in the CRM", () => {
  assert.match(page, /const ownOrders = orders\.filter\(o => o\.clientId === c\.id\)/);
  assert.match(page, /<div class="font-semibold">\$\{ownOrders\.length\}<\/div>/);
  assert.doesNotMatch(page, /<div class="font-semibold">\$\{orders\.length\}<\/div>/);
});

test("every project of the client opens from the card, and the client can be edited there", () => {
  assert.match(page, /class="client-project-row" onclick="event\.stopPropagation\(\); openOrder\('\$\{o\.id\}'\)"/);
  assert.match(page, /ownOrders\.slice\(0, 5\)\.map\(projectRow\)/);
  assert.match(page, /ownOrders\.slice\(5\)\.map\(projectRow\)/, "the rest are one tap away, none is hidden");
  assert.match(page, /openClientContactProfile\('\$\{c\.id\}'\)">✏️ Изменить/);
  assert.match(html, /\.client-project-row \{[^}]*min-height: 40px/);
});

// Owner, 2026-12-02 (Zakaz #903 на этапе «Замер выполнен»): «пишет, что монтаж просрочен».
test("an installation is overdue only for a project that is on the installation stage", () => {
  const a = html.indexOf("function orderKanbanUrgency(o) {");
  const body = html.slice(a, html.indexOf("\n}\n", a) + 3);
  const urgency = new Function("getClient", "orderKanbanDebt", `${body}; return orderKanbanUrgency;`)(() => ({}), () => 0) as (o: unknown) => { label: string } | null;
  const past = new Date(Date.now() - 5 * 864e5).toISOString();
  for (const status of ["new", "measurement_scheduled", "measurement_done", "proposal_sent", "proposal_accepted"]) {
    assert.notEqual(urgency({ status, installationAt: past })?.label, "Просрочен монтаж", status);
  }
  for (const status of ["installation_scheduled", "installation_accepted", "installation_en_route", "installation_in_progress"]) {
    assert.equal(urgency({ status, installationAt: past })?.label, "Просрочен монтаж", status);
  }
  assert.notEqual(urgency({ status: "completed", installationAt: past })?.label, "Просрочен монтаж");
});
