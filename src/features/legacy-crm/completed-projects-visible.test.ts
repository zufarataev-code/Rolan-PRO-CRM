import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-25 04:28 LA: «куда делись мои проекты, которые мы с тобой вносили, где они».
// «Выполненные проекты» opened on the previous month (November), so the December projects he entered
// were not on screen, and Zakaz #900, whose completion date was saved broken («T12:00:00.000Z»),
// fell out of every month. Nothing was deleted: the list hid them.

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

// The three projects from the owner's message, with the dates the CRM holds for them.
const ali = { id: "o6q5q1u59", number: "R-261216-465", clientId: "ali", status: "completed", installationAt: "2026-12-14T20:00:00.000Z", createdAt: "2026-12-16T18:00:00.000Z", total: 900 };
const aura = { id: "omxplywcv", number: "R-261216-466", clientId: "aura", status: "completed", installationAt: "2026-12-15T20:00:00.000Z", createdAt: "2026-12-16T18:10:00.000Z", total: 1200 };
const z900 = { id: "oyli2mys7", number: "Zakaz #900", clientId: "z900", status: "completed", installationDoneAt: "T12:00:00.000Z", installationAt: "2026-11-16T16:00:00.000Z", createdAt: "2026-11-10T16:00:00.000Z", total: 700 };
const nov = { id: "onov", number: "Zakaz #880", clientId: "nov", status: "completed", installationDoneAt: "2026-11-05T20:00:00.000Z", createdAt: "2026-11-01T16:00:00.000Z", total: 500 };
const live = { id: "olive", number: "R-261224-500", clientId: "live", status: "proposal_sent", createdAt: "2026-12-24T16:00:00.000Z", total: 0 };

test("a completed project with a broken completion date still lands in its month", () => {
  const { ctx } = sandbox([ali, aura, z900, nov, live]);
  const november = ctx.quickEntryOrders("2026-11").map((o: any) => o.number);
  assert.ok(november.includes("Zakaz #900"), "Zakaz #900 counts on its install date, 16 Nov");
  assert.deepEqual(november, ["Zakaz #900", "Zakaz #880"]);
  assert.deepEqual(ctx.quickEntryOrders("2026-12").map((o: any) => o.number), ["R-261216-466", "R-261216-465"]);
  assert.equal(ctx.quickEntryDoneAt(z900).toISOString(), "2026-11-16T16:00:00.000Z");
});

test("«all» lists every completed project, newest first, and never an open one", () => {
  const { ctx } = sandbox([nov, live, z900, ali, aura]);
  assert.deepEqual(ctx.quickEntryOrders("all").map((o: any) => o.number), ["R-261216-466", "R-261216-465", "Zakaz #900", "Zakaz #880"]);
});

test("the statistics count the project with the broken date too", () => {
  const { ctx } = sandbox([ali, aura, z900, nov]);
  const ids = ctx.historyStatsOrders(new Date(2026, 10, 1), new Date(2026, 10, 30, 23, 59, 59, 999)).map((o: any) => o.id);
  assert.deepEqual(ids.sort(), ["onov", "oyli2mys7"]);
});

test("«Выполненные проекты» opens on all completed projects, December on top", () => {
  const { ctx } = sandbox([ali, aura, z900, nov, live]);
  const html = ctx.renderQuickEntry();
  assert.match(html, /data-hist-list-month="all"/);
  assert.match(html, /Все выполненные · 4 проекта/);
  for (const name of ["Client ali", "Client aura", "Client z900", "Client nov"]) assert.ok(html.includes(name), `${name} is on screen`);
  assert.ok(html.indexOf("Client aura") < html.indexOf("Client nov"), "December comes before November");
  assert.ok(!html.includes("Client live"), "a project still in work is not listed as completed");
  assert.ok(!html.includes("Invalid Date"), "the broken date shows the install day instead");
  assert.match(html, /<option value="2026-12" >Декабрь 2026 · 2<\/option>/);
  assert.match(html, /<option value="2026-11" >Ноябрь 2026 · 2<\/option>/);
  assert.match(html, /<stats month="2026-12">/, "the statistics show the current month");
});

test("the month picker of the list no longer moves the old analytics month", () => {
  const { ctx, renders } = sandbox([ali, aura, z900, nov]);
  const analytics = ctx.quickEntryState().month;
  assert.equal(analytics, "2026-11");
  ctx.historySetListMonth("2026-11");
  assert.equal(renders(), 1);
  assert.equal(ctx.quickEntryState().listMonth, "2026-11");
  assert.equal(ctx.quickEntryState().month, analytics);
  const html = ctx.renderQuickEntry();
  assert.match(html, /Ноябрь 2026 · 2 проекта/);
  assert.ok(!html.includes("Client ali"));
  ctx.historySetListMonth("<script>");
  assert.equal(ctx.quickEntryState().listMonth, "all", "an unknown value falls back to all projects");
});
