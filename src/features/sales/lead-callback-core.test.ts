import assert from "node:assert/strict";
import test from "node:test";

import { dueCallbacks } from "./callback-due";
import { legacyCallbackPausedUntil } from "./legacy-callback-pause";
import { callbackAt, callbackPauseActive, callbackTaskDone, callbackWhenRu, parseCallbackInput, wallToInstant } from "./lead-callback-core";
import { laAt, leadChainState, normalizeLeadTouchChainSettings, touchEvents, type ChainLead, type ChainLog } from "./lead-touch-chain-core";

// Wednesday, Dec 9 2026, 14:10 in Los Angeles.
const NOW = laAt("2026-12-09", 14, 10);

test("quick choices: same time of day rounded to the half hour, inside 9–18, never on Sunday", () => {
  assert.equal(callbackAt("tomorrow", NOW).toISOString(), laAt("2026-12-10", 14, 30).toISOString());
  assert.equal(callbackAt("3d", NOW).toISOString(), laAt("2026-12-12", 14, 30).toISOString());
  // A week from Wednesday is Wednesday.
  assert.equal(callbackAt("week", NOW).toISOString(), laAt("2026-12-16", 14, 30).toISOString());
  assert.equal(callbackAt("month", NOW).toISOString(), laAt("2027-01-09", 14, 30).toISOString());
  // Evening, night and early morning go to the morning of that working day, 9:00 (owner, Dec 26).
  assert.equal(callbackAt("tomorrow", laAt("2026-12-09", 21, 5)).toISOString(), laAt("2026-12-10", 9, 0).toISOString());
  assert.equal(callbackAt("week", laAt("2026-12-09", 4, 5)).toISOString(), laAt("2026-12-16", 9, 0).toISOString(), "04:05 at night → 9:00, not 04:05");
  assert.equal(callbackAt("3d", laAt("2026-12-09", 18, 10)).toISOString(), laAt("2026-12-12", 9, 0).toISOString(), "after 18:00 → morning");
  assert.equal(callbackAt("month", laAt("2026-12-09", 23, 40)).toISOString(), laAt("2027-01-09", 9, 0).toISOString());
  assert.equal(callbackAt("tomorrow", laAt("2026-12-09", 6, 0)).toISOString(), laAt("2026-12-10", 9, 0).toISOString());
  // The end of the working day still counts as the day: 17:50 → 18:00.
  assert.equal(callbackAt("tomorrow", laAt("2026-12-09", 17, 50)).toISOString(), laAt("2026-12-10", 18, 0).toISOString());
  // Saturday night + 1 = Sunday → Monday morning.
  assert.equal(callbackAt("tomorrow", laAt("2026-12-12", 22, 0)).toISOString(), laAt("2026-12-14", 9, 0).toISOString());
  // The own date and time stays as typed, even at night.
  const own = parseCallbackInput({ at: "2026-12-11T21:15" }, NOW);
  assert.ok("at" in own && own.at.toISOString() === laAt("2026-12-11", 21, 15).toISOString());
  // Saturday + 1 = Sunday → Monday.
  assert.equal(callbackAt("tomorrow", laAt("2026-12-12", 11, 0)).toISOString(), laAt("2026-12-14", 11, 0).toISOString());
  // Jan 31 + a month = Feb 28.
  assert.equal(callbackAt("month", laAt("2027-01-31", 10, 0)).toISOString(), laAt("2027-03-01", 10, 0).toISOString(), "Feb 28 2027 is a Sunday → Monday");
});

