import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  applyProjectBoardFilter,
  EMPTY_PROJECT_FILTER,
  parseProjectFilter,
  projectFilterQuery,
  serializeProjectFilter,
} from "./project-filter";
import { KANBAN_PERIOD_STORAGE, KANBAN_PERIOD_UNITS, kanbanPeriodQuery, parseKanbanPeriod, storedKanbanPeriod } from "./kanban-period";
import { PROJECT_PERIOD_UNITS } from "./project-period";
import type { CrmProjectsBoard } from "./types";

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

test("the projects list keeps the period and stage filter; the board and calendar do not inherit it", () => {
  const projects = readFileSync("app/api/v1/crm-ui/projects/route.ts", "utf8");
  const calendar = readFileSync("app/api/v1/crm-ui/calendar/route.ts", "utf8");
  const page = readFileSync("app/crm/projects/page.tsx", "utf8");
  const cal = readFileSync("app/crm/calendar/page.tsx", "utf8");
  assert.match(projects, /applyProjectBoardFilter/);
  assert.doesNotMatch(calendar, /applyCalendarFilter/);
  assert.doesNotMatch(calendar, /parseProjectFilter/);
  assert.match(page, /ProjectFilterBar/);
  assert.match(page, /useProjectFilter/);
  assert.match(page, /view === "list" \? <ProjectFilterBar/);
  assert.match(page, /listFilter \? filterQuery : kanbanPeriodQuery/);
  assert.match(page, /enabled: viewReady && \(!listFilter \|\| ready\)/);
  assert.match(projects, /kanban \? KANBAN_PERIOD_TIME_ZONE/);
  assert.doesNotMatch(cal, /ProjectFilterBar/);
  assert.doesNotMatch(cal, /useProjectFilter/);
  assert.doesNotMatch(cal, /calendarStageNote/);
  assert.doesNotMatch(cal, /filterQuery/);
  assert.match(cal, /\/api\/v1\/crm-ui\/calendar\?from=\$\{days\[0\]\}&to=\$\{days\[days\.length - 1\]\}/);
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


test("kanban parameters and storage are independent; all resets step and ignores list filters", () => {
  const params = new URLSearchParams("unit=year&offset=88&stages=proposal&tags=hot&bez=1&kanbanUnit=week&kanbanOffset=-1");
  assert.deepEqual(parseKanbanPeriod(params), { unit: "week", offset: -1 });
  assert.deepEqual(parseProjectFilter(params).stages, ["proposal"]);
  assert.notEqual(KANBAN_PERIOD_STORAGE, "rp-crm-period:projects");
  assert.equal(kanbanPeriodQuery({ unit: "month", offset: 1 }), "view=kanban&kanbanUnit=month&kanbanOffset=1");
  assert.deepEqual(storedKanbanPeriod("year:-2"), { unit: "year", offset: -2 });
  assert.deepEqual(parseKanbanPeriod(new URLSearchParams("kanbanUnit=year&kanbanOffset=-1")), { unit: "year", offset: -1 });
  assert.deepEqual(parseKanbanPeriod(new URLSearchParams("kanbanUnit=quarter&kanbanOffset=-1")), { unit: "all", offset: 0 });
  assert.deepEqual([...KANBAN_PERIOD_UNITS], PROJECT_PERIOD_UNITS.map((item) => item.id), "the board has the standard units");
  assert.deepEqual(storedKanbanPeriod("all:19"), { unit: "all", offset: 0 });
  params.set("kanbanUnit", "all");
  assert.deepEqual(parseKanbanPeriod(params), { unit: "all", offset: 0 });
});

test("kanban period filters complete columns, counts all matching dates once and recomputes money", () => {
  const source = board();
  const install = source.columns[2];
  install.cards = Array.from({ length: 30 }, (_, i) => card("old-" + i, { createdAt: "2026-11-10" }));
  install.cards.push(card("scheduled", { createdAt: "2026-11-11", measurementAt: "2026-12-24", installationAt: "2026-12-24", sum: 250 }));
  const day = applyProjectBoardFilter(source, { ...EMPTY_PROJECT_FILTER, unit: "day" }, now);
  assert.deepEqual(day.columns.map(col => [col.id, col.count, col.sum]), [
    ["measure", 1, 10], ["proposal", 0, 0], ["install", 1, 250], ["done", 1, 10],
  ]);
  assert.equal(day.filter.periodCounts.day, 3);
  const all = applyProjectBoardFilter(source, EMPTY_PROJECT_FILTER, now);
  assert.equal(all.columns[2].count, 31);
  assert.equal(all.columns[2].sum, 550);
});

test("the year and every day of a long install find the project once", () => {
  const source = board();
  source.columns[2].cards = [card("long", { createdAt: "2025-11-11", installationAt: "2026-12-22T18:00:00", installDays: ["2026-12-22T18:00:00", "2026-12-23T18:00:00", "2026-12-24T18:00:00"], sum: 250 })];
  const at = (unit: "day" | "year", offset: number) => applyProjectBoardFilter(source, { ...EMPTY_PROJECT_FILTER, unit, offset }, now).columns[2];
  assert.deepEqual([0, -1, -2, -3].map((offset) => at("day", offset).count), [1, 1, 1, 0]);
  assert.deepEqual([0, -1, -2].map((offset) => at("year", offset).count), [1, 1, 0]);
  assert.equal(at("year", 0).sum, 250);
});

test("the Los Angeles day starts at local midnight, not the UTC day boundary", () => {
  const previous = process.env.TZ;
  process.env.TZ = "America/Los_Angeles";
  try {
    const source = board();
    const lead = source.columns[0];
    lead.cards = [
      card("before-midnight", { createdAt: "2026-12-24T07:59:59Z" }),
      card("at-midnight", { createdAt: "2026-12-24T08:00:00Z" }),
      card("late-local", { createdAt: "2026-12-25T07:59:59Z" }),
      card("tomorrow", { createdAt: "2026-12-25T08:00:00Z" }),
    ];
    const day = applyProjectBoardFilter(source, { ...EMPTY_PROJECT_FILTER, unit: "day" }, new Date("2026-12-24T18:00:00Z"));
    assert.deepEqual(day.columns[0].cards.map((item) => item.id), ["at-midnight", "late-local"]);
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});
