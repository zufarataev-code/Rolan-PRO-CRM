import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function fn(name: string): string {
  const start = html.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} exists`);
  let depth = 0;
  for (let i = html.indexOf(") {", start) + 2; i < html.length; i += 1) {
    if (html[i] === "{") depth += 1;
    if (html[i] === "}") {
      depth -= 1;
      if (depth === 0) return html.slice(start, i + 1);
    }
  }
  throw new Error(`no end for ${name}`);
}

test("measurer statistics draws charts from the same period totals", () => {
  const stats = fn("renderMeasurerStats");
  assert.match(stats, /measurer-dash-kpis/);
  assert.match(stats, /measurerDonutHtml/);
  assert.match(stats, /measurerBarsHtml/);
  assert.match(stats, /measurerGaugeHtml/);
  assert.match(stats, /Сданные замеры/);
  assert.match(stats, /Замеров сдано/);
  assert.match(stats, /Открыто сейчас/);
  assert.match(html, /measurerPeriodButtonsHtml\(period\)/);
});

test("month bars group by day and a longer period groups by week", () => {
  const ctx: Record<string, unknown> = {
    localDateKey: (value: Date) => {
      const date = value instanceof Date ? value : new Date(value);
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    },
  };
  vm.createContext(ctx);
  vm.runInContext(fn("measurerStatsBuckets"), ctx);
  const rows = [
    { date: "2026-12-02T22:00:00", sqft: 10 },
    { date: "2026-12-02T23:00:00", sqft: 5 },
    { date: "2026-12-08T22:00:00", sqft: 7 },
  ];
  const days = vm.runInContext("measurerStatsBuckets(rows, 'month')", Object.assign(ctx, { rows }));
  assert.equal(days.length, 2);
  assert.equal(days[0].count, 2);
  assert.equal(days[0].sqft, 15);
  const weeks = vm.runInContext("measurerStatsBuckets(rows, 'quarter')", ctx);
  assert.equal(weeks.length, 2);
  assert.equal(weeks[0].count, 2);
});

test("the donut and the gauge name the same counts the tiles use", () => {
  const ctx: Record<string, unknown> = {
    academyEsc: (value: string) => String(value),
  };
  vm.createContext(ctx);
  vm.runInContext([fn("measurerScopeColor"), fn("measurerDonutHtml"), fn("measurerGaugeHtml")].join("\n"), ctx);
  const donut = vm.runInContext(
    `measurerDonutHtml({ solar_film: { count: 3, sqft: 85.6 }, smart_film: { count: 1, sqft: 105 } }, key => key)`,
    ctx,
  );
  assert.match(donut, /3 · 85\.6 sq ft/);
  assert.match(donut, /1 · 105\.0 sq ft/);
  const gauge = vm.runInContext("measurerGaugeHtml(83, 5, 6)", ctx);
  assert.match(gauge, /83%/);
  assert.match(gauge, /5 из 6/);
});
