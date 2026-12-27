import assert from "node:assert/strict";
import test from "node:test";

import { paintCalendar, paintCalendarEvent } from "./calendar-paint";
import type { CrmCalendarEvent } from "./types";

const install = (patch: Partial<CrmCalendarEvent>): CrmCalendarEvent => ({
  id: "e1",
  kind: "install",
  title: "Монтаж",
  color: "#22c55e",
  at: "2026-12-27T18:00:00.000Z",
  day: "2026-12-27",
  time: "10:00",
  client: "Demo",
  people: "",
  address: "",
  lat: null,
  lon: null,
  note: "",
  number: "R-1",
  projectId: "p1",
  ...patch,
});

test("an install takes the colour of its own service, not the generic film green", () => {
  const smart = paintCalendarEvent(install({ service: "Smart Prime", direction: "smart", workKind: "film" }));
  const protective = paintCalendarEvent(install({ id: "e2", service: "Защитная A1", direction: "protective", workKind: "film" }));
  const electric = paintCalendarEvent(install({ id: "e3", service: "Электрика", workKind: "electric" }));
  assert.notEqual(smart.color, protective.color);
  assert.notEqual(smart.color, electric.color);
  assert.equal(smart.marks?.[0]?.color, smart.color);
});

test("a visit with several services carries several colour marks", () => {
  const painted = paintCalendarEvent(install({
    service: "Smart Prime · Электрика",
    services: [
      { name: "Smart Prime", direction: "smart", workKind: "film" },
      { name: "Электрика", workKind: "electric" },
    ],
  }));
  assert.ok((painted.marks?.length ?? 0) >= 2);
  assert.equal(new Set(painted.marks?.map((mark) => mark.color)).size, painted.marks?.length);
});

test("a consultation keeps its kind colour and still shows the project's services", () => {
  const painted = paintCalendarEvent(install({
    kind: "consultation",
    title: "Консультация",
    services: [{ name: "Смарт-плёнка", direction: "smart" }],
  }));
  assert.equal(painted.color, "#3b82f6");
  assert.ok((painted.marks?.length ?? 0) >= 2);
});

test("the calendar payload includes a legend built from the catalog", () => {
  const painted = paintCalendar(
    { user: { id: "u", name: "Owner", role: "owner", roleLabel: "Владелец" }, from: "2026-12-27", to: "2026-12-27", today: "2026-12-27", events: [] },
    [{ id: "svc_smart", name: "Smart Prime", direction: "smart", active: true }],
  );
  assert.ok(painted.legend?.some((row) => row.title === "Smart Prime" || row.title === "Монтаж смарт-плёнки"));
});
