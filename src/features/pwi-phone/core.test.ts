import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { buildContacts, coldDoNotCall, directoryPage, distinctPeople, matchNumbers, pwiCallRows, readRequest, searchContacts, toE164, type PhoneLead } from "./core";

// Invented people and 555-01xx numbers only.
const now = new Date("2026-12-24T20:00:00Z");
const lead = (lead_id: string, name: string, phone: string | null, day = 1): PhoneLead => ({ lead_id, name, company_name: null, phone, email: null, updated_at: new Date(Date.UTC(2026, 11, day)) });
const payload = {
  clients: [
    { id: "c1", name: "Анна Тест", companyName: "Test Glass", phone: "(805) 555-0101", phone2: "805.555.0102 x7", email: "anna@example.test" },
    { id: "c2", name: "", phone: "нет", email: "нет" },
  ],
  orders: [
    { id: "o1", clientId: "c1", number: "R-1", status: "installation_scheduled", installationAt: "2026-12-28T09:00:00", createdAt: "2026-12-01T10:00:00Z" },
    { id: "o2", clientId: "c1", number: "R-2", status: "measurement_scheduled", measurementAt: "2026-12-29T12:00:00.000Z", createdAt: "2026-12-02T10:00:00Z" },
  ],
  coldProspects: [{ phone: "805-555-0199", status: "do_not_call" }, { phone: "805-555-0198" }],
};

test("a phone number becomes E.164 only when it is a full number", () => {
  assert.equal(toE164("(805) 555-0101"), "+18055550101");
  assert.equal(toE164("1 805 555 0101 ext. 12"), "+18055550101");
  assert.equal(toE164("+44 20 7946 0958"), "+442079460958");
  for (const bad of ["", null, "нет", "555-0101", "8055550101 / 8055550102"]) assert.equal(toE164(bad), null);
});

test("clients and leads become contacts; bad numbers never reach the phone", () => {
  const all = buildContacts(payload, [lead("l1", "Борис Тест", "8055550103")], new Set(["+18055550102"]), now);
  const anna = all[0];
  assert.deepEqual(anna.phones, [{ number: "+18055550101" }, { number: "+18055550102" }]);
  assert.equal(anna.doNotCall, true, "a mark on the second number marks the person");
  assert.equal(anna.stageState, "multiple");
  // Los Angeles 09:00 without a zone is 17:00 UTC; noon UTC means "that day", not an hour to tell a client.
  assert.equal(anna.projects.find((item) => item.id === "o1")?.nextAppointment, "2026-12-28T17:00:00.000Z");
  assert.equal(anna.projects.find((item) => item.id === "o2")?.nextAppointment, null);
  assert.equal(all[1].name, "Без имени");
  assert.equal(all[1].phone, null);
  assert.deepEqual(distinctPeople(all).map((item) => item.id), ["client:c1", "lead:l1"]);
});

test("one person is shown once: the client over the lead, the newest lead over older ones", () => {
  const all = buildContacts(payload, [lead("old", "Вера", "8055550104", 1), lead("new", "Вера Тест", "8055550104", 5), lead("sold", "Анна", "8055550101")], new Set(), now);
  const people = distinctPeople(all);
  assert.deepEqual(people.map((item) => item.id), ["client:c1", "lead:new"]);
  assert.equal(matchNumbers(people, ["+18055550104", "+18055550177"]).matches.map((item) => item.state).join(), "single,none");
  assert.equal(all.length, 5, "old ids still open");
});

test("search finds by name and by part of a number; pages cover everyone once", () => {
  const many = distinctPeople(buildContacts({}, Array.from({ length: 230 }, (_, i) => lead(`l${i}`, `Имя ${i % 7}`, `80555${String(10000 + i)}`)), new Set(), now));
  assert.equal(searchContacts(many, "10007").length, 1);
  assert.ok(searchContacts(many, "имя 3").every((item) => item.name === "Имя 3"));
  const seen: string[] = [];
  for (let cursor: string | null = null; ;) {
    const page: NonNullable<ReturnType<typeof directoryPage>> = directoryPage(many, cursor)!;
    seen.push(...page.contacts.map((item) => item.id));
    cursor = page.nextCursor;
    if (!cursor) break;
  }
  assert.deepEqual([seen.length, new Set(seen).size], [230, 230]);
  assert.equal(directoryPage(many, "bm9wZQ"), null);
});

test("cold-call companies marked «Не звонить» are read from the working CRM", () => {
  assert.deepEqual([...coldDoNotCall(payload)], ["+18055550199"]);
});

test("a request must be the one PWI Phone sends for that operation", () => {
  const body = (kind: string, input: unknown) => ({ version: 1, actor: { kind, organizationId: "org_test", staffId: "s" }, input });
  const call = { providerCallId: "CAtest", contactId: null, direction: "INBOUND", fromPhone: "+18055550101", toPhone: null, startedAt: "2026-12-24T20:00:00Z", endedAt: null, durationSeconds: 5, status: "COMPLETED" };
  assert.ok(readRequest("policy/check", body("policy", { number: "+18055550101" })));
  assert.ok(readRequest("calls/upsert", body("service", call)));
  assert.equal(readRequest("calls/upsert", body("service", { ...call, startedAt: "yesterday" })), null);
  assert.equal(readRequest("policy/check", body("staff", { number: "+18055550101" })), null);
  assert.equal(readRequest("policy/check", body("policy", { number: "8055550101" })), null);
  assert.equal(readRequest("constructor", body("staff", {})), null);
  assert.equal(readRequest("policy/check", null), null);
});

test("PWI Phone calls read like the other calls of the card", () => {
  const call = { call_id: "1", direction: "INBOUND", status: "NO_ANSWER", duration_seconds: null, started_at: null, created_at: now };
  assert.equal(pwiCallRows([call])[0].result, "Пропущенный");
  assert.equal(pwiCallRows([{ ...call, direction: "OUTBOUND", status: "COMPLETED", duration_seconds: 192 }])[0].result, "Разговор 3:12");
});

test("the owner creates and switches off the PWI Phone key in Integrations", () => {
  const stages = readFileSync("private/legacy/production-stages.js", "utf8");
  assert.match(stages, /function pwiPhoneKeyPanelHtml\(\)/);
  assert.match(stages, /integration-keys\?integration=pwi_phone', \{ method: 'DELETE'/);
  assert.match(readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8"), /pwiPhoneKeyPanelHtml\(\)/);
});
