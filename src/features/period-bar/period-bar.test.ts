import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

process.env.TZ = "America/Los_Angeles";

import { PROJECT_PERIOD_UNITS, inProjectPeriodRange, parsePeriodChoice, projectPeriodLabel, projectPeriodRange } from "../crm-shell/project-period";
import { calendarDays, calendarPeriodLabel, shiftAnchor, todayKey } from "../crm-shell/calendar";
import { PERIOD_BAR_CSS } from "./period-bar-css";

const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const page = read("private/legacy/rolanpro-crm-cloud.html");
const slice = (from: string, to: string) => {
  const start = page.indexOf(from);
  assert.notEqual(start, -1, from);
  return page.slice(start, page.indexOf(to, start));
};

type Legacy = {
  crmPeriodRange: (unit: string, offset?: number, now?: Date) => [Date, Date] | null;
  crmPeriodLabel: (unit: string, offset?: number, now?: Date) => string;
  crmPeriodHas: (range: [Date, Date] | null, value: unknown) => boolean;
  crmPeriodParse: (saved: string | null) => { unit: string; offset: number } | null;
  crmPeriodChoice: (screen: string, fallback?: string) => { unit: string; offset: number };
  crmPeriodSet: (screen: string, unit: string, offset: number) => void;
  crmPeriodBar: (screen: string, options?: Record<string, unknown>) => string;
};
const kept = new Map<string, string>();
let renders = 0;
const legacy = vm.runInNewContext(
  `${slice("const CRM_PERIOD_UNITS", "function renderPaymentsDue()")}
  ({ crmPeriodRange, crmPeriodLabel, crmPeriodHas, crmPeriodParse, crmPeriodChoice, crmPeriodSet, crmPeriodBar })`,
  {
    Date,
    state: {},
    academyEsc: (value: unknown) => String(value).replace(/[<>&"]/g, ""),
    render: () => { renders += 1; },
    localStorage: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value) },
  },
) as Legacy;

const plain = <T,>(value: T) => JSON.parse(JSON.stringify(value)) as T;

test("the working CRM counts the same days as the new screens, every day of two years in Los Angeles", () => {
  for (let day = 0; day < 760; day += 1) {
    // Late evening in Los Angeles is already the next day in UTC.
    const now = new Date(2026, 0, 1 + day, day % 2 ? 23 : 0, 30);
    for (const { id } of PROJECT_PERIOD_UNITS) {
      for (const offset of [-13, -1, 0, 1, 5]) {
        const at = `${now.toISOString()} ${id} ${offset}`;
        assert.deepEqual(plain(legacy.crmPeriodRange(id, offset, now)), plain(projectPeriodRange(id, offset, now)), at);
        assert.equal(legacy.crmPeriodLabel(id, offset, now), projectPeriodLabel(id, offset, now), at);
      }
    }
  }
});

test("a moment is in or out of the period in both", () => {
  const now = new Date(2026, 11, 26, 9);
  const range = projectPeriodRange("day", 0, now);
  for (const value of ["2026-12-26", "2026-12-25", "2026-12-26T08:00:00.000Z", "2026-12-26T07:59:59.999Z", "2026-12-27T07:59:59.999Z", "2026-12-27T08:00:00.000Z", "", null, "нет даты"]) {
    assert.equal(legacy.crmPeriodHas(range, value), inProjectPeriodRange(value, range), String(value));
  }
});

test("both read the same saved choice", () => {
  for (const saved of ["month:-1", "all:0", "all:4", "today", "yesterday", "week", "lastweek", "month", "lastmonth", "year:900", "", "quarter", "week:x", null]) {
    const here = parsePeriodChoice(saved);
    if (saved === "week:x") continue;
    assert.deepEqual(plain(legacy.crmPeriodParse(saved)), here, String(saved));
  }
});

test("a section opens with its own period, then keeps the chosen one", () => {
  assert.deepEqual(plain(legacy.crmPeriodChoice("first", "month")), { unit: "month", offset: 0 });
  legacy.crmPeriodSet("first", "week", -2);
  assert.equal(renders, 1);
  assert.equal(kept.get("rp-crm-period:first"), "week:-2");
  assert.deepEqual(plain(legacy.crmPeriodChoice("first", "month")), { unit: "week", offset: -2 });
});

