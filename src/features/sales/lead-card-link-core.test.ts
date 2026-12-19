import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  applyLeadCardToWorkspace, isPlaceholderName, leadCardLinkSms, mergeLeadCard, readLeadCardInput, signLeadCardToken, verifyLeadCardToken,
} from "@/features/sales/lead-card-link-core";
import { isPublicPath } from "../../../middleware";

const SECRET = "test-secret-that-is-long-enough-1234567890";
const LEAD = "6f1c2b8e-3d4a-4f5b-9c6d-7e8f9a0b1c2d";
const NOW = new Date("2026-12-19T18:00:00Z");
const input = { firstName: "Jessica", lastName: "Hersch", email: "jessica@example.com", siteAddress: "22540 Jameson Drive, Calabasas, CA 91302" };

test("the link opens one lead for 14 days and nothing else", () => {
  const token = signLeadCardToken(LEAD, SECRET, NOW);
  assert.equal(verifyLeadCardToken(token, SECRET, NOW), LEAD);
  assert.equal(verifyLeadCardToken(token, SECRET, new Date(NOW.getTime() + 13 * 86_400_000)), LEAD);
  assert.equal(verifyLeadCardToken(token, SECRET, new Date(NOW.getTime() + 15 * 86_400_000)), null);
  assert.equal(verifyLeadCardToken(token, "another-secret-of-the-same-sort-1234567", NOW), null);
  const [payload, sig] = token.split(".");
  const other = Buffer.from(`${"0".repeat(8)}-0000-0000-0000-${"0".repeat(12)}|${NOW.getTime() + 86_400_000}`).toString("base64url");
  assert.equal(verifyLeadCardToken(`${other}.${sig}`, SECRET, NOW), null, "another lead id with the old signature is refused");
  assert.equal(verifyLeadCardToken(`${payload}.${sig}x`, SECRET, NOW), null);
  assert.equal(verifyLeadCardToken("", SECRET, NOW), null);
  assert.throws(() => signLeadCardToken("not-a-uuid", SECRET, NOW));
});

test("the SMS names the client when we know them, carries the link and the STOP line", () => {
  const body = leadCardLinkSms({ firstName: "Jessica", url: "https://crm.example.com/lead-card/abc" });
  assert.match(body, /^Hi Jessica, this is Rolan PRO/);
  assert.match(body, /https:\/\/crm\.example\.com\/lead-card\/abc/);
  assert.match(body, /Reply STOP to opt out\.$/);
  assert.match(leadCardLinkSms({ firstName: "", url: "https://x/y" }), /^Hi, this is Rolan PRO/);
  assert.ok(body.length < 320, "fits in two SMS segments");
});

test("the form needs the first name, a real email and the address; the last name may stay empty", () => {
  assert.deepEqual(readLeadCardInput({ ...input, email: " Jessica@Example.com " }).input, input);
  assert.deepEqual(readLeadCardInput({ ...input, lastName: "" }).input, { ...input, lastName: "" });
  assert.match(readLeadCardInput({ ...input, firstName: " " }).error ?? "", /first name/);
  assert.match(readLeadCardInput({ ...input, email: "jessica@" }).error ?? "", /email/);
  assert.match(readLeadCardInput({ ...input, siteAddress: "" }).error ?? "", /address/);
  assert.ok(readLeadCardInput(null).error);
});

test("the client's answers fill empty fields; what the manager typed stays, and a different answer goes to notes", () => {
  const empty = { first_name: null, last_name: null, email: null, site_address: null, notes: null };
  assert.deepEqual(mergeLeadCard(empty, input, NOW).data, {
    name: "Jessica Hersch", first_name: "Jessica", last_name: "Hersch", email: "jessica@example.com", site_address: input.siteAddress,
  });
  const typed = { ...empty, first_name: "Jessica", site_address: "22540 Jameson Dr, Calabasas, CA", notes: "Звонила с CallRail" };
  const merged = mergeLeadCard(typed, input, NOW);
  assert.equal(merged.data.first_name, undefined);
  assert.equal(merged.data.site_address, undefined);
  assert.equal(merged.data.email, "jessica@example.com");
  assert.equal(merged.data.notes, `Звонила с CallRail\nКлиент в анкете 2026-12-19 указал иначе — адрес объекта: ${input.siteAddress}.`);
  assert.deepEqual(mergeLeadCard({ ...empty, ...{ first_name: "jessica", last_name: "Hersch", email: "JESSICA@example.com", site_address: input.siteAddress } }, input, NOW).data, {});
});

test("a placeholder name is replaced: the lead heading follows the card, a company keeps its name", () => {
  assert.equal(isPlaceholderName("CallRail caller"), true);
  assert.equal(isPlaceholderName("CallRail caller (number withheld)"), true);
  assert.equal(isPlaceholderName("(970) 618-7009", "+19706187009"), true);
  assert.equal(isPlaceholderName("19706187009", "+19706187009"), true);
  assert.equal(isPlaceholderName("Jessica H"), false);
  const callrail = { name: "CallRail caller", phone: "+19706187009", customer_type: "B2C", first_name: null, last_name: null, email: null, site_address: null, notes: null };
  assert.equal(mergeLeadCard(callrail, input, NOW).data.name, "Jessica Hersch");
  const phoneNamed = { ...callrail, name: "+19706187009", first_name: "+19706187009" };
  const fixed = mergeLeadCard(phoneNamed, input, NOW).data;
  assert.equal(fixed.first_name, "Jessica", "a phone number in the first name counts as empty");
  assert.equal(fixed.name, "Jessica Hersch");
  assert.equal(fixed.notes, undefined);
  const company = { ...callrail, name: "Acme LLC", customer_type: "B2B" };
  assert.equal(mergeLeadCard(company, input, NOW).data.name, undefined, "a company lead keeps the company as its heading");
  assert.equal(mergeLeadCard({ ...company, name: "CallRail caller" }, input, NOW).data.name, "Jessica Hersch");
});

