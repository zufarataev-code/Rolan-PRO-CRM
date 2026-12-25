/** Disposable local/CI data only: invented people and 555-01xx numbers. PWI Phone itself is never contacted. */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Prisma, PrismaClient } from "@prisma/client";
import { assertSafeE2eTarget, assertServerUsesTestDatabase } from "./guard";

const base = process.env.E2E_BASE_URL || "http://127.0.0.1:3000";
assertSafeE2eTarget(base);
const db = new PrismaClient();
const tag = `pwi-e2e-${Date.now()}`;
const CLIENT = "+18055550111";
const SECOND = "+18055550112";
const COLD = "+18055550113";
const LEAD = "+18055550114";
let cookie = "";
let leadId = "";
let original: Prisma.JsonValue = null;
const keys: Record<string, string> = {};

const staff = (path: string, init: RequestInit = {}) => fetch(base + path, { ...init, headers: { cookie, "content-type": "application/json" } });
const phone = (path: string, kind = "", input: unknown = {}, key = keys.pwi_phone, organizationId = "org_test") =>
  fetch(`${base}/phone-crm/v1/${path}`, {
    redirect: "manual",
    headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) },
    ...(kind ? { method: "POST", body: JSON.stringify({ version: 1, actor: { kind, organizationId, ...(kind === "staff" ? { staffId: "s1" } : {}) }, input }) } : {}),
  });
const doNotCall = async (number: string) => (await (await phone("policy/check", "policy", { number })).json()).doNotCall;

