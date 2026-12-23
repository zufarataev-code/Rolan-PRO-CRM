import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  LEAD_TOUCH_STEPS,
  MESSENGER_STOP_MARK,
  chainEmailFooter,
  inChainWindow,
  isQuietHoliday,
  laAt,
  laDay,
  leadChainState,
  normalizeLeadTouchChainSettings,
  reachedStep,
  renderChainText,
  signUnsubscribeToken,
  stageStopReason,
  touch9Declined,
  touchEvents,
  verifyUnsubscribeToken,
  type ChainLead,
  type ChainLog,
} from "./lead-touch-chain-core";

const ON = normalizeLeadTouchChainSettings({ enabled: true, startFrom: "2026-12-01" });
// Monday, Dec 7 2026, 10:00 in Los Angeles.
const CREATED = laAt("2026-12-07", 10);
const lead = (over: Partial<ChainLead> = {}): ChainLead => ({
  createdAt: CREATED, stageCode: "NEW_LEAD", contactTag: null, notes: null, hasPhone: true, hasEmail: true, smsConsent: true, smsBlocked: false, ...over,
});
const day = (n: number, hour: number) => laAt(new Date(Date.UTC(2026, 11, 7 + n)).toISOString().slice(0, 10), hour);
const firstTouch: ChainLog[] = [
  { action: "lead.welcome_sms", at: new Date(CREATED.getTime() + 60_000) },
  { action: "lead.auto_reply_email", at: new Date(CREATED.getTime() + 60_000) },
  { action: "lead.auto_task", at: new Date(CREATED.getTime() + 60_000) },
];

test("the chain is off by default and its settings are cleaned", () => {
  const settings = normalizeLeadTouchChainSettings(undefined);
  assert.equal(settings.enabled, false);
  assert.equal(settings.mode, "tasks");
  assert.equal(settings.companyPhone, "(424) 325-0512");
  const odd = normalizeLeadTouchChainSettings({ enabled: "yes", mode: "fast", bookingUrl: "http://x.test", worksUrl: "https://rolan-pro.com/works", startFrom: "soon" });
  assert.equal(odd.enabled, false);
  assert.equal(odd.mode, "tasks");
  assert.equal(odd.bookingUrl, "");
  assert.equal(odd.worksUrl, "https://rolan-pro.com/works");
  assert.equal(odd.startFrom, "");
  const state = leadChainState({ settings: normalizeLeadTouchChainSettings({}), lead: lead(), logs: firstTouch, now: day(2, 11) });
  assert.equal(state.status, "off");
  assert.equal(state.reached, 3);
});

