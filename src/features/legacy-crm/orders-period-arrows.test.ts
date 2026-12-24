import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-11-28: ◀ ▶ step the projects' day/week/month/year; typing in search keeps focus.
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const ctx: Record<string, any> = {};
vm.createContext(ctx);
const fn = (name: string) => { const a = html.indexOf(`function ${name}(`); return html.slice(a, html.indexOf("\n}\n", a) + 3); };
vm.runInContext(fn("dateInputValue") + fn("ordersPeriodShifted"), ctx);

test("the arrows move by a day, a week, a whole month or a year", () => {
  assert.deepEqual({ ...ctx.ordersPeriodShifted("day", "2026-11-28", "2026-11-28", -2) }, { from: "2026-11-26", to: "2026-11-26" });
  assert.deepEqual({ ...ctx.ordersPeriodShifted("week", "2026-11-23", "2026-11-29", 1) }, { from: "2026-11-30", to: "2026-12-06" });
  assert.deepEqual({ ...ctx.ordersPeriodShifted("month", "2026-11-01", "2026-11-30", -9) }, { from: "2026-02-01", to: "2026-02-28" });
  assert.deepEqual({ ...ctx.ordersPeriodShifted("year", "2026-01-01", "2026-12-31", 1) }, { from: "2027-01-01", to: "2027-12-31" });
});

test("the toggle carries the arrows; the search field keeps focus while typing", () => {
  assert.match(html, /onclick="shiftOrdersPeriod\(-1\)">◀<\/button>/);
  assert.match(html, /onclick="shiftOrdersPeriod\(1\)">▶<\/button>/);
  assert.match(html, /<input id="orders-search" placeholder="Номер, клиент, телефон…"/);
  assert.match(html, /focusPlaceholder: active && !active\.id && active\.tagName === 'INPUT'/);
});