test("own date and time: Los Angeles wall clock, in the future, within a year; the note is trimmed", () => {
  const own = parseCallbackInput({ at: "2026-12-30T10:00", note: "  на ремонте,\n  набрать после праздников " }, NOW);
  assert.ok("at" in own);
  assert.equal(own.at.toISOString(), laAt("2026-12-30", 10, 0).toISOString());
  assert.equal(own.note, "на ремонте, набрать после праздников");
  assert.equal(wallToInstant("2026-12-30T10:00").toISOString(), laAt("2026-12-30", 10, 0).toISOString());
  assert.ok("error" in parseCallbackInput({ at: "2026-12-01T10:00" }, NOW), "past");
  assert.ok("error" in parseCallbackInput({ at: "2028-12-01T10:00" }, NOW), "more than a year");
  assert.ok("error" in parseCallbackInput({ at: "soon" }, NOW), "not a date");
  assert.ok("error" in parseCallbackInput({}, NOW), "nothing picked");
  assert.equal(parseCallbackInput({ quick: "week", note: "x".repeat(900) }, NOW).hasOwnProperty("at"), true);
  const long = parseCallbackInput({ quick: "week", note: "x".repeat(900) }, NOW);
  assert.ok("note" in long && long.note.length === 500);
  assert.equal(callbackWhenRu(laAt("2026-12-30", 10, 0)), "30 дек, 10:00");
  assert.equal(callbackPauseActive(laAt("2026-12-30", 10, 0), NOW), true);
  assert.equal(callbackPauseActive(laAt("2026-12-01", 10, 0), NOW), false);
  assert.equal(callbackPauseActive(null, NOW), false);
});

const ON = normalizeLeadTouchChainSettings({ enabled: true, startFrom: "2026-12-01" });
const CREATED = laAt("2026-12-07", 10);
const lead: ChainLead = { createdAt: CREATED, stageCode: "NEW_LEAD", contactTag: null, notes: null, hasPhone: true, hasEmail: true, smsConsent: true, smsBlocked: false };
const firstTouch: ChainLog[] = [
  { action: "lead.welcome_sms", at: new Date(CREATED.getTime() + 60_000) },
  { action: "lead.auto_reply_email", at: new Date(CREATED.getTime() + 60_000) },
  { action: "lead.auto_task", at: new Date(CREATED.getTime() + 60_000) },
];

test("a call-back pauses the 15 touches until its date, then one touch goes, not the pile", () => {
  const until = laAt("2026-12-21", 11, 0);
  const paused = leadChainState({ settings: ON, lead, logs: firstTouch, now: laAt("2026-12-10", 10), callback: { until } });
  assert.equal(paused.status, "paused");
  assert.equal(paused.pausedUntil?.toISOString(), until.toISOString());
  assert.match(paused.waitReason ?? "", /перезвонить/);
  const after = leadChainState({ settings: ON, lead, logs: firstTouch, now: laAt("2026-12-21", 11, 0), callback: { until } });
  assert.equal(after.status === "due" || after.status === "waiting", true);
  assert.equal(after.next?.step.n, 5, "goes on from the next touch");
  assert.deepEqual(after.skipped, [], "nothing that would have gone during the pause is sent or counted as sent");
  // Without the call-back the same day would have sent touch 9 and passed 5–8.
  const without = leadChainState({ settings: ON, lead, logs: firstTouch, now: laAt("2026-12-21", 11, 0) });
  assert.ok((without.next?.step.n ?? 0) > 5);
});

test("the history shows the call-back with what the client said", () => {
  const events = touchEvents([
    { action: "lead.callback_scheduled", at: NOW, metadata: { until: laAt("2026-12-16", 14, 30).toISOString(), note: "на ремонте" } },
    { action: "lead.callback_done", at: laAt("2026-12-16", 15, 0) },
  ]);
  assert.equal(events.length, 2);
  assert.match(events[0].label, /Просил перезвонить .*на ремонте/);
  assert.equal(events[0].channel, "note");
  assert.equal(events[1].label, "Перезвонили, как договорились");
});

