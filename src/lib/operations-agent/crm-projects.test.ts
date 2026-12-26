import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { withQuickProject } from "@/features/crm-shell/quick-project-save";
import { mcpToolListing, MCP_TOOLS } from "@/lib/mcp/tools";
import { isHighRiskOperationsAction, isOperationsAgentWriteAction } from "@/lib/operations-agent/policy";

import { planCrmProject, serviceIdFor } from "./crm-projects";

type Row = Record<string, any>;

const workspace = (): Row => ({
  users: [
    { id: "u_o1", name: "Zufar", role: "owner" },
    { id: "u_m1", name: "Misha Ivanov", role: "manager" },
  ],
  clients: [{ id: "c1", firstName: "Anna", lastName: "Lee", name: "Anna Lee", phone: "(818) 555-0101", email: "anna@example.com" }],
  orders: [],
  settings: { pricePerM2: 0 },
});

const args = (extra: Row = {}) => ({
  first_name: "John",
  last_name: "Smith",
  phone: "818-555-0199",
  email: "john@example.com",
  address: "123 Main St, Westlake Village, CA 91361",
  service: "смарт",
  source: "call",
  notes: "Хочет смарт на 2 окна",
  ...extra,
});

const now = new Date("2026-12-18T01:00:00Z");

// Owner, 2026-12-18: «ты даёшь ему команду, он создаёт проект в CRM».
test("creating a project is a write tool the owner switches on", () => {
  const tool = MCP_TOOLS.find((item) => item.name === "create_crm_project");
  assert.equal(tool?.write, true);
  assert.equal(isOperationsAgentWriteAction("create_crm_project"), true);
  assert.equal(isHighRiskOperationsAction("create_crm_project"), false);
  assert.equal(mcpToolListing(false).some((item) => item.name === "create_crm_project"), false);
  assert.equal(mcpToolListing(true).some((item) => item.name === "create_crm_project"), true);
});

test("services are named by id or by a word", () => {
  assert.equal(serviceIdFor("smart_film").id, "smart_film");
  assert.equal(serviceIdFor("Смарт плёнка").id, "smart_film");
  assert.equal(serviceIdFor("solar").id, "solar_film");
  assert.equal(serviceIdFor("safety").id, "protective_film");
  assert.equal(serviceIdFor("").id, "");
  assert.ok(serviceIdFor("пицца").problem);
});

test("the project is the same record the CRM's form makes, marked as made through the gateway", () => {
  const plan = planCrmProject(workspace(), args(), { scope: null, source: "claude" }, now);
  assert.equal(plan.ok && plan.added, true);
  if (!plan.ok || !plan.added) return;
  const order = plan.draft.order as Row;
  assert.match(order.number, /^R-261218-\d{3}$/);
  assert.equal(order.status, "new");
  assert.equal(order.managerId, "u_o1");
  assert.equal(order.serviceType, "smart_film");
  assert.equal(order.leadSource, "call");
  assert.equal(order.createdVia, "ai_gateway_claude");
  assert.equal(order.timeline[0].note, "Создан через шлюз CRM (Claude)");
  assert.equal(order.clientNotificationsMuted, true);
  assert.equal((plan.draft.client as Row).phone, "818-555-0199");
  const { next } = withQuickProject(workspace(), plan.draft, "a".repeat(48), now.toISOString());
  assert.equal(next.orders.length, 1);
  assert.equal(next.clients.length, 2);
});

test("an existing client is found by phone, and the same project twice in a day is one project", () => {
  const plan = planCrmProject(workspace(), args({ first_name: "Anna", last_name: "Lee", phone: "8185550101", email: "anna@example.com" }), { scope: null, source: "claude" }, now);
  assert.ok(plan.ok && plan.added);
  if (!plan.ok || !plan.added) return;
  assert.equal(plan.draft.order.clientId, "c1");
  const { next } = withQuickProject(workspace(), plan.draft, "a".repeat(48), now.toISOString());
  const again = planCrmProject(next, args({ first_name: "Anna", last_name: "Lee", phone: "8185550101", email: "anna@example.com" }), { scope: null, source: "claude" }, new Date(now.getTime() + 3600_000));
  assert.equal(again.ok && !again.added, true);
});

