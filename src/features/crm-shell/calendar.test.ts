import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { CALENDAR_KINDS, CALENDAR_KIND_COLORS, CALENDAR_WORK_LEGEND, INSTALLER_WORK_CHIPS, addDays, calendarDays, calendarPeriodLabel, calendarEventColor, calendarKindColor, installerCalendarEvents, installerEventWorkKinds, installerJobWorkCounts, rangeLabel, shiftAnchor, weekStart, groupCalendarDay, serviceCountLabel } from "./calendar";

test("a week starts on Monday and has seven days", () => {
  assert.equal(weekStart("2026-11-18"), "2026-11-16");
  assert.equal(weekStart("2026-11-22"), "2026-11-16", "Sunday belongs to the week that began on Monday");
  assert.deepEqual(calendarDays("2026-11-18", "week"), ["2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21", "2026-11-22"]);
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
});

test("a month is shown as whole weeks that cover it", () => {
  const days = calendarDays("2026-11-18", "month");
  assert.equal(days[0], "2026-10-26");
  assert.equal(days[days.length - 1], "2026-12-06");
  assert.equal(days.length % 7, 0);
  assert.ok(days.length <= 42);
});

test("moving back and forward, and the heading of the range", () => {
  assert.equal(shiftAnchor("2026-11-18", "week", 1), "2026-11-25");
  assert.equal(shiftAnchor("2026-01-31", "month", 1), "2026-02-01");
  assert.equal(shiftAnchor("2026-01-15", "month", -1), "2025-12-01");
  assert.equal(rangeLabel(calendarDays("2026-11-18", "week"), "2026-11-18", "week"), "16 – 22 ноября 2026 г.");
  assert.match(rangeLabel(calendarDays("2026-11-18", "month"), "2026-11-18", "month"), /ноябрь 2026/);
});

test("each kind of event has its own colour, the same in the working CRM", () => {
  const colors = Object.values(CALENDAR_KIND_COLORS);
  assert.equal(new Set(colors).size, colors.length, "no two kinds share a colour");
  assert.equal(calendarKindColor("measure", "#000000"), CALENDAR_KIND_COLORS.measure, "the kind wins over an older colour");
  assert.equal(calendarKindColor("unknown", "#123456"), "#123456");
  for (const kind of CALENDAR_KINDS) if (kind.id !== "all") assert.equal(kind.color, CALENDAR_KIND_COLORS[kind.id]);

  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  const palette = html.slice(html.indexOf("function calendarEventPalette("), html.indexOf("function calendarServicePalette("));
  const info = html.slice(html.indexOf("function orderEventInfo("), html.indexOf("function calendarEventPalette("));
  for (const [kind, color] of Object.entries(CALENDAR_KIND_COLORS)) {
    if (kind === "task") continue;
    assert.match(palette, new RegExp(`${kind}: \\{[^}]*color: '${color}'`), `calendar palette: ${kind}`);
    assert.match(info, new RegExp(`chip: '${kind}',\\s*color: '${color}'`), `event info: ${kind}`);
  }
});

test("a service card uses its work colour, and the legend names electric, finish and film", () => {
  assert.equal(calendarEventColor({ kind: "install", workKind: "electric", color: "#38bdf8" }), "#38bdf8");
  assert.equal(calendarEventColor({ kind: "install", workKind: "film", color: "#112233", markerWorkColor: "#778899" }), "#778899");
  assert.equal(calendarEventColor({ kind: "task", color: "#22c55e", markerWorkColor: "#778899" }), "#22c55e");
  assert.equal(calendarEventColor({ kind: "task", color: "#22c55e" }), "#22c55e");
  assert.equal(calendarEventColor({ kind: "measure", color: "#000000" }), CALENDAR_KIND_COLORS.measure);
  assert.deepEqual(CALENDAR_WORK_LEGEND.map((item) => item.id), ["electric", "finish", "film"]);
  const stages = readFileSync("private/legacy/production-stages.js", "utf8");
  assert.match(stages, /\$\{service\}/);
  assert.match(stages, /hiredNames: assignment\.hiredNames/);
});

test("the day view is one day and moves a day at a time", () => {
  assert.deepEqual(calendarDays("2026-12-20", "day"), ["2026-12-20"]);
  assert.equal(shiftAnchor("2026-12-31", "day", 1), "2027-01-01");
  assert.equal(shiftAnchor("2026-12-20", "day", -1), "2026-12-19");
  assert.match(rangeLabel(["2026-12-20"], "2026-12-20", "day"), /20 декабря 2026/);
});

test("services of one project on one day stand together, everything else stays on its own", () => {
  const event = (id: string, projectId: string) => ({ id, projectId });
  const groups = groupCalendarDay([event("a1", "a"), event("b1", "b"), event("a2", "a"), event("lead1", ""), event("lead2", "")]);
  assert.deepEqual(groups.map((group) => group.map((item) => item.id)), [["a1", "a2"], ["b1"], ["lead1"], ["lead2"]]);
  const withTask = groupCalendarDay([
    { id: "visit", projectId: "a", kind: "measure" },
    { id: "task", projectId: "a", kind: "task" },
  ]);
  assert.deepEqual(withTask.map((group) => group.map((item) => item.id)), [["visit"], ["task"]], "a task stays its own card");
  assert.deepEqual(groupCalendarDay([]), []);
});

test("the count of services is written in Russian", () => {
  assert.deepEqual([2, 5, 21].map(serviceCountLabel), ["2 услуги", "5 услуг", "21 услуга"]);
});

test("the installer calendar keeps only his installs, and a job with several work types counts in each chip", () => {
  assert.deepEqual(INSTALLER_WORK_CHIPS.map((chip) => chip.title), ["Все", "Силикон", "Электромонтаж", "Плёнка"]);
  const events = [
    { id: "a-film", kind: "install", projectId: "job-a", workKind: "film", workKinds: ["film", "silicone"], mine: true },
    { id: "a-silicone", kind: "install", projectId: "job-a", workKind: "silicone", mine: true },
    { id: "b-electric", kind: "install", projectId: "job-b", workKind: "electric", mine: true },
    { id: "measure", kind: "measure", projectId: "job-c", mine: true },
    { id: "claim", kind: "complaint", projectId: "job-d", mine: true },
    { id: "other", kind: "install", projectId: "job-e", workKind: "film", mine: false },
  ];
  assert.deepEqual(installerCalendarEvents(events).map((event) => event.id), ["a-film", "a-silicone", "b-electric"]);
  assert.deepEqual(installerJobWorkCounts(installerCalendarEvents(events)), { all: 2, silicone: 1, electric: 1, film: 1 });
  assert.deepEqual(installerEventWorkKinds({ workKind: "other", workKinds: ["film", "other"] }), ["film"]);
  assert.deepEqual(installerJobWorkCounts([{ id: "bare", kind: "install", projectId: "job-z" }]), { all: 1, silicone: 0, electric: 0, film: 0 });
});

test("calendar period labels follow the common CRM short date format", () => {
  assert.equal(calendarPeriodLabel("2026-12-30", "day"), "30 дек 2026");
  assert.equal(calendarPeriodLabel("2026-12-30", "week", new Date(2026, 11, 30)), "28 дек – 3 янв 2027");
  assert.equal(calendarPeriodLabel("2025-12-10", "week", new Date(2026, 11, 30)), "8–14 дек 2025");
  assert.equal(calendarPeriodLabel("2026-12-30", "month"), "Декабрь 2026");
});
