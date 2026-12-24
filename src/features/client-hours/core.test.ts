import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULT_CLIENT_HOURS,
  clientContactsFromWorkspace,
  clientSendAtLabel,
  decideClientSend,
  isClientSendWindow,
  isLiveConversation,
  isStaffRecipient,
  nextClientSendAt,
  normalizeClientHoursSettings,
  orderWeekendAgreed,
  queuedChatMessage,
  staffContactsFromWorkspace,
} from "./core";

// Los Angeles is UTC-8 in December (PST) and UTC-7 in July (PDT).
const la = (iso: string, offset = "-08:00") => new Date(`${iso}${offset}`);

test("defaults: 8:00–18:00 Los Angeles, weekdays", () => {
  assert.equal(DEFAULT_CLIENT_HOURS.weekends, false);
  assert.deepEqual(normalizeClientHoursSettings(undefined), DEFAULT_CLIENT_HOURS);
  assert.deepEqual(normalizeClientHoursSettings({ startHour: 9, endHour: 7 }), DEFAULT_CLIENT_HOURS);
  assert.deepEqual(normalizeClientHoursSettings({ startHour: "9", endHour: "17", weekends: false }), { enabled: true, startHour: 9, endHour: 17, weekends: false });
  assert.equal(normalizeClientHoursSettings({ enabled: false }).enabled, false);
});

test("the window opens at 8:00 and closes at 18:00", () => {
  assert.equal(isClientSendWindow(la("2026-12-17T07:59:00")), false);
  assert.equal(isClientSendWindow(la("2026-12-17T08:00:00")), true);
  assert.equal(isClientSendWindow(la("2026-12-17T17:59:00")), true);
  assert.equal(isClientSendWindow(la("2026-12-17T18:00:00")), false);
  assert.equal(isClientSendWindow(la("2026-12-17T23:30:00")), false);
  // Summer time, same wall clock.
  assert.equal(isClientSendWindow(la("2026-07-15T08:05:00", "-07:00")), true);
  assert.equal(isClientSendWindow(la("2026-07-15T18:05:00", "-07:00")), false);
});

test("a night order waits for 8:00 the next morning", () => {
  const sendAt = nextClientSendAt(la("2026-12-17T23:15:00"));
  assert.equal(sendAt.toISOString(), la("2026-12-18T08:00:00").toISOString());
  const early = nextClientSendAt(la("2026-12-18T05:40:00"));
  assert.equal(early.toISOString(), la("2026-12-18T08:00:00").toISOString());
  const inside = la("2026-12-18T10:00:00");
  assert.equal(nextClientSendAt(inside), inside);
});

test("weekends: by default Friday evening waits for Monday; «all clients on weekends» sends Saturday 8:00", () => {
  const fridayNight = la("2026-12-18T20:00:00");
  assert.equal(nextClientSendAt(fridayNight).toISOString(), la("2026-12-21T08:00:00").toISOString());
  assert.equal(isClientSendWindow(la("2026-12-19T10:00:00")), false);
  const everyDay = { ...DEFAULT_CLIENT_HOURS, weekends: true };
  assert.equal(nextClientSendAt(fridayNight, everyDay).toISOString(), la("2026-12-19T08:00:00").toISOString());
});

test("weekend agreed with the client: that project's messages go on Saturday and Sunday 8:00–18:00", () => {
  const fridayNight = la("2026-12-18T20:00:00");
  const agreed = decideClientSend({ now: fridayNight, settings: DEFAULT_CLIENT_HOURS, staff: false, weekendAgreed: true });
  assert.deepEqual(agreed, { send: "later", sendAt: la("2026-12-19T08:00:00") });
  const notAgreed = decideClientSend({ now: fridayNight, settings: DEFAULT_CLIENT_HOURS, staff: false, weekendAgreed: false });
  assert.deepEqual(notAgreed, { send: "later", sendAt: la("2026-12-21T08:00:00") });
  const saturdayNoon = la("2026-12-19T12:00:00");
  assert.equal(decideClientSend({ now: saturdayNoon, settings: DEFAULT_CLIENT_HOURS, staff: false, weekendAgreed: true }).send, "now");
  // Saturday night still waits for Sunday 8:00 even when agreed.
  assert.deepEqual(decideClientSend({ now: la("2026-12-19T21:00:00"), settings: DEFAULT_CLIENT_HOURS, staff: false, weekendAgreed: true }), { send: "later", sendAt: la("2026-12-20T08:00:00") });
});

test("which projects have their weekend agreed", () => {
  const now = la("2026-12-18T20:00:00");
  const payload = {
    orders: [
      { id: "ticked", weekendAgreed: true },
      { id: "unticked", weekendAgreed: false, installationAt: "2026-12-19T17:00:00Z" },
      { id: "saturday-install", installationAt: "2026-12-19T17:00:00Z" },
      { id: "sunday-measure", measurementAt: "2026-12-20T18:00:00Z" },
      { id: "plan-on-sunday", serviceSchedules: [{ installationAt: "2026-12-20T17:00:00Z" }] },
      { id: "weekday-install", installationAt: "2026-12-21T17:00:00Z" },
      { id: "old-saturday", installationAt: "2026-11-07T17:00:00Z" },
      { id: "plain" },
    ],
  };
  const agreed = (id: string) => orderWeekendAgreed(payload, id, now);
  assert.equal(agreed("ticked"), true);
  assert.equal(agreed("unticked"), false);
  assert.equal(agreed("saturday-install"), true);
  assert.equal(agreed("sunday-measure"), true);
  assert.equal(agreed("plan-on-sunday"), true);
  assert.equal(agreed("weekday-install"), false);
  assert.equal(agreed("old-saturday"), false);
  assert.equal(agreed("plain"), false);
  assert.equal(orderWeekendAgreed(payload, null, now), false);
  assert.equal(orderWeekendAgreed(payload, "missing", now), false);
});

