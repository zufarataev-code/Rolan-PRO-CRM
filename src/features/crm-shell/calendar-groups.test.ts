import assert from "node:assert/strict";
import test from "node:test";

import { calendarClientShort, calendarServiceChip, calendarServiceCountLabel, calendarTimeRange, groupCalendarDay } from "./calendar-groups";
import type { CrmCalendarEvent } from "./types";

const event = (partial: Partial<CrmCalendarEvent> & Pick<CrmCalendarEvent, "id">): CrmCalendarEvent => ({
  kind: "install",
  title: "Монтаж",
  color: "#22c55e",
  at: "2026-12-28T17:00:00.000Z",
  day: "2026-12-28",
  time: "09:00",
  client: "QA B2C",
  people: "Zufar Ataev",
  address: "1200 Oak Street, Agoura Hills, CA 91301",
  city: "Agoura Hills",
  lat: null,
  lon: null,
  note: "",
  number: "R-261223-001",
  projectId: "omxzpcmqc",
  ...partial,
});

test("several services of one project on the same day become one card", () => {
  const cards = groupCalendarDay([
    event({ id: "film", service: "Защитная плёнка", time: "09:00", endTime: "13:00", qty: 200, unit: "sq ft" }),
    event({ id: "sil", service: "Силикон", time: "11:00", endTime: "17:00", workKind: "silicone", people: "Силикон Про" }),
    event({ id: "el", service: "Электрик", time: "10:00", endTime: "12:00", workKind: "electric" }),
  ]);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].events.length, 3);
  assert.equal(cards[0].startTime, "09:00");
  assert.equal(cards[0].endTime, "17:00");
  assert.equal(calendarServiceCountLabel(cards[0].events.length), "3 услуги");
  assert.equal(calendarServiceChip(cards[0].events.find((item) => item.id === "film")!), "Защитная плёнка 200 sq ft");
});

test("two projects on the same day stay two cards, and a lead stays its own card", () => {
  const cards = groupCalendarDay([
    event({ id: "a", projectId: "p1", number: "R-1" }),
    event({ id: "b", projectId: "p2", number: "R-2", client: "Other" }),
    event({ id: "lead", kind: "consultation", projectId: "", lead: true, leadId: "l1", number: "L-1", client: "Lead" }),
  ]);
  assert.equal(cards.length, 3);
});

test("a single-service day uses the same compact labels", () => {
  assert.equal(calendarServiceCountLabel(1), "1 услуга");
  assert.equal(calendarServiceCountLabel(5), "5 услуг");
  assert.equal(calendarTimeRange("09:00", "17:00"), "09:00–17:00");
  assert.equal(calendarClientShort("Константин Александрович Великолепный"), "Константин");
  assert.equal(calendarClientShort("QA B2C"), "QA B2C");
});

test("a production stage keeps its own name when the event has no service", () => {
  assert.equal(calendarServiceChip({ service: "", title: "Монтаж", note: "East wing" }), "East wing");
  assert.equal(calendarServiceChip({ service: "Защитная плёнка", title: "Монтаж", note: "Защитная плёнка", qty: 80, unit: "sq ft" }), "Защитная плёнка 80 sq ft");
});