test("the form's rules hold, and a manager's key makes projects only for that manager", () => {
  const noEmail = planCrmProject(workspace(), args({ email: "" }), { scope: null, source: "claude" }, now);
  assert.equal(noEmail.ok && noEmail.added, true);
  assert.equal(planCrmProject(workspace(), args({ address: "" }), { scope: null, source: "claude" }, now).ok, false);
  const forOwner = planCrmProject(workspace(), args({ responsible: "Zufar" }), { scope: ["u_m1"], source: "claude" }, now);
  assert.equal(forOwner.ok ? "ok" : forOwner.code, "forbidden");
  const own = planCrmProject(workspace(), args(), { scope: ["u_m1"], source: "claude" }, now);
  assert.equal(own.ok && own.added ? (own.draft.order as Row).managerId : null, "u_m1");
  const misha = planCrmProject(workspace(), args({ responsible: "Misha" }), { scope: null, source: "claude" }, now);
  assert.equal(misha.ok && misha.added ? (misha.draft.order as Row).managerId : null, "u_m1");
});

test("the form and the gateway save a project through the same code", () => {
  const route = readFileSync("app/api/v1/crm-ui/projects/route.ts", "utf8");
  const gateway = readFileSync("src/lib/operations-agent/crm-projects.ts", "utf8");
  for (const source of [route, gateway]) {
    assert.match(source, /buildQuickProject\(/);
    assert.match(source, /withQuickProject\(/);
  }
});

test("a project for an existing client keeps what the client's card says", () => {
  const data = workspace();
  data.clients[0] = { ...data.clients[0], accountType: "b2b", relationshipType: "regular", source: "referral", companyName: "Lee Studio" };
  const plan = planCrmProject(data, { client_id: "c1", address: "9 Oak Ave, Agoura Hills, CA 91301", service: "смарт" }, { scope: null, source: "claude" }, now);
  assert.ok(plan.ok && plan.added);
  if (!plan.ok || !plan.added) return;
  const card = plan.draft.updatedClient as Row;
  assert.equal(card.accountType, "b2b");
  assert.equal(card.relationshipType, "regular");
  assert.equal(card.source, "referral");
  assert.equal(card.companyName, "Lee Studio");
  assert.equal(card.email, "anna@example.com");
  // Found by phone with nothing else named: the card stays as it is too.
  const byPhone = planCrmProject(data, { phone: "8185550101", address: "9 Oak Ave, Agoura Hills, CA 91301", service: "смарт" }, { scope: null, source: "claude" }, now);
  assert.ok(byPhone.ok && byPhone.added);
  if (byPhone.ok && byPhone.added) assert.equal((byPhone.draft.updatedClient as Row).relationshipType, "regular");
  // An id that is not a client is said plainly.
  const missing = planCrmProject(data, { client_id: "nope", address: "9 Oak Ave", service: "смарт" }, { scope: null, source: "claude" }, now);
  assert.equal(!missing.ok && missing.code, "not_found");
});

// Codex review of PR 808: a phone is printed into the legacy CRM's pages, so markup in it would run there.
test("a phone with anything but digits and phone marks is refused, not saved", () => {
  const bad = planCrmProject(workspace(), args({ phone: "1234567890<img src=x onerror=alert(1)>" }), { scope: null, source: "claude" }, now);
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.code, "invalid_payload");
  for (const phone of ["+1 (818) 555-0199", "818.555.0199", "818-555-0199 ext. 12"]) {
    assert.equal(planCrmProject(workspace(), args({ phone }), { scope: null, source: "claude" }, now).ok, true, phone);
  }
});

test("an owner requirement applies to normal intake, not an imported email-less TintWiz project", () => {
  const configured = { ...workspace(), settings: { contactFieldRules: { email: true } } };
  const refused = planCrmProject(configured, args({ email: "" }), { scope: null, source: "claude" }, now);
  assert.equal(refused.ok, false);
  const moved = planCrmProject(configured, args({ email: "", from_tintwiz: true }), { scope: null, source: "claude" }, now);
  assert.equal(moved.ok && moved.added, true);
  if (!moved.ok || !moved.added) return;
  assert.equal((moved.draft.order as Row).importedFrom, "tintwiz");
  const tool = MCP_TOOLS.find((item) => item.name === "create_crm_project");
  assert.deepEqual((tool?.inputSchema as Row).required, ["phone", "address"]);
});

test("existing clients found by phone are exempt from new card requirements", () => {
  const data = { ...workspace(), clients: [{ id: "c1", name: "Anna", firstName: "Anna", phone: "8185550101", email: "" }], settings: { contactFieldRules: { email: true, lastName: true } } };
  const plan = planCrmProject(data, args({ first_name: "Anna", last_name: "", phone: "8185550101", email: "" }), { scope: null, source: "claude" }, now);
  assert.equal(plan.ok && plan.added, true);
  if (plan.ok && plan.added) assert.equal(plan.draft.order.clientId, "c1");
});