test("daylight saving change night: 8:00 is 8:00 local", () => {
  // Both change nights fall on a Sunday, so weekends are on here.
  const everyDay = { ...DEFAULT_CLIENT_HOURS, weekends: true };
  // 2027-03-14: clocks go forward at 2:00 in Los Angeles.
  const sendAt = nextClientSendAt(la("2027-03-13T22:00:00"), everyDay);
  assert.equal(sendAt.toISOString(), la("2027-03-14T08:00:00", "-07:00").toISOString());
  // 2026-11-01: clocks go back.
  const back = nextClientSendAt(la("2026-10-31T22:00:00", "-07:00"), everyDay);
  assert.equal(back.toISOString(), la("2026-11-01T08:00:00").toISOString());
});

test("label for the manager", () => {
  const now = la("2026-12-17T23:15:00");
  assert.equal(clientSendAtLabel(nextClientSendAt(now), now), "завтра в 8:00");
  const early = la("2026-12-18T05:00:00");
  assert.equal(clientSendAtLabel(nextClientSendAt(early), early), "сегодня в 8:00");
  const friday = la("2026-12-18T20:00:00");
  assert.equal(clientSendAtLabel(nextClientSendAt(friday), friday), "в понедельник в 8:00");
});

test("staff are recognised by phone or email and are never held", () => {
  const staff = staffContactsFromWorkspace({
    users: [{ id: "u1", name: "Миша", phone: "(424) 555-0101" }, { id: "u2", email: "Danil@Rolan-Pro.com" }],
  }, ["owner@example.com"]);
  assert.equal(isStaffRecipient({ phone: "+14245550101" }, staff), true);
  assert.equal(isStaffRecipient({ email: "danil@rolan-pro.com" }, staff), true);
  assert.equal(isStaffRecipient({ email: "owner@example.com" }, staff), true);
  assert.equal(isStaffRecipient({ phone: "+14245550199" }, staff), false);
  const night = la("2026-12-17T23:00:00");
  assert.deepEqual(decideClientSend({ now: night, settings: DEFAULT_CLIENT_HOURS, staff: true }), { send: "now", reason: "staff" });
});

test("a reply in a live conversation goes at once, a cold notice waits", () => {
  const night = la("2026-12-17T21:00:00");
  assert.equal(isLiveConversation(la("2026-12-17T20:30:00"), night), true);
  assert.equal(isLiveConversation(la("2026-12-17T19:30:00"), night), false);
  assert.deepEqual(
    decideClientSend({ now: night, settings: DEFAULT_CLIENT_HOURS, staff: false, lastInboundAt: la("2026-12-17T20:40:00") }),
    { send: "now", reason: "live_conversation" },
  );
  const held = decideClientSend({ now: night, settings: DEFAULT_CLIENT_HOURS, staff: false, lastInboundAt: null });
  assert.equal(held.send, "later");
  assert.equal(held.send === "later" && held.sendAt.toISOString(), la("2026-12-18T08:00:00").toISOString());
  assert.deepEqual(decideClientSend({ now: night, settings: { ...DEFAULT_CLIENT_HOURS, enabled: false }, staff: false }), { send: "now", reason: "hours_off" });
  assert.deepEqual(decideClientSend({ now: la("2026-12-17T09:00:00"), settings: DEFAULT_CLIENT_HOURS, staff: false }), { send: "now", reason: "in_hours" });
});

test("clients in the CRM are told apart from suppliers in the company mailbox", () => {
  const clients = clientContactsFromWorkspace({ clients: [{ name: "Anna", email: "anna@example.com", phone: "818-555-0100" }] });
  assert.equal(isStaffRecipient({ email: "ANNA@example.com" }, clients), true);
  assert.equal(isStaffRecipient({ phone: "+18185550100" }, clients), true);
  assert.equal(isStaffRecipient({ email: "sales@film-supplier.com" }, clients), false);
});

test("a queued text goes to the CRM dialog as «not sent yet», with the time it will go", () => {
  const row = {
    client_message_queue_id: "q1", channel: "sms", to_address: "+12135550111", body: "Test text", status: "queued",
    send_after: la("2026-12-18T08:00:00"), last_error: null, legacy_order_id: null, legacy_client_id: null,
    actor_user_id: "u1", created_at: la("2026-12-17T19:30:00"),
  };
  const now = la("2026-12-17T19:31:00");
  const waits = queuedChatMessage(row, now);
  assert.equal(waits.status, "scheduled");
  assert.equal(waits.direction, "out");
  assert.equal(waits.sendAtLabel, clientSendAtLabel(row.send_after, now));
  assert.deepEqual(waits.meta, { to: "+12135550111" });
  assert.equal(queuedChatMessage({ ...row, status: "sending" }, now).status, "scheduled");
  const failed = queuedChatMessage({ ...row, status: "failed", last_error: "Twilio: no route" }, now);
  assert.deepEqual([failed.status, failed.detail, failed.sendAtLabel], ["failed", "Twilio: no route", null]);
});
