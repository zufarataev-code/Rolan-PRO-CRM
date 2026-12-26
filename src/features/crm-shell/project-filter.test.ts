import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  applyProjectBoardFilter,
  EMPTY_PROJECT_FILTER,
  parseProjectFilter,
  projectDates,
  projectFilterActiveParts,
  projectFilterQuery,
  projectPeriodOnly,
  serializeProjectFilter,
} from "./project-filter";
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

test("yesterday keeps only the projects of that day", () => {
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

// Owner, 2026-12-26, about the board: «я также тут просил фильтр, как в календаре».
test("an installed project counts by its install days, the others by the day made and the day measured", () => {
  assert.deepEqual(projectDates(card("a", { installDays: ["2026-12-20T17:00:00Z", "2026-12-21T17:00:00Z"], measurementAt: "2026-12-10T17:00:00Z" })), ["2026-12-20T17:00:00Z", "2026-12-21T17:00:00Z"]);
  assert.deepEqual(projectDates(card("b", { installDays: [], measurementAt: "2026-12-10T17:00:00Z" })), ["2026-12-24T10:00:00", "2026-12-10T17:00:00Z"]);
  const dated = board();
  dated.columns[2].cards = [
    // Made in October, installed on two days over the turn of the month: it stands in both months, once in each.
    card("i-old", { createdAt: "2026-10-02T10:00:00", installDays: ["2026-11-30T10:00:00", "2026-12-01T10:00:00"], sum: 700 }),
    // Made this month, installed in January: not a project of December.
    card("i-next", { installDays: ["2027-01-06T10:00:00"], sum: 90 }),
  ];
  const month = (offset: number) => applyProjectBoardFilter(dated, { ...EMPTY_PROJECT_FILTER, unit: "month", offset }, now);
  const install = (offset: number) => month(offset).columns.find((column) => column.id === "install")!;
  assert.deepEqual(install(0).cards.map((item) => item.id), ["i-old"]);
  assert.deepEqual([install(0).count, install(0).sum], [1, 700]);
  assert.deepEqual(install(-1).cards.map((item) => item.id), ["i-old"]);
  assert.deepEqual(install(-2).cards, []);
  assert.deepEqual(install(1).cards.map((item) => item.id), ["i-next"]);
  assert.equal(month(0).columns.length, 4, "an empty stage keeps its column");
});

test("«Всё» shows every project, a dateless one too", () => {
  const dated = board();
  dated.columns[0].cards.push(card("no-date", { createdAt: "" }));
  const all = applyProjectBoardFilter(dated, EMPTY_PROJECT_FILTER, now);
  assert.equal(all.columns.flatMap((column) => column.cards).length, 5);
});

test("the board takes only the period: stages and tags of «Список» never hide its cards", () => {
  const chosen = parseProjectFilter(new URLSearchParams("unit=month&offset=-1&stages=install&tags=hot&bez=1"));
  assert.equal(serializeProjectFilter(projectPeriodOnly(chosen)).toString(), "unit=month&offset=-1");
  assert.equal(serializeProjectFilter(projectPeriodOnly({ ...chosen, unit: "all", offset: 0 })).toString(), "");
});

test("a filter that hides something is told in words", () => {
  const tags = [{ id: "hot", label: "Горячий" }, { id: "vip", label: "VIP" }];
  assert.deepEqual(projectFilterActiveParts(EMPTY_PROJECT_FILTER, tags), []);
  assert.deepEqual(
    projectFilterActiveParts({ unit: "month", offset: 0, stages: ["proposal"], tags: ["hot", "vip"], withoutMeasure: true }, tags, "Декабрь 2026"),
    ["Период: Декабрь 2026", "Этап: КП", "Теги: Горячий, VIP", "Закрыт без замера"],
  );
  assert.deepEqual(projectFilterActiveParts({ ...EMPTY_PROJECT_FILTER, tags: ["gone"] }, tags), ["Тег: gone"], "a deleted tag still shows, so it can be cleared");
});

test("the board and the list share one period; the calendar does not inherit it", () => {
  const projects = readFileSync("app/api/v1/crm-ui/projects/route.ts", "utf8");
  const calendar = readFileSync("app/api/v1/crm-ui/calendar/route.ts", "utf8");
  const page = readFileSync("app/crm/projects/page.tsx", "utf8");
  const cal = readFileSync("app/crm/calendar/page.tsx", "utf8");
  assert.match(projects, /applyProjectBoardFilter/);
  assert.doesNotMatch(calendar, /applyCalendarFilter/);
  assert.doesNotMatch(calendar, /parseProjectFilter/);
  assert.match(page, /ProjectFilterBar/);
  assert.match(page, /useProjectFilter/);
  assert.match(page, /<ProjectFilterBar periodOnly=\{view === "board"\}/);
  assert.match(page, /const sent = view === "list" \? filterQuery : boardQuery;/);
  assert.match(page, /enabled: ready \}/, "no unfiltered answer flashes before the saved period is read");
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
  assert.match(bar, /data-project-filter-reset/);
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