test("15 touches, texts without a price, every SMS with STOP", () => {
  assert.deepEqual(LEAD_TOUCH_STEPS.map((step) => step.n), Array.from({ length: 15 }, (_, i) => i + 1));
  assert.deepEqual(LEAD_TOUCH_STEPS.filter((step) => step.byChain).map((step) => step.n), [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  for (const step of LEAD_TOUCH_STEPS) {
    const text = renderChainText(step, { name: "Anna", area: "Calabasas", phone: "(424) 325-0512", bookingUrl: "", worksUrl: "", caller: "Danil" });
    assert.doesNotMatch(text.body, /\$\s?\d/, `touch ${step.n} names a price`);
    assert.doesNotMatch(text.body, /\{|\}/, `touch ${step.n} has a placeholder left`);
    if (step.channel === "sms") assert.match(text.body, /Reply STOP to opt out\.$/);
    if (step.channel === "email") assert.ok(text.subject, `touch ${step.n} has no subject`);
  }
  const five = renderChainText(LEAD_TOUCH_STEPS[4], { name: "Anna", area: "Calabasas", phone: "", bookingUrl: "", worksUrl: "", caller: "" });
  assert.match(five.body, /free measurement slots in Calabasas/);
  const six = renderChainText(LEAD_TOUCH_STEPS[5], { name: "Anna", area: "", phone: "", bookingUrl: "https://rolan-pro.com/book", worksUrl: "", caller: "" });
  assert.match(six.body, /Pick a time that suits you: https:\/\/rolan-pro.com\/book/);
  assert.match(six.body, /The RolanPRO team$/);
  assert.doesNotMatch(six.body, /homes we finished recently/);
  assert.equal(chainEmailFooter("1 Main St, Los Angeles, CA 90001", "https://crm.test/u"), "RolanPRO · 1 Main St, Los Angeles, CA 90001 · Unsubscribe: https://crm.test/u");
});

test("Los Angeles clock: day, quiet hours, Sunday and holidays", () => {
  assert.equal(laDay(laAt("2026-12-07", 23)), "2026-12-07");
  assert.equal(laAt("2026-07-04", 9).toISOString(), "2026-07-04T16:00:00.000Z");
  assert.equal(laAt("2026-12-07", 9).toISOString(), "2026-12-07T17:00:00.000Z");
  assert.equal(inChainWindow(laAt("2026-12-08", 9), "sms"), true);
  assert.equal(inChainWindow(laAt("2026-12-08", 8), "sms"), false);
  assert.equal(inChainWindow(laAt("2026-12-08", 8), "call"), true);
  assert.equal(inChainWindow(laAt("2026-12-08", 19), "email"), false);
  assert.equal(inChainWindow(laAt("2026-12-13", 11), "sms"), false, "Sunday");
  assert.equal(isQuietHoliday("2026-11-26"), true, "Thanksgiving 2026");
  assert.equal(isQuietHoliday("2026-12-25"), true);
  assert.equal(isQuietHoliday("2026-12-08"), false);
});

test("touch 5 is due on day 2 at 10:00; before that the chain waits", () => {
  const before = leadChainState({ settings: ON, lead: lead(), logs: firstTouch, now: day(1, 15) });
  assert.equal(before.status, "waiting");
  assert.equal(before.next?.step.n, 5);
  assert.equal(before.next?.dueAt.toISOString(), day(2, 10).toISOString());
  const due = leadChainState({ settings: ON, lead: lead(), logs: firstTouch, now: day(2, 10) });
  assert.equal(due.status, "due");
  assert.equal(due.next?.step.n, 5);
  assert.deepEqual(due.skipped, []);
});

test("a chain turned on late sends only the latest due touch and passes the rest", () => {
  const state = leadChainState({ settings: ON, lead: lead(), logs: firstTouch, now: day(11, 12) });
  assert.equal(state.status, "due");
  assert.equal(state.next?.step.n, 10);
  assert.deepEqual(state.skipped, [5, 6, 7, 8, 9]);
});

test("no SMS consent: SMS touches are passed, emails and calls stay", () => {
  const state = leadChainState({ settings: ON, lead: lead({ smsConsent: false }), logs: firstTouch, now: day(2, 10) });
  assert.equal(state.status, "waiting");
  assert.equal(state.next?.step.n, 6);
  assert.deepEqual(state.skipped, [5]);
  const noEmail = leadChainState({ settings: ON, lead: lead({ hasEmail: false, smsConsent: false }), logs: firstTouch, now: day(4, 10) });
  assert.equal(noEmail.next?.step.n, 8);
});

test("stops: STOP in any channel, booked, declined, all 15 done", () => {
  const now = day(3, 11);
  assert.equal(leadChainState({ settings: ON, lead: lead({ smsBlocked: true }), logs: firstTouch, now }).stopReason, "stop");
  assert.equal(leadChainState({ settings: ON, lead: lead({ notes: `Message: ${MESSENGER_STOP_MARK}. Do not text.` }), logs: firstTouch, now }).stopReason, "stop");
  assert.equal(leadChainState({ settings: ON, lead: lead(), logs: [...firstTouch, { action: "lead.sms_reply", at: day(1, 12), message: "Customer replied by SMS: Stop" }], now }).stopReason, "stop");
  assert.equal(leadChainState({ settings: ON, lead: lead(), logs: [...firstTouch, { action: "lead.email_unsubscribed", at: day(2, 12) }], now }).stopReason, "stop");
  assert.equal(leadChainState({ settings: ON, lead: lead({ stageCode: "CONSULTATION_SCHEDULED" }), logs: firstTouch, now }).stopReason, "booked");
  assert.equal(leadChainState({ settings: ON, lead: lead({ stageCode: "CLOSED_LOST" }), logs: firstTouch, now }).stopReason, "declined");
  const all: ChainLog[] = [...firstTouch, { action: "lead.chain_touch", at: day(30, 10), metadata: { n: 15, channel: "email", mode: "auto" } }];
  assert.equal(leadChainState({ settings: ON, lead: lead(), logs: all, now: day(31, 10) }).stopReason, "finished");
  assert.equal(stageStopReason("NEW_LEAD"), null);
  assert.equal(stageStopReason("SPAM"), "declined");
});

test("a reply pauses the chain for two days, then it goes on from the same touch", () => {
  const logs: ChainLog[] = [...firstTouch, { action: "lead.sms_reply", at: day(1, 16), message: "Customer replied by SMS: which film is best for the bedroom?" }];
  const paused = leadChainState({ settings: ON, lead: lead(), logs, now: day(2, 10) });
  assert.equal(paused.status, "paused");
  assert.equal(paused.pausedUntil?.toISOString(), day(3, 16).toISOString());
  const resumed = leadChainState({ settings: ON, lead: lead(), logs, now: day(3, 16) });
  assert.equal(resumed.next?.step.n, 5, "goes on from touch 5, not later");
  assert.deepEqual(resumed.skipped, []);
  const reached = leadChainState({ settings: ON, lead: lead(), logs: [...logs, { action: "lead.contact_tag_changed", at: day(4, 9), metadata: { contact_tag: "REACHED" } }], now: day(5, 10) });
  assert.equal(reached.status, "paused");
});

test("one automatic message a day, two touches with calls, and quiet hours", () => {
  const logs: ChainLog[] = [...firstTouch, { action: "lead.callback_confirm_sms", at: day(2, 9) }];
  const capped = leadChainState({ settings: ON, lead: lead(), logs, now: day(2, 10) });
  assert.equal(capped.status, "waiting");
  assert.equal(capped.waitReason, "сегодня клиенту уже писали");
  assert.equal(capped.next?.sendAt.toISOString(), day(3, 9).toISOString());
  const night = leadChainState({ settings: ON, lead: lead(), logs: firstTouch, now: day(2, 20) });
  assert.equal(night.status, "waiting");
  assert.equal(night.next?.sendAt.toISOString(), day(3, 9).toISOString());
});

test("leads from before the chain was turned on stay out", () => {
  const settings = normalizeLeadTouchChainSettings({ enabled: true, startFrom: "2026-12-08" });
  const state = leadChainState({ settings, lead: lead(), logs: firstTouch, now: day(2, 10) });
  assert.equal(state.status, "not_in_chain");
});

test("the counter: one history from all touches", () => {
  const logs: ChainLog[] = [
    ...firstTouch,
    { action: "lead.contact_tag_changed", at: day(1, 9), metadata: { contact_tag: "NOT_REACHED" } },
    { action: "lead.missed_call_sms", at: day(1, 9) },
    { action: "lead.chain_touch", at: day(2, 10), metadata: { n: 5, channel: "sms", mode: "task" } },
    { action: "lead.chain_touch_failed", at: day(3, 10), metadata: { n: 6, channel: "email", mode: "auto" } },
    { action: "lead.chain_skipped", at: day(3, 10), metadata: { steps: [2] } },
  ];
  const events = touchEvents(logs);
  assert.equal(events.find((event) => event.n === 5)?.result, "задача менеджеру");
  assert.equal(events.find((event) => event.n === 6)?.result, "не ушло");
  assert.equal(reachedStep(logs), 5, "a failed touch does not count");
});

test("the unsubscribe link is signed per lead", () => {
  const id = "1b4e28ba-2fa1-41d2-883f-0016d3cca427";
  const token = signUnsubscribeToken(id, "secret-1");
  assert.equal(verifyUnsubscribeToken(token, "secret-1"), id);
  assert.equal(verifyUnsubscribeToken(token, "secret-2"), null);
  assert.equal(verifyUnsubscribeToken(token.replace(/.$/, (c) => (c === "A" ? "B" : "A")), "secret-1"), null);
  assert.equal(verifyUnsubscribeToken(`${"2b4e28ba-2fa1-41d2-883f-0016d3cca427"}.${token.split(".")[1]}`, "secret-1"), null);
});

test("wiring: STOP, decline, booking and Messenger STOP stop the chain; the worker starts with the server", () => {
  const firstTouchSource = readFileSync("src/features/sales/lead-first-touch.ts", "utf8");
  assert.match(firstTouchSource, /isLeadStopReply\(body\)\) \{\s+const \{ stopLeadTouchChain \}/);
  assert.match(firstTouchSource, /leadEmailFooter\(input\.leadId\)/);
  assert.match(readFileSync("app/api/v1/leads/[leadId]/route.ts", "utf8"), /stopLeadTouchChain\(lead\.lead_id, chainStop\)/);
  assert.match(readFileSync("app/api/v1/leads/[leadId]/claim/route.ts", "utf8"), /stopLeadTouchChain\(leadId, "booked"\)/);
  assert.match(readFileSync("src/features/integrations/facebook-messenger.ts", "utf8"), /captured\.created && !messengerStop/);
  assert.match(readFileSync("instrumentation.ts", "utf8"), /startLeadTouchChainScheduler\(\)/);
  const server = readFileSync("src/features/sales/lead-touch-chain.ts", "utf8");
  assert.match(server, /if \(!settings\.enabled \|\| !payload\) return \{ status: "off" as const \}/);
  assert.match(server, /if \(!settings\.enabled \|\| chainDisabledByEnv\(\)\) return \{ status: "off" as const \}/);
  const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(legacy, /\$\{leadTouchChainCardHtml\(\)\}/);
  assert.match(legacy, /function setLeadTouchChain\(key, value\)/);
});

test("«3» to touch 9 is a decline that stops the chain; «3» at another time is an ordinary reply", () => {
  const touch9: ChainLog = { action: "lead.chain_touch", at: day(7, 10), metadata: { n: 9, channel: "sms", mode: "auto" } };
  const three: ChainLog = { action: "lead.sms_reply", at: day(7, 12), message: "Customer replied by SMS: 3" };
  assert.equal(touch9Declined([...firstTouch, touch9, three]), true);
  const state = leadChainState({ settings: ON, lead: lead(), logs: [...firstTouch, touch9, three], now: day(10, 10) });
  assert.equal(state.status, "stopped");
  assert.equal(state.stopReason, "declined");
  assert.equal(touch9Declined([...firstTouch, { ...three, at: day(1, 12) }, touch9]), false, "a «3» before touch 9 is not its answer");
  assert.equal(touch9Declined([...firstTouch, touch9, { ...three, message: "Customer replied by SMS: 3 windows" }]), false);
  const one = leadChainState({ settings: ON, lead: lead(), logs: [...firstTouch, touch9, { ...three, message: "Customer replied by SMS: 1" }], now: day(8, 10) });
  assert.equal(one.status, "paused");
});

test("review fixes: the worker pages through leads, touch 12 can move the task to its caller, real bookings stop the chain", () => {
  const server = readFileSync("src/features/sales/lead-touch-chain.ts", "utf8");
  assert.match(server, /cursor: \{ lead_id: cursor \}, skip: 1/);
  assert.match(server, /created_at: \{ gte: from \}/);
  assert.match(server, /reassign: true/);
  assert.match(readFileSync("src/features/sales/lead-first-touch.ts", "utf8"), /if \(input\.reassign\) Object\.assign\(open, \{ responsibleId: person\.id/);
  assert.match(readFileSync("src/features/sales/lead-first-touch.ts", "utf8"), /stopLeadTouchChainIfDeclined\(lead\.lead_id\)/);
  assert.match(readFileSync("src/features/consultations/service.ts", "utf8"), /stopLeadTouchChain\(input\.lead_id, "booked"\)/);
  assert.match(readFileSync("src/features/integrations/facebook-messenger.ts", "utf8"), /stopLeadTouchChain\(booking\.lead_id, "booked"\)/);
});