before(async () => {
  await assertServerUsesTestDatabase(base, db);
  await db.user.updateMany({ where: { email: "owner@rolanpro.local" }, data: { must_change_password: false } });
  const login = await fetch(base + "/api/v1/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "owner@rolanpro.local", password: process.env.E2E_SEED_PASSWORD || "ChangeMe123!" }) });
  assert.equal(login.status, 200);
  cookie = login.headers.get("set-cookie")!.split(";")[0];
  // The first read of the CRM links the owner to a staff card, as it does when a person opens it on an empty database.
  assert.equal((await staff("/api/v1/legacy-crm/state")).status, 200);
  const workspace = await db.legacyWorkspace.findUniqueOrThrow({ where: { workspace_id: "primary" } });
  original = workspace.payload;
  const payload = structuredClone(workspace.payload) as Record<string, unknown[]>;
  payload.clients = [...(payload.clients ?? []), { id: tag, name: "Анна Тест", phone: "(805) 555-0111", phone2: "", email: "нет", createdAt: new Date().toISOString() }];
  payload.coldProspects = [...(payload.coldProspects ?? []), { id: tag, companyName: "Test Cold", phone: "805-555-0113", doNotCall: true }];
  await db.legacyWorkspace.update({ where: { workspace_id: "primary" }, data: { payload: payload as Prisma.InputJsonValue } });
  const status = await db.pipelineStatus.findUniqueOrThrow({ where: { status_code: "NEW_LEAD" } });
  leadId = (await db.lead.create({ data: { name: "Борис Тест", source: "website", phone: "805 555 0114", pipeline_status_id: status.pipeline_status_id } })).lead_id;
  for (const integration of ["pwi_phone", "assistant"]) {
    const created = await staff("/api/v1/settings/integration-keys", { method: "POST", body: JSON.stringify({ integration }) });
    keys[integration] = (await created.json()).data.key;
  }
});

after(async () => {
  if (original !== null) await db.legacyWorkspace.update({ where: { workspace_id: "primary" }, data: { payload: original as Prisma.InputJsonValue } });
  if (leadId) await db.lead.delete({ where: { lead_id: leadId } });
  await db.doNotCallNumber.deleteMany({ where: { phone: { in: [CLIENT, SECOND, LEAD] } } });
  await db.pwiPhoneCall.deleteMany({ where: { provider_call_id: { startsWith: tag } } });
  for (const integration of Object.keys(keys)) await staff(`/api/v1/settings/integration-keys?integration=${integration}`, { method: "DELETE" });
  await db.$disconnect();
});

test("the PWI Phone key opens the phone routes and nothing else", async () => {
  const hello = await phone("capabilities");
  assert.equal(hello.status, 200);
  assert.equal(hello.headers.get("cache-control"), "no-store");
  assert.equal((await hello.json()).protocolVersion, "v1");
  assert.equal((await phone("capabilities?x=1")).status, 400);
  for (const key of ["", "rpk_wrong", keys.assistant]) assert.equal((await phone("capabilities", "", {}, key)).status, 401);
  for (const path of ["/api/v1/leads", "/api/v1/legacy-crm/state", "/api/v1/settings/integration-keys?integration=pwi_phone", "/api/v1/do-not-call?entity=lead"]) {
    assert.equal((await fetch(base + path, { headers: { authorization: `Bearer ${keys.pwi_phone}` } })).status, 401, path);
  }
  assert.equal((await phone("contacts/search", "staff", { query: "" })).status, 200);
  assert.equal((await phone("contacts/search", "staff", { query: "" }, keys.pwi_phone, "org_other")).status, 403, "the first PWI Phone company keeps the key");
});

test("contacts are found by name and number and open by id", async () => {
  const found = await (await phone("contacts/search", "staff", { query: "555 0111" })).json();
  assert.deepEqual(found.contacts.map((item: { id: string }) => item.id), [`client:${tag}`]);
  const batch = await (await phone("contacts/batch", "staff", { numbers: [CLIENT, LEAD, "+18055550177"] })).json();
  assert.deepEqual(batch.matches.map((item: { state: string }) => item.state), ["single", "single", "none"]);
  assert.equal((await (await phone("contacts/detail", "staff", { contactID: `lead:${leadId}` })).json()).contact.phone, LEAD);
  assert.equal((await phone("contacts/link", "staff", { contactID: "client:nobody" })).status, 404);
  assert.equal((await phone("contacts/directory", "staff", { cursor: "bm9wZQ" })).status, 400);
});

test("«Не звонить» set on a card stops the call, and taking it off allows it", async () => {
  assert.equal(await doNotCall(COLD), true);
  for (const [entity, id, number] of [["client", tag, CLIENT], ["lead", leadId, LEAD]]) {
    assert.equal(await doNotCall(number), false);
    assert.equal((await staff("/api/v1/do-not-call", { method: "POST", body: JSON.stringify({ entity, id, on: true, reason: "test" }) })).status, 200);
    assert.equal(await doNotCall(number), true);
    assert.equal((await (await staff(`/api/v1/do-not-call?entity=${entity}`)).json()).data.marks[id], "list");
  }
  // A second number added to the marked client later is the same person.
  const workspace = await db.legacyWorkspace.findUniqueOrThrow({ where: { workspace_id: "primary" } });
  const payload = structuredClone(workspace.payload) as { clients: { id: string; phone2?: string }[] };
  payload.clients.find((item) => item.id === tag)!.phone2 = "805-555-0112";
  await db.legacyWorkspace.update({ where: { workspace_id: "primary" }, data: { payload: payload as Prisma.InputJsonValue } });
  assert.equal(await doNotCall(SECOND), true);
  assert.equal((await staff("/api/v1/do-not-call", { method: "POST", body: JSON.stringify({ entity: "client", id: tag, on: false }) })).status, 200);
  assert.equal(await doNotCall(CLIENT), false);
  assert.equal(await db.activityLog.count({ where: { entity_type: "lead", entity_id: leadId, action_key: "do_not_call.on" } }), 1);
});

test("without the workspace record the check fails instead of allowing a call", async () => {
  await db.$executeRaw`UPDATE legacy_workspaces SET workspace_id = 'e2e-hidden' WHERE workspace_id = 'primary'`;
  try {
    assert.equal((await phone("policy/check", "policy", { number: CLIENT })).status, 503);
  } finally {
    await db.$executeRaw`UPDATE legacy_workspaces SET workspace_id = 'primary' WHERE workspace_id = 'e2e-hidden'`;
  }
});

test("a finished call is saved once and shown on both cards", async () => {
  const call = (id: string, from: string, seconds: number) => ({
    providerCallId: `${tag}-${id}`, contactId: null, dealId: null, direction: "INBOUND", fromPhone: from, toPhone: "+18055550100", startedAt: "2026-12-24T20:00:00Z", endedAt: "2026-12-24T20:01:00Z",
    durationSeconds: seconds, status: "COMPLETED", disposition: null, summary: null, sentiment: null, sourceKey: `${tag}-${id}`,
  });
  const first = await (await phone("calls/upsert", "service", call("a", CLIENT, 60))).json();
  const again = await (await phone("calls/upsert", "service", call("a", CLIENT, 61))).json();
  assert.equal(first.id, again.id);
  await phone("calls/upsert", "service", call("b", LEAD, 75));
  const client = (await (await staff(`/api/v1/crm-ui/client-calls?id=${tag}`)).json()).data.items;
  assert.deepEqual(client.map((row: { source: string; result: string }) => [row.source, row.result]), [["pwi_phone", "Разговор 1:01"]]);
  const lead = (await (await staff(`/api/v1/leads/${leadId}/calls`)).json()).data.items;
  assert.deepEqual(lead.map((row: { result: string }) => row.result), ["Разговор 1:15"]);
});