test("a project client named by the call default takes the client's name; a typed name stays", () => {
  const order = { id: "o1", clientId: "c1", canonicalLeadId: LEAD, address: "Somewhere" };
  const fromCall = applyLeadCardToWorkspace({ clients: [{ id: "c1", name: "CallRail caller", firstName: "CallRail", lastName: "caller", phone: "+19706187009", accountType: "b2c" }], orders: [order] }, LEAD, input, NOW) as { clients: Array<Record<string, unknown>> };
  assert.deepEqual([fromCall.clients[0].name, fromCall.clients[0].firstName, fromCall.clients[0].lastName], ["Jessica Hersch", "Jessica", "Hersch"]);
  const byPhone = applyLeadCardToWorkspace({ clients: [{ id: "c1", name: "+19706187009", firstName: "+19706187009", lastName: "", phone: "+19706187009" }], orders: [order] }, LEAD, { ...input, lastName: "" }, NOW) as { clients: Array<Record<string, unknown>> };
  assert.deepEqual([byPhone.clients[0].name, byPhone.clients[0].firstName, byPhone.clients[0].lastName], ["Jessica", "Jessica", ""]);
  const typed = applyLeadCardToWorkspace({ clients: [{ id: "c1", name: "Jess Hersch", firstName: "Jess", lastName: "Hersch", phone: "+19706187009", email: "j@x.com", address: "A" }], orders: [order] }, LEAD, input, NOW);
  assert.equal(typed, null, "a name a manager typed is kept and nothing else is empty");
});

test("the lead is saved only over the values just read, so a manager's edit in between is not overwritten", () => {
  const source = readFileSync("src/features/sales/lead-card-link.ts", "utf8");
  assert.match(source, /prisma\.lead\.updateMany\(\{\s*where: \{\s*lead_id: leadId,\s*name: lead\.name,/);
  assert.doesNotMatch(source, /prisma\.lead\.update\(\{/);
});

test("a project already made from the lead gets the answers in its client card and its address", () => {
  const payload = {
    clients: [
      { id: "c1", name: "+19706187009", phone: "+19706187009", email: "", accountType: "b2c" },
      { id: "c2", name: "Other", email: "" },
    ],
    orders: [
      { id: "o1", clientId: "c1", canonicalLeadId: LEAD, address: "", timeline: [] },
      { id: "o2", clientId: "c2", canonicalLeadId: "another", address: "" },
    ],
  };
  const next = applyLeadCardToWorkspace(payload, LEAD, input, NOW) as { clients: Array<Record<string, unknown>>; orders: Array<Record<string, unknown>> };
  assert.ok(next);
  assert.deepEqual(
    { name: next.clients[0].name, firstName: next.clients[0].firstName, lastName: next.clients[0].lastName, email: next.clients[0].email, address: next.clients[0].address },
    { name: "Jessica Hersch", firstName: "Jessica", lastName: "Hersch", email: "jessica@example.com", address: input.siteAddress },
  );
  assert.equal(next.clients[1], payload.clients[1], "another client is not touched");
  assert.equal(next.orders[0].address, input.siteAddress);
  assert.equal((next.orders[0].timeline as unknown[]).length, 1);
  assert.equal(next.orders[1], payload.orders[1]);

  const filled = { clients: [{ id: "c1", name: "Jess H", firstName: "Jess", email: "jess@work.com", address: "Office" }], orders: [{ id: "o1", clientId: "c1", canonicalLeadId: LEAD, address: "Office" }] };
  const kept = applyLeadCardToWorkspace(filled, LEAD, input, NOW) as { clients: Array<Record<string, unknown>> };
  assert.equal(kept.clients[0].email, "jess@work.com");
  assert.equal(kept.clients[0].name, "Jess H");
  assert.equal(kept.clients[0].lastName, "Hersch");
  assert.equal(applyLeadCardToWorkspace({ clients: [], orders: [] }, LEAD, input, NOW), null, "no project yet: nothing to change");
});

test("the client's form and its API open without a CRM sign-in; the sending route stays behind it", () => {
  assert.equal(isPublicPath("/api/v1/public/lead-card/abc.def"), true);
  assert.equal(isPublicPath(`/api/v1/leads/${LEAD}/card-link`), false);
  const route = readFileSync("app/api/v1/leads/[leadId]/card-link/route.ts", "utf8");
  assert.match(route, /requireRequestSession\(request, MANAGER_ROLES\)/);
  const server = readFileSync("src/features/sales/lead-card-link.ts", "utf8");
  assert.match(server, /holdForClientHours\(draft/, "client hours: outside 8:00–18:00 the SMS waits in the queue");
  assert.match(server, /websiteServiceSmsBlocked\(phone\)/, "a number that sent STOP gets nothing");
  assert.match(server, /buildLeadAccessWhere\(leadId, scope\)/, "a manager sends only for a lead they can see");
  const page = readFileSync("app/crm/leads/page.tsx", "utf8");
  assert.match(page, /function SendCardLink/);
  assert.match(page, /Отправить клиенту SMS со ссылкой на анкету на \{row\.phone\}\?/, "asks once before it reaches the client");
});