test("the reminder: only the person's own open call-backs whose time has come, overdue ones stay", () => {
  const tasks = [
    { id: "t1", title: "📞 Перезвонить: Anna Lee", source: "lead_recall_task", status: "open", dueAt: "2026-12-09T14:00:00", responsibleId: "u-dan", teamIds: [], phone: "+18185550100", callbackNote: "на ремонте", callbackStatusThen: "Новая заявка · не дозвонились", leadId: "L1" },
    { id: "t2", title: "📞 Перезвонить: Later", source: "lead_recall_task", status: "open", dueAt: "2026-12-10T14:00:00", responsibleId: "u-dan" },
    { id: "t3", title: "📞 Перезвонить: Done", source: "callback", status: "done", dueAt: "2026-12-08T14:00:00", responsibleId: "u-dan" },
    { id: "t4", title: "📞 Перезвонить: Other", source: "callback", status: "open", dueAt: "2026-12-08T14:00:00", responsibleId: "u-kar" },
    { id: "t5", title: "Позвонить новому лиду", source: "lead_auto_task", status: "open", dueAt: "2026-12-08T14:00:00", responsibleId: "u-dan" },
    { id: "t6", title: "📞 Перезвонить: Project", source: "callback", status: "open", dueAt: "2026-12-08T09:00:00", responsibleId: "u-kar", teamIds: ["u-dan"], orderId: "o1" },
  ];
  const due = dueCallbacks(tasks, ["u-dan"], NOW);
  assert.deepEqual(due.map((item) => item.taskId), ["t6", "t1"]);
  assert.equal(due[1].name, "Anna Lee");
  assert.equal(due[1].clientSaid, "на ремонте");
  assert.equal(due[1].statusThen, "Новая заявка · не дозвонились");
  assert.equal(due[1].overdue, false, "10 minutes late is not yet overdue");
  assert.equal(due[0].overdue, true);
  assert.deepEqual(dueCallbacks(tasks, [], NOW), [], "no link to the working CRM, no reminder");
});

test("a project's or client's pause holds deposit reminders until its date", () => {
  const payload = {
    orders: [{ id: "o1", clientId: "c1" }, { id: "o2", clientId: "c2", callbackPause: { until: "2026-12-01T10:00:00.000Z" } }, { id: "o3", clientId: "c3" }],
    clients: [{ id: "c1", callbackPause: { until: laAt("2026-12-20", 10).toISOString() } }, { id: "c3" }],
  };
  assert.equal(legacyCallbackPausedUntil(payload, "o1", NOW)?.toISOString(), laAt("2026-12-20", 10).toISOString());
  assert.equal(legacyCallbackPausedUntil(payload, "o2", NOW), null, "a passed pause holds nothing");
  assert.equal(legacyCallbackPausedUntil(payload, "o3", NOW), null);
  assert.equal(legacyCallbackPausedUntil(payload, null, NOW), null);
  const done = { orders: [{ id: "o1", clientId: "c1", callbackPause: { until: laAt("2026-12-20", 10).toISOString(), doneAt: NOW.toISOString() } }], clients: [{ id: "c1" }] };
  assert.equal(legacyCallbackPausedUntil(done, "o1", NOW), null, "«Позвонил» ends the pause before its date");
});

test("the phone push at the call-back time: once per task and time, to the one who promised", async () => {
  const { callbackClockEvents } = await import("../push/callback-clock");
  const tasks = [{ id: "t1", title: "📞 Перезвонить: Anna Lee", source: "lead_recall_task", status: "open", dueAt: "2026-12-09T14:00:00", responsibleId: "u-dan", teamIds: ["u-dan"], phone: "+18185550100", callbackNote: "на ремонте", leadId: "L1" }];
  const events = callbackClockEvents(tasks, (id) => (id === "u-dan" ? "pg-dan" : null), NOW.getTime());
  assert.equal(events.length, 1);
  assert.equal(events[0].key, "callback:t1:2026-12-09T14:00:00");
  assert.deepEqual(events[0].recipients, ["pg-dan"]);
  assert.match(events[0].title, /Пора перезвонить: Anna Lee/);
  assert.match(events[0].body, /на ремонте/);
  assert.equal(events[0].url, "/crm/leads#show=L1");
  assert.deepEqual(callbackClockEvents(tasks, () => "pg", laAt("2026-12-09", 13, 0).getTime()), [], "not yet");
  assert.deepEqual(callbackClockEvents(tasks, () => "pg", laAt("2026-12-10", 14, 0).getTime()), [], "a day late is too old to push");
});

test("a call-back ticked in «Задачи» counts as made; open or other tasks do not", () => {
  const payload = { tasks: [{ followUpId: "f1", status: "done" }, { followUpId: "f2", status: "open" }, null] };
  assert.equal(callbackTaskDone(payload, "f1"), true);
  assert.equal(callbackTaskDone(payload, "f2"), false);
  assert.equal(callbackTaskDone(payload, "f3"), false);
  assert.equal(callbackTaskDone(null, "f1"), false);
  assert.equal(callbackTaskDone({ tasks: [{ followUpId: "f1", status: "done" }] }, ""), false);
});
