import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { cleanTravelCompensation, prepareServiceSolutions, serviceSolutionsForViewer } from "./service-solutions";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");

function load(name: string) {
  const start = stages.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  const next = stages.indexOf("\nfunction ", start + 1);
  return stages.slice(start, next < 0 ? stages.length : next);
}

function sandbox(orders: Record<string, unknown>[], role = "owner") {
  const context = vm.createContext({
    db: { orders, users: [{ id: "a", name: "Installer A", role: "installer" }, { id: "b", name: "Installer B", role: "installer" }] },
    currentUser: () => ({ id: role === "owner" ? "owner" : "a", role }),
    getUser: (id: string) => (["a", "b"].includes(id) ? { id, name: `Installer ${id.toUpperCase()}` } : null),
    getOrder: (id: string) => orders.find(o => o.id === id) || null,
    save: () => {}, render: () => {},
    academyEsc: (value: unknown) => String(value ?? ""),
    fmtMoney: (value: number) => `$${Number(value).toFixed(2)}`,
    fmtDate: (value: string) => String(value).slice(0, 10),
  });
  vm.runInContext(["projectTravelCompensationMap", "projectTravelCompensation", "projectTravelCompensationDate", "projectTravelCompensationCounts",
    "projectTravelCompensationItems", "projectSetTravelCompensation", "projectTravelCompensationHtml"].map(load).join("\n"), context);
  return context;
}

test("the road compensation is its own payroll line in the week of the installation", () => {
  const orders = [{ id: "o1", number: "R-1", installationDoneAt: "2026-12-14T20:00:00Z", travelCompensation: { a: 100, b: 120 } }];
  const context = sandbox(orders);
  const items = context.projectTravelCompensationItems({ id: "a" }, new Date("2026-12-14T08:00:00Z"), new Date("2026-12-21T07:59:59Z"));
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, "travel_comp");
  assert.equal(items[0].label, "Компенсация за дорогу");
  assert.equal(items[0].amount, 100);
  assert.equal(items[0].accrualId, "travelcomp:o1:a");
  assert.equal(context.projectTravelCompensationItems({ id: "a" }, new Date("2026-12-21T08:00:00Z"), new Date("2026-12-28T07:59:59Z")).length, 0);
});

test("a draft or a project without an installation date accrues no road compensation", () => {
  const orders = [
    { id: "o1", quickEntryDraft: true, installationDoneAt: "2026-12-14T20:00:00Z", travelCompensation: { a: 100 } },
    { id: "o2", travelCompensation: { a: 100 } },
  ];
  const items = sandbox(orders).projectTravelCompensationItems({ id: "a" }, new Date("2026-01-01"), new Date("2027-01-01"));
  assert.equal(items.length, 0);
});

test("only the owner types the sum; an installer sees only their own", () => {
  const orders: Record<string, any>[] = [{ id: "o1", installationDoneAt: "2026-12-14T20:00:00Z" }];
  const owner = sandbox(orders);
  owner.projectSetTravelCompensation("o1", "a", "100");
  owner.projectSetTravelCompensation("o1", "b", "120");
  assert.equal(JSON.stringify(orders[0].travelCompensation), JSON.stringify({ a: 100, b: 120 }));
  assert.match(owner.projectTravelCompensationHtml(orders[0], ["a", "b"]), /Installer B, \$<input/);
  owner.projectSetTravelCompensation("o1", "b", "");
  assert.equal(JSON.stringify(orders[0].travelCompensation), JSON.stringify({ a: 100 }));
  const installer = sandbox(orders, "installer");
  installer.projectSetTravelCompensation("o1", "a", "999");
  assert.equal(orders[0].travelCompensation.a, 100);
  const html = installer.projectTravelCompensationHtml(orders[0], ["a", "b"]);
  assert.match(html, /\$100\.00/);
  assert.doesNotMatch(html, /<input|Installer B/);
});

test("the server keeps the road compensation the owner's and shows an installer only their own", () => {
  assert.equal(JSON.stringify(cleanTravelCompensation({ a: "100.456", b: -5, c: "x", d: 1e9 })), JSON.stringify({ a: 100.46 }));
  assert.equal(cleanTravelCompensation([1]), null);
  const current = { settings: { catalog: [], serviceOfferings: [] }, users: [], orders: [{ id: "o1", serviceType: "solar_film", extraServices: [], travelCompensation: { a: 100, b: 120 } }] };
  const viewed: any = serviceSolutionsForViewer(current, false, ["a"]);
  assert.equal(JSON.stringify(viewed.orders[0].travelCompensation), JSON.stringify({ a: 100 }));
  viewed.orders[0].travelCompensation = { a: 999 };
  assert.equal(prepareServiceSolutions(current, viewed, false), null);
  assert.equal(JSON.stringify(viewed.orders[0].travelCompensation), JSON.stringify({ a: 100, b: 120 }));
  const ownerSave: any = structuredClone(current);
  ownerSave.orders[0].travelCompensation = { a: "150", b: 0 };
  assert.equal(prepareServiceSolutions(current, ownerSave, true), null);
  assert.equal(JSON.stringify(ownerSave.orders[0].travelCompensation), JSON.stringify({ a: 150 }));
});

test("payroll, the cabinet and the project profit show the road compensation", () => {
  assert.match(load("payrollAddExtras"), /projectTravelCompensationItems\(user, startDate, endDate\)/);
  assert.match(load("payrollWeekStatementHtml"), /item\.kind === 'travel_comp' \? 'Компенсация за дорогу'/);
  assert.match(load("renderInstallerPayExtras"), /data-installer-travel-compensation/);
  assert.match(load("historyEconomics"), /gross - managerPay - road/);
  assert.match(load("installTravelHtml"), /data-travel-compensation-line/);
});

test("a broken installation date falls back to the act date", () => {
  // Codex review on #914: a legacy «T12:00:00.000Z» must not hide the road payment from every week.
  const orders = [{ id: "o1", number: "R-1", installationDoneAt: "T12:00:00.000Z", actSignedAt: "2026-12-15T20:00:00Z", travelCompensation: { a: 100 } }];
  const items = sandbox(orders).projectTravelCompensationItems({ id: "a" }, new Date("2026-12-14T08:00:00Z"), new Date("2026-12-21T07:59:59Z"));
  assert.equal(items.length, 1);
  assert.equal(items[0].amount, 100);
});

test("the project's cost and margin everywhere include the road compensation", () => {
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  const start = html.indexOf("function orderPSS(");
  const source = html.slice(start, html.indexOf("\n}\n", start) + 3);
  const context = vm.createContext({
    db: { settings: { pricingDefaults: {} } },
    orderRevenue: () => 1000, orderFilmCost: () => 100, orderInstallerPayout: () => 200, orderGasExpense: () => 0,
    getUser: () => null, orderConsumablesExpense: () => 0, orderRentExpense: () => 0, orderExtraServicesCost: () => 0,
    orderManualExpensesTotal: () => 0, orderAdAllocation: () => 0,
  });
  vm.runInContext([source, load("projectTravelCompensationMap"), load("projectTravelCompensation")].join("\n"), context);
  const pss = context.orderPSS({ travelCompensation: { a: 100, b: 120 } });
  assert.equal(pss.travelCompensation, 220);
  assert.equal(pss.total, 520);
  assert.equal(context.orderPSS({}).total, 300, "no road compensation, no change");
});
