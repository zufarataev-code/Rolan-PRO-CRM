import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { SMS_STOPPED, senderLabel, smsConsentRecorded, smsRefusalRu, stoppedInTexts } from "./lead-sms-core";
import { touchEvents } from "./lead-touch-chain-core";

const line = (body: string, minute: number, change: Partial<{ channel: string; direction: string }> = {}) => ({
  channel: "sms", direction: "in", body, at: new Date(Date.UTC(2026, 11, 28, 18, minute)).toISOString(), ...change,
});

test("STOP said to any of our numbers closes SMS until START", () => {
  assert.equal(stoppedInTexts([]), false);
  assert.equal(stoppedInTexts([line(" stop ", 1), line("ok", 2)]), true);
  assert.equal(stoppedInTexts([line("START", 3), line("STOP", 1)]), false);
  assert.equal(stoppedInTexts([line("STOP", 5), line("START", 3)]), true);
  assert.equal(stoppedInTexts([line("STOP", 1, { direction: "out" }), line("STOP", 1, { channel: "whatsapp" })]), false);
  assert.equal(stoppedInTexts([line("Please stop by on Saturday", 1)]), false);
});

test("consent: the tick in the form for this phone, or the client's own SMS", () => {
  const lead = { phone: "(310) 555-0141", consentPhone: null, notes: null, texts: [] };
  assert.equal(smsConsentRecorded(lead), false);
  assert.equal(smsConsentRecorded({ ...lead, consentPhone: "+13105550141" }), true);
  assert.equal(smsConsentRecorded({ ...lead, consentPhone: "+13105550199" }), false, "the consent was given for another phone");
  assert.equal(smsConsentRecorded({ ...lead, notes: "Source: site\nSMS consent: yes" }), true);
  assert.equal(smsConsentRecorded({ ...lead, notes: "SMS consent: no" }), false);
  assert.equal(smsConsentRecorded({ ...lead, texts: [line("Hi, how much?", 1)] }), true);
  assert.equal(smsConsentRecorded({ ...lead, texts: [line("STOP", 1), line("Hi", 2, { direction: "out" })] }), false);
});

test("the manager reads the refusal in Russian, and the number the client will see", () => {
  assert.equal(smsRefusalRu("Attempt to send to unsubscribed recipient"), SMS_STOPPED);
  assert.match(smsRefusalRu("The 'To' number +1310 is not a valid phone number."), /записан неверно/);
  assert.match(smsRefusalRu("fetch failed"), /текст остался в поле/);
  assert.equal(senderLabel("+18335550100"), "+1 833 555-0100");
  assert.equal(senderLabel(""), null);
});

test("the SMS stands in the lead's history; it is not a consent for automatic SMS", () => {
  const at = new Date("2026-12-28T18:00:00.000Z");
  const events = touchEvents([
    { action: "lead.manager_sms", at, message: "", metadata: { status: "sent", text: "Hi Emma!" } },
    { action: "lead.manager_sms", at, message: "", metadata: { status: "scheduled", text: "Hi again" } },
    { action: "lead.manager_sms_failed", at, message: "", metadata: { text: "Hi" } },
  ]);
  assert.deepEqual(events.map((event) => [event.channel, event.direction, event.label, event.result]), [
    ["sms", "out", "SMS менеджера: «Hi Emma!»", undefined],
    ["sms", "out", "SMS менеджера: «Hi again»", "уйдёт в часы для клиентов"],
    ["sms", "out", "SMS менеджера: «Hi»", "не ушло"],
  ]);
  const chain = readFileSync("src/features/sales/lead-touch-chain.ts", "utf8");
  assert.match(chain, /const texted = logs\.some\(\(log\) => \["lead\.welcome_sms", "lead\.missed_call_sms", "lead\.sms_reply"\]/);
});

test("the server checks access, a repeated tap, STOP and client hours before it sends", () => {
  const server = readFileSync("src/features/sales/lead-sms.ts", "utf8");
  const send = server.slice(server.indexOf("export async function sendLeadSms"));
  const order = ["sentWithClientRef(", "smsStopped(phone)", "holdForClientHours(", "await sendSms("].map((step) => send.indexOf(step));
  assert.ok(order.every((at, index) => at > 0 && (!index || at > order[index - 1])), order.join(","));
  assert.doesNotMatch(server, /\+1833|\+1424/, "the number comes from the server settings");
  const stopped = server.slice(server.indexOf("async function smsStopped"), server.indexOf("export async function readLeadTexts"));
  assert.match(stopped, /websiteServiceSmsBlocked\(phone\)/);
  assert.doesNotMatch(stopped, /take:|listSmsMessages/, "an old STOP is not lost behind a long dialogue");
  // Queued in the evening, sent in the morning, repeated after a lost connection: still one SMS.
  assert.match(send, /client_ref: clientRef/);
  assert.match(readFileSync("src/features/client-hours/queue.ts", "utf8"), /client_ref: clientRef/);
  const route = readFileSync("app/api/v1/leads/[leadId]/messages/route.ts", "utf8");
  assert.match(route, /requireRequestSession\(request, MANAGER_ROLES\)/);
  assert.match(route, /buildLeadAccessWhere\(leadId, scope\)/);
  assert.equal(route.match(/await openLead\(request, context\)/g)?.length, 2, "reading and writing pass the same check");
});
