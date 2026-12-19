import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-18 (call): «открываю проекты, фильтр — выбрал замеры, этих замеров не видно. Они отображаются
// только в календаре». Chang and Jenny were measured that morning (status «Замер выполнен»), and the filter
// «Замер назначен» matched one exact status.
const html = readFileSync(join(process.cwd(), "private/legacy/rolanpro-crm-cloud.html"), "utf8");

function body(name: string) {
  const start = html.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  let depth = 0;
  for (let i = html.indexOf(") {", start) + 2; i < html.length; i++) {
    if (html[i] === "{") depth++;
    if (html[i] === "}" && --depth === 0) return html.slice(start, i + 1);
  }
  throw new Error(name);
}

function constLine(name: string) {
  const match = new RegExp(`const ${name} = [^\\n]+`).exec(html);
  assert.ok(match, name);
  return match[0];
}

type Order = { id: string; status: string; createdAt?: string; measurementAt?: string; installationAt?: string };
type Filter = (o: Order, filter: string, from: string, to: string) => boolean;

const context = vm.createContext({});
vm.runInContext(
  [constLine("ORDERS_MEASURE_FILTER"), constLine("ORDERS_MEASURE_STEP"), body("ordersStatusFilterValue"), body("ordersPeriodDay"), body("orderInOrdersPeriod"), body("orderMatchesOrdersStatusFilter"), "globalThis.match = orderMatchesOrdersStatusFilter;"].join("\n"),
  context,
);
const match = (context as unknown as { match: Filter }).match;

// Times are written in the test machine's own zone, as the browser reads its own days.
const local = (day: number, hour: number) => new Date(2026, 11, day, hour).toISOString();
const orders: Order[] = [
  { id: "chang-measured-today", status: "measurement_done", createdAt: local(18, 6), measurementAt: local(18, 9) },
  { id: "jenny-measured-today", status: "measurement_done", createdAt: local(18, 6), measurementAt: local(18, 10) },
  { id: "booked-today", status: "measurement_scheduled", createdAt: local(15, 9), measurementAt: local(18, 15) },
  { id: "booked-tomorrow", status: "measurement_scheduled", createdAt: local(18, 8), measurementAt: local(19, 10) },
  { id: "measured-today-kp-sent", status: "proposal_sent", createdAt: local(10, 9), measurementAt: local(18, 11) },
  { id: "booked-at-consultation", status: "consultation_scheduled", createdAt: local(12, 9), measurementAt: local(22, 10) },
  { id: "old-kp", status: "proposal_sent", createdAt: local(1, 9), measurementAt: local(3, 10) },
  { id: "new-lead-today", status: "new", createdAt: local(18, 7) },
];
const shown = (filter: string, from = "", to = "") => orders.filter((o) => match(o, filter, from, to)).map((o) => o.id);

test("«Замеры» for today shows every measurement of the day, done ones included, as the calendar does", () => {
  assert.deepEqual(shown("measurements", "2026-12-18", "2026-12-18"), ["chang-measured-today", "jenny-measured-today", "booked-today", "measured-today-kp-sent"]);
});

test("«Замеры» with no period shows the whole measurement stage and measurements booked before it", () => {
  assert.deepEqual(shown("measurements"), ["chang-measured-today", "jenny-measured-today", "booked-today", "booked-tomorrow", "booked-at-consultation"]);
});

test("a remembered «Замер назначен» or «Замер выполнен» choice reads as «Замеры»", () => {
  assert.deepEqual(shown("measurement_scheduled", "2026-12-18", "2026-12-18"), shown("measurements", "2026-12-18", "2026-12-18"));
  assert.deepEqual(shown("measurement_done"), shown("measurements"));
});

test("other statuses still match exactly", () => {
  assert.deepEqual(shown("proposal_sent"), ["measured-today-kp-sent", "old-kp"]);
  assert.deepEqual(shown(""), orders.map((o) => o.id));
});

test("the project list uses the filter and offers one «Замеры» choice instead of two exact statuses", () => {
  const render = body("renderOrders");
  assert.match(render, /orderMatchesOrdersStatusFilter\(o, state\.statusFilter, state\.dateFrom, state\.dateTo\)/);
  assert.doesNotMatch(render, /o\.status !== state\.statusFilter/);
  assert.match(render, /Замеры \(назначенные и сделанные\)/);
  assert.match(render, /s\.key !== 'measurement_done'/);
});
