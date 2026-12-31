import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-25 04:28 LA: «куда делись мои проекты, которые мы с тобой вносили, где они».
// «Выполненные проекты» opened on the previous month, so December projects were not on screen, and a
// project whose completion date was saved broken («T12:00:00.000Z») fell out of every month.
// Nothing was deleted: the list hid them. All records below are invented test data.

const stages = readFileSync("private/legacy/production-stages.js", "utf8");

function fn(name: string) {
  const start = stages.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} is in production-stages.js`);
  let depth = 0;
  for (let i = stages.indexOf("{", stages.indexOf(")", start)); i < stages.length; i++) {
    if (stages[i] === "{") depth++;
    else if (stages[i] === "}" && --depth === 0) return stages.slice(start, i + 1);
  }
  throw new Error(`${name} has no end`);
}

const DONE = ["installation_done", "act_signed", "payment_received", "completed", "review_received"];

function sandbox(orders: any[], now = new Date(2026, 11, 24, 20, 0, 0)) {
  const RealDate = Date;
  class FixedDate extends RealDate {
    constructor(...args: any[]) {
      if (args.length) super(...(args as [any]));
      else super(now.getTime());
    }
    static now() { return now.getTime(); }
  }
  let renders = 0;
  const ctx: any = vm.createContext({
    Date: FixedDate,
    db: { orders, clients: [] },
    state: {},
    console,
    render: () => { renders++; },
    quickEntryDefaultForm: () => ({}),
    quickEntryCanUse: () => true,
    currentUser: () => ({ id: "u_o1", role: "owner" }),
    orderUserCanSeeMoney: () => true,
    getOrder: (id: string) => orders.find((o) => o.id === id),
    getClient: (id: string) => ({ id, name: `Client ${id}` }),
    quickEntryDraftOrders: () => [],
    projectHistoricalEntryLines: () => [],
    projectQuickDateRange: () => ({ startDate: "", endDate: "" }),
    orderServiceSummaryLabel: () => "",
    fmtDate: (value: any) => {
      const d = new RealDate(value);
      return Number.isNaN(d.getTime()) ? "Invalid Date" : d.toISOString().slice(0, 10);
    },
    fmtMoney: (n: number) => `$${n}`,
    orderRevenue: (o: any) => Number(o.total) || 0,
    orderDebt: (o: any) => Math.max(0, (Number(o.total) || 0) - (Number(o.paid) || 0)),
    academyEsc: (value: unknown) => String(value ?? ""),
    projectPlural: (n: number, one: string, few: string, many: string) => (n === 1 ? one : n > 1 && n < 5 ? few : many),
    historySearchPanelHtml: () => "",
    historyStatsHtml: (month: string) => `<stats month="${month}">`,
    renderHistoryEntryCard: () => "",
    historyStatsDone: () => new Set(DONE),
  });
  vm.runInContext(
    [
      "quickEntryMonthKey",
      "quickEntryMonthRange",
      "quickEntryMonthLabel",
      "quickEntryState",
      "quickEntryDoneAt",
      "quickEntryOrders",
      "historyListMonth",
      "historySetListMonth",
      "historyStatsOrders",
      "renderQuickEntry",
    ].map(fn).join("\n"),
    ctx,
  );
  return { ctx, renders: () => renders };
}

// Invented projects with the same shapes: two December installs, one broken completion date, one November.
const dec1 = { id: "t_dec1", number: "T-0001", clientId: "dec1", status: "completed", installationAt: "2026-12-03T20:00:00.000Z", createdAt: "2026-12-05T18:00:00.000Z", total: 900 };
const dec2 = { id: "t_dec2", number: "T-0002", clientId: "dec2", status: "completed", installationAt: "2026-12-04T20:00:00.000Z", createdAt: "2026-12-05T18:10:00.000Z", total: 1200 };
const broken = { id: "t_broken", number: "T-0003", clientId: "broken", status: "completed", installationDoneAt: "T12:00:00.000Z", installationAt: "2026-11-18T16:00:00.000Z", createdAt: "2026-11-10T16:00:00.000Z", total: 700 };
const nov = { id: "t_nov", number: "T-0004", clientId: "nov", status: "completed", installationDoneAt: "2026-11-05T20:00:00.000Z", createdAt: "2026-11-01T16:00:00.000Z", total: 500 };
const live = { id: "t_live", number: "T-0005", clientId: "live", status: "proposal_sent", createdAt: "2026-12-20T16:00:00.000Z", total: 0 };

test("a completed project with a broken completion date still lands in its month", () => {
  const { ctx } = sandbox([dec1, dec2, broken, nov, live]);
  const november = ctx.quickEntryOrders("2026-11").map((o: any) => o.number);
  assert.ok(november.includes("T-0003"), "the broken date counts on its install date, 18 Nov");
  assert.deepEqual(november, ["T-0003", "T-0004"]);
  assert.deepEqual(ctx.quickEntryOrders("2026-12").map((o: any) => o.number), ["T-0002", "T-0001"]);
  assert.equal(ctx.quickEntryDoneAt(broken).toISOString(), "2026-11-18T16:00:00.000Z");
});

test("«all» lists every completed project, newest first, and never an open one", () => {
  const { ctx } = sandbox([nov, live, broken, dec1, dec2]);
  assert.deepEqual(ctx.quickEntryOrders("all").map((o: any) => o.number), ["T-0002", "T-0001", "T-0003", "T-0004"]);
});

test("the statistics count the project with the broken date too", () => {
  const { ctx } = sandbox([dec1, dec2, broken, nov]);
  const ids = ctx.historyStatsOrders(new Date(2026, 10, 1), new Date(2026, 10, 30, 23, 59, 59, 999)).map((o: any) => o.id);
  assert.deepEqual(ids.sort(), ["t_broken", "t_nov"]);
});

test("«Выполненные проекты» opens on all completed projects, December on top", () => {
  const { ctx } = sandbox([dec1, dec2, broken, nov, live]);
  const html = ctx.renderQuickEntry();
  assert.match(html, /data-hist-list-month="all"/);
  assert.match(html, /Все выполненные · 4 проекта/);
  for (const name of ["Client dec1", "Client dec2", "Client broken", "Client nov"]) assert.ok(html.includes(name), `${name} is on screen`);
  assert.ok(html.indexOf("Client dec2") < html.indexOf("Client nov"), "December comes before November");
  assert.ok(!html.includes("Client live"), "a project still in work is not listed as completed");
  assert.ok(!html.includes("Invalid Date"), "the broken date shows the install day instead");
  assert.match(html, /<option value="2026-12" >Декабрь 2026 · 2<\/option>/);
  assert.match(html, /<option value="2026-11" >Ноябрь 2026 · 2<\/option>/);
  assert.match(html, /<stats month="2026-12">/, "the statistics show the current month");
});

test("the month picker of the list no longer moves the old analytics month", () => {
  const { ctx, renders } = sandbox([dec1, dec2, broken, nov]);
  const analytics = ctx.quickEntryState().month;
  assert.equal(analytics, "2026-11");
  ctx.historySetListMonth("2026-11");
  assert.equal(renders(), 1);
  assert.equal(ctx.quickEntryState().listMonth, "2026-11");
  assert.equal(ctx.quickEntryState().month, analytics);
  const html = ctx.renderQuickEntry();
  assert.match(html, /Ноябрь 2026 · 2 проекта/);
  assert.ok(!html.includes("Client dec1"));
  ctx.historySetListMonth("<script>");
  assert.equal(ctx.quickEntryState().listMonth, "all", "an unknown value falls back to all projects");
});

test("the «выполнен» tag stays readable on the dark emerald list", () => {
  const glass = readFileSync("src/features/legacy-crm/living-glass.ts", "utf8");
  assert.match(glass, /\$\{EMERALD\} \.hist-list-tag:not\(\.draft, \.costs\) \{\n  color: #d7f3e8 !important;/);
  assert.match(glass, /\$\{EMERALD\} \.hist-stat-svc :is\(b, span\) \{\n  color: #d7f3e8 !important;/, "the per-service statistics rows are light on the dark card");
});