/** Tags, classes, names and drawings of a bar, without what differs by framework. */
const shape = (html: string) => [...html.matchAll(/\s(?:class|aria-label|d)="([^"]+)"|>(Сегодня)</g)].map((match) => match[1] ?? match[2]);

test("the working CRM draws the same bar as the new screens", () => {
  const bar = legacy.crmPeriodBar("proposals", { label: "По дате отправки", count: 58 });
  const component = read("src/features/crm-shell/period-bar.tsx");
  for (const part of shape(bar)) {
    if (part === "По дате отправки") continue;
    assert.ok(component.includes(part), `period-bar.tsx has no «${part}»`);
  }
  assert.deepEqual([...bar.matchAll(/aria-pressed="(?:true|false)"[^>]*>([^<]+)</g)].map((match) => match[1]), ["День", "Неделя", "Месяц", "Год", "Всё"]);
  assert.match(bar, /data-period-count>58</);
  assert.equal((bar.match(/disabled/g) ?? []).length, 2, "«Всё» has nowhere to step");
  assert.match(bar, /crmPeriodSet\('proposals','day',0\)"[^>]*>Сегодня/);
  assert.doesNotMatch(bar, /data-off/);
  legacy.crmPeriodSet("proposals", "month", -1);
  const month = legacy.crmPeriodBar("proposals");
  assert.match(month, /crmPeriodSet\('proposals','month',-2\)/);
  assert.match(month, /crmPeriodSet\('proposals','day',0\)"[^>]*>Сегодня/);
  assert.doesNotMatch(month, /disabled|data-off/);
});

test("one style text serves both", () => {
  assert.match(read("app/crm/layout.tsx"), /PERIOD_BAR_CSS/);
  assert.match(read("app/legacy-crm/route.ts"), /<style id="rp-period-bar-css">\$\{PERIOD_BAR_CSS\}<\/style>/);
  assert.doesNotMatch(PERIOD_BAR_CSS, /<|`/);
});

test("the owner's Dec 30 evening picks Dec 30 in LA, with matching label and queried days", () => {
  const now = new Date("2026-12-31T03:00:05Z");
  const day = todayKey(now);
  assert.equal(day, "2026-12-30");
  assert.deepEqual(calendarDays(day, "day"), ["2026-12-30"]);
  assert.equal(calendarPeriodLabel(day, "day", now), projectPeriodLabel("day", 0, now));
  assert.equal(calendarPeriodLabel(day, "week", now), "28 дек – 3 янв 2027");
  assert.equal(calendarPeriodLabel(day, "month", now), "Декабрь 2026");
  assert.equal(projectPeriodLabel("year", 0, now), "2026");
  assert.deepEqual(calendarDays(shiftAnchor(day, "week", 1), "week"), [
    "2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09", "2027-01-10"
  ]);
  assert.deepEqual(projectPeriodRange("day", 0, now)?.map(v=>v.toISOString()), ["2026-12-30T08:00:00.000Z", "2026-12-31T08:00:00.000Z"]);
  assert.equal(todayKey(new Date("2027-01-01T07:59:59Z")), "2026-12-31");
  assert.equal(todayKey(new Date("2027-01-01T08:00:00Z")), "2027-01-01");
});

test("day selection uses civil dates through the Los Angeles spring clock change", () => {
  const now = new Date("2027-03-14T18:00:00Z");
  assert.deepEqual(projectPeriodRange("day", 0, now)?.map(v=>v.toISOString()), ["2027-03-14T08:00:00.000Z", "2027-03-15T07:00:00.000Z"]);
  assert.deepEqual(calendarDays(todayKey(now), "day"), ["2027-03-14"]);
  assert.equal(shiftAnchor(todayKey(now), "day", 1), "2027-03-15");
});


test("the period bar square shape has a single style definition, unrelated status tiles remain unchanged", () => {
  for (const part of [".rp-period-label", ".rp-period-step", ".rp-period-today", ".rp-period-units", ".rp-period-units button", ".rp-period-range i"]) {
    const start = PERIOD_BAR_CSS.indexOf(part + " {");
    assert.ok(start >= 0);
    assert.match(PERIOD_BAR_CSS.slice(start, PERIOD_BAR_CSS.indexOf("}", start)), /border-radius: 0 !important;/, part);
  }
  assert.match(PERIOD_BAR_CSS, /\.rp-status-tiles[^{}]* button \{[^}]*border-radius: 10px/);
});
