import assert from "node:assert/strict";
import test from "node:test";

import { managerOpsHookValue } from "./hooks";
import { managerOpsRange } from "./period";
import { buildManagerOpsCards, managerOpsAlerts } from "./stats";

const now = new Date("2026-12-27T20:00:00Z");
const range = managerOpsRange("week", 0, now);
const todayStart = managerOpsRange("custom", 0, now, { from: "2026-12-27", to: "2026-12-27" }).from;

test("future touch hooks stay «нет данных» until a source is wired", () => {
  assert.equal(managerOpsHookValue("smsTouches", 4).text, "нет данных");
  assert.equal(managerOpsHookValue("callRecordings", null).available, false);
});

test("a manager card counts assigned leads, contact, KP and missed follow-up", () => {
  const cards = buildManagerOpsCards({
    people: [{ userId: "m1", name: "Анна Тестова", lastLoginAt: now, lastActivityAt: now, extension: "101" }],
    leads: [
      { id: "l1", name: "Лид один", managerId: "m1", createdAt: new Date("2026-12-22T18:00:00Z"), stage: "NEW_LEAD", closed: false, contactTag: null, phone: "8055550100" },
      { id: "l2", name: "Лид два", managerId: "m1", createdAt: new Date("2026-12-23T18:00:00Z"), stage: "CONTACTED", closed: false, contactTag: "REACHED", phone: "8055550101" },
    ],
    activities: [{ actorId: "m1", entityId: "l2", action: "lead.call_started", at: new Date("2026-12-23T18:20:00Z") }],
    calls: [
      { extension: "101", phone: "8055550199", direction: "outgoing", startedAt: new Date("2026-12-24T18:00:00Z"), answeredAt: new Date("2026-12-24T18:01:00Z") },
      { extension: "101", phone: "8055550100", direction: "incoming", startedAt: new Date("2026-12-24T19:00:00Z"), answeredAt: null },
    ],
    proposals: [{ id: "p1", managerId: "m1", title: "КП 1", client: "Клиент", status: "sent", sentAt: new Date("2026-12-24T19:00:00Z"), amount: 1200, dealId: "d1" }],
    followUps: [],
    tasks: [{ id: "t1", title: "Позвонить", assignedTo: "m1", status: "open", dueAt: new Date("2026-12-20T18:00:00Z") }],
    money: { m1: { revenue: 800, grossProfit: 240, closed: 1 } },
    range,
    now,
    todayStart,
    callsAvailable: true,
  });
  const card = cards[0];
  assert.equal(card.leadsAssigned, 2);
  assert.equal(card.leadsContacted, 1);
  assert.equal(card.responseMinutes, 20);
  assert.equal(card.callsMade.available && card.callsMade.value, 1);
  assert.equal(card.kpSent, 1);
  assert.equal(card.kpSentSum, 1200);
  assert.equal(card.missedLeads, 1);
  assert.equal(card.kpWithoutFollowUp, 1);
  assert.equal(card.overdueTasks, 1);
  assert.equal(card.smsTouches.available, false);
  assert.equal(card.grossProfit.available && card.grossProfit.value, 240);
  assert.equal(card.revenueAvailable, true);
  assert.equal(card.status.online, true);
  const alerts = managerOpsAlerts(cards);
  assert.equal(alerts.ok, false);
  assert.ok(alerts.problems.some((item) => /Пропущенные лиды/.test(item.text)));
});

test("without an extension the call count is «нет данных», not a guessed zero", () => {
  const cards = buildManagerOpsCards({
    people: [{ userId: "m2", name: "Борис Пробный", lastLoginAt: null, lastActivityAt: null, extension: "" }],
    leads: [], activities: [], calls: [], proposals: [], followUps: [], tasks: [], money: {},
    range, now, todayStart, callsAvailable: true,
  });
  assert.equal(cards[0].callsMade.available, false);
  assert.equal(cards[0].status.label, "Сегодня не входил");
});

test("incoming calls do not count as calls made, and a missed incoming call is not contact", () => {
  const cards = buildManagerOpsCards({
    people: [{ userId: "m1", name: "Анна Тестова", lastLoginAt: now, lastActivityAt: now, extension: "101" }],
    leads: [{ id: "l1", name: "Лид один", managerId: "m1", createdAt: new Date("2026-12-22T18:00:00Z"), stage: "NEW_LEAD", closed: false, contactTag: null, phone: "8055550100" }],
    activities: [],
    calls: [
      { extension: "101", phone: "8055550100", direction: "incoming", startedAt: new Date("2026-12-23T18:00:00Z"), answeredAt: null },
      { extension: "101", phone: "8055550199", direction: "outgoing", startedAt: new Date("2026-12-24T18:00:00Z"), answeredAt: null },
    ],
    proposals: [], followUps: [], tasks: [], money: { m1: { revenue: 0, grossProfit: 0, closed: 0 } },
    range, now, todayStart, callsAvailable: true,
  });
  assert.equal(cards[0].callsMade.available && cards[0].callsMade.value, 1);
  assert.equal(cards[0].leadsContacted, 0);
  assert.equal(cards[0].missedLeads, 1);
});
