import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Owner, 2026-11-27: «пока мы тестируем — сними все ограничения, все».
const route = readFileSync("app/api/v1/legacy-crm/state/route.ts", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const cabinet = readFileSync("private/legacy/project-cabinet.js", "utf8");

test("only the owner switches the testing mode; the saved switch decides", () => {
  assert.match(route, /if \(!isOwner && nextSettings && JSON\.stringify\(nextSettings\.testingMode/);
  assert.match(route, /const testingMode = \(currentSettings\.testingMode as \{ on\?: unknown \} \| undefined\)\?\.on === true;/);
  assert.match(stages, /function setCrmTestingMode\(on\) \{\s*if \(currentUser\(\)\?\.role !== 'owner'\) return;/);
});

test("while it is on, the business-rule checks do not reject a save", () => {
  for (const code of ["invalid_service_approval", "invalid_production_stage", "invalid_service_solution", "invalid_project_expense"]) {
    assert.match(route, new RegExp(`if ?\\(rule\\(\\w+\\)\\) return (?:apiError\\(400, ?|refuseSave\\()"${code}"`));
  }
  assert.match(route, /if \(!testingMode && !auth\.session\.roles\.includes\(ROLE_CODES\.OWNER\) && \(JSON\.stringify\(order\.googleAdsCostsReview\)/);
  assert.match(route, /if \(!testingMode && !auth\.session\.roles\.includes\(ROLE_CODES\.OWNER\) && \(order\.canonicalLeadId/);
});

test("in the browser, closed projects open for managers and stages skip checks", () => {
  assert.match(cabinet, /if \(typeof crmTestingMode === 'function' && crmTestingMode\(\)\) return false;/);
  assert.match(stages, /function crmImportMode\(\) \{\s*try \{ return crmTestingMode\(\) \|\|/);
  assert.match(stages, /onclick="setCrmTestingMode\(\$\{!testing\}\)"/);
});

// Owner, 2026-11-30: «он же менеджер… убери все блокировки, пока мы тестируем CRM».
test("while it is on, a manager works every project and picks any client, a fresh contact included", () => {
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  const start = html.indexOf("function currentUser() {");
  const end = html.indexOf("const ORDER_FINANCIAL_TIMELINE_KEYS");
  assert.ok(start > 0 && end > start);
  const run = () => new Function("db", "state", "getUser", "crmTestingMode",
    `${html.slice(start, end)}; return { owns: orderUserOwns, clients: visibleClientsForUser, orders: visibleOrdersForUser };`);
  const db = {
    clients: [{ id: "c_mine" }, { id: "c_other" }, { id: "c_fresh" }],
    orders: [{ id: "o1", managerId: "m1", clientId: "c_mine" }, { id: "o2", managerId: "m2", clientId: "c_other" }],
  };
  const users: Record<string, object> = { m1: { id: "m1", role: "manager" }, x1: { id: "x1", role: "measurer" } };
  const api = (on: boolean, userId = "m1") => run()(db, { currentUserId: userId }, (id: string) => users[id], () => on);
  const off = api(false);
  assert.equal(off.owns(db.orders[1]), false);
  assert.deepEqual(off.clients().map((c: { id: string }) => c.id), ["c_mine"]);
  const testing = api(true);
  assert.equal(testing.owns(db.orders[1]), true, "another manager's project opens");
  assert.equal(testing.orders().length, 2);
  assert.deepEqual(testing.clients().map((c: { id: string }) => c.id), ["c_mine", "c_other", "c_fresh"], "a contact with no project yet is choosable");
  assert.equal(api(true, "x1").owns(db.orders[1]), false, "field roles keep their own scope");
});

test("while it is on, the server takes a repeated contact and any lead", () => {
  assert.match(route, /if \(introducedDuplicate && !testingMode\) return duplicateClientError\(introducedDuplicate\);/);
  const claim = readFileSync("app/api/v1/leads/[leadId]/claim/route.ts", "utf8");
  assert.match(claim, /buildLeadAccessWhere\(leadId, testingMode \? undefined : managerId\)/);
  assert.match(claim, /where = testingMode \? \{ AND: \[base, open\] \}/);
  assert.match(claim, /\.\.\.\(managerId \? \{ assigned_manager_id: managerId \} : \{\}\)/, "the project still gets the manager's name");
  const leads = readFileSync("app/api/v1/leads/route.ts", "utf8");
  assert.match(leads, /const managerId = await crmTestingModeOn\(\) \? undefined : ownScope;/);
  // Another manager's lead is shown but never converted automatically by this browser.
  assert.match(leads, /other_manager_lead: Boolean\(lead\.assigned_manager && lead\.assigned_manager\.user_id !== ownScope\)/);
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  const auto = html.slice(html.indexOf("async function autoCreateDirectionProjects()"), html.indexOf("let leadAutoProjectTimer"));
  assert.match(auto, /if \(lead\.otherManagerLead\) continue;/);
  assert.match(html, /otherManagerLead: lead\.other_manager_lead === true,/);
  // Stage and «Спам / дубль» on such a lead work too.
  const patch = readFileSync("app/api/v1/leads/[leadId]/route.ts", "utf8");
  assert.match(patch, /const accessScope = await crmTestingModeOn\(\) \? undefined : managerId;/);
  assert.doesNotMatch(patch, /buildLeadAccessWhere\(leadId, managerId\)/);
  assert.match(readFileSync("src/features/legacy-crm/testing-mode.ts", "utf8"), /payload #>> '\{settings,testingMode,on\}'/);
});
