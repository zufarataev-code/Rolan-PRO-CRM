import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  applyCalendarFilter,
  applyProjectBoardFilter,
  calendarStageNote,
  parseProjectFilter,
  projectFilterQuery,
  serializeProjectFilter,
} from "./project-filter";
import type { CrmCalendarEvent, CrmProjectsBoard } from "./types";

const now = new Date(2026, 11, 24, 12, 0, 0);
const card = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  number: id,
  client: id,
  address: "",
  status: "",
  sum: 10,
  paid: 0,
  debt: 10,
  urgency: "",
  accent: null,
  next: "",
  installationAt: "",
  createdAt: "2026-12-24T10:00:00",
  measurementAt: "",
  services: 0,
  servicesDone: 0,
  tagIds: [] as string[],
  ...extra,
});

const board = (): CrmProjectsBoard => ({
  user: { id: "u", name: "Owner", role: "owner", roleLabel: "Владелец" },
  columns: [
    { id: "measure", title: "Замер", color: "#000", count: 1, sum: 10, hidden: 0, cards: [card("m1", { tagIds: ["hot"] })] },
    { id: "proposal", title: "КП", color: "#000", count: 1, sum: 10, hidden: 0, cards: [card("p1", { createdAt: "2026-12-23T10:00:00" })] },
    { id: "install", title: "Монтаж", color: "#000", count: 1, sum: 10, hidden: 0, cards: [card("i1")] },
    { id: "done", title: "Закрыто", color: "#000", count: 1, sum: 10, hidden: 0, cards: [card("d1", { withoutMeasure: true })] },
  ],
  tagList: [{ id: "hot", label: "Горячий", color: "#f00" }],
});

test("the URL keeps the unit, the step, the stages and the tags", () => {
  const parsed = parseProjectFilter(new URLSearchParams("unit=day&offset=-1&stages=proposal,measure&tags=hot&bez=1"));
  assert.equal(parsed.unit, "day");
  assert.equal(parsed.offset, -1);
  assert.deepEqual(parsed.stages, ["proposal", "measure"]);
  assert.deepEqual(parsed.tags, ["hot"]);
  assert.equal(parsed.withoutMeasure, true);
  assert.equal(projectFilterQuery(parsed), "?unit=day&offset=-1&stages=proposal%2Cmeasure&tags=hot&bez=1");
  assert.equal(serializeProjectFilter({ unit: "all", offset: 0, stages: [], tags: [], withoutMeasure: false }).toString(), "");
});

test("yesterday keeps only projects made, measured or installed that day", () => {
  const filtered = applyProjectBoardFilter(board(), parseProjectFilter(new URLSearchParams("unit=day&offset=-1")), now);
  const ids = filtered.columns.flatMap((column) => column.cards.map((item) => item.id));
  assert.deepEqual(ids, ["p1"]);
  assert.equal(filtered.filter.label, "23 дек 2026");
  assert.equal(filtered.filter.periodCounts.day, 1);
});

test("stage chips keep КП, замер, монтаж and завершение, and tags narrow further", () => {
  const stages = applyProjectBoardFilter(board(), parseProjectFilter(new URLSearchParams("stages=proposal,complete")), now);
  assert.deepEqual(stages.columns.map((column) => column.id), ["proposal", "done"]);
  const tagged = applyProjectBoardFilter(board(), parseProjectFilter(new URLSearchParams("unit=day&tags=hot")), now);
  assert.deepEqual(tagged.columns.flatMap((column) => column.cards.map((item) => item.id)), ["m1"]);
  const closed = applyProjectBoardFilter(board(), parseProjectFilter(new URLSearchParams("bez=1")), now);
  assert.deepEqual(closed.columns.flatMap((column) => column.cards.map((item) => item.id)), ["d1"]);
});

test("the calendar keeps events of the chosen stages", () => {
  const events = [
    { id: "1", kind: "measure", stage: "measure", tagIds: ["hot"], projectId: "m1" },
    { id: "2", kind: "install", stage: "install", tagIds: [], projectId: "i1" },
    { id: "3", kind: "consultation", stage: "", lead: true, projectId: "" },
  ] as CrmCalendarEvent[];
  const filtered = applyCalendarFilter({ events }, parseProjectFilter(new URLSearchParams("stages=measure")));
  assert.deepEqual(filtered.events.map((event) => event.id), ["1"]);
});

test("the calendar names the project stage behind the visits", () => {
  assert.equal(calendarStageNote([]), "");
  assert.equal(calendarStageNote(["proposal"]), "События проектов на этапе КП");
  assert.equal(calendarStageNote(["proposal", "measure"]), "События проектов на этапах КП, Замер");
});

test("projects and calendar read the same query on the server", () => {
  const projects = readFileSync("app/api/v1/crm-ui/projects/route.ts", "utf8");
  const calendar = readFileSync("app/api/v1/crm-ui/calendar/route.ts", "utf8");
  const page = readFileSync("app/crm/projects/page.tsx", "utf8");
  const cal = readFileSync("app/crm/calendar/page.tsx", "utf8");
  assert.match(projects, /applyProjectBoardFilter/);
  assert.match(calendar, /applyCalendarFilter/);
  assert.match(page, /ProjectFilterBar/);
  assert.match(page, /useProjectFilter/);
  assert.match(page, /enabled: ready/);
  assert.match(cal, /ProjectFilterBar/);
  assert.match(cal, /useProjectFilter/);
  assert.match(cal, /enabled: ready/);
  assert.match(cal, /calendarStageNote/);
  assert.match(cal, /crm-projects-skin/);
  assert.match(page, /crm-projects-skin/);
  const bar = readFileSync("src/features/crm-shell/project-filter-bar.tsx", "utf8");
  assert.match(bar, /Теги/);
  assert.match(bar, /crm-project-filter-tags-toggle/);
  const css = readFileSync("app/crm/crm.css", "utf8");
  assert.match(css, /@layer utilities \{[\s\S]*\.rp-crm:has\(\.crm-projects-skin\) header\.rp-crm-topbar \.rp-reload-desk \{\s*display: none !important;/);
  assert.match(css, /@layer utilities \{[\s\S]*\.rp-crm:has\(\.crm-projects-skin\) header\.rp-crm-topbar \.rp-menu-btn \{\s*display: none !important;/);
  // The phone bar shows the real dark logo in its own light cell on every screen (release-ocean.css): no exception here.
  assert.doesNotMatch(css, /\.rp-logo-link \{[^}]*background: transparent/);
  assert.match(css, /main\.rp-crm-content \{\s*padding-bottom: calc\(var\(--crm-dock-height, 3\.5rem\) \+ 6\.5rem\) !important;/);
  assert.match(cal, /crm-cal-map-bar mb-2 flex justify-end lg:hidden/);
  assert.match(css, /\.crm-cal-map-bar button \{/);
  assert.match(css, /\.crm-projects-skin \.leaflet-control-attribution a/);
  assert.match(css, /tbody tr \{\s*background: rgb\(4 28 32 \/ \.96\) !important;/);
  assert.doesNotMatch(page, /CrmPeriodFilter/);
  const hook = readFileSync("src/features/crm-shell/use-crm-data.ts", "utf8");
  assert.match(hook, /ticket !== seq\.current/);
});
