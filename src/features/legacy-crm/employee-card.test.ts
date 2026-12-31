import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function fn(name: string) {
  const start = stages.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  return stages.slice(start, stages.indexOf("\n}\n", start) + 3);
}

// Owner, 2026-12-03: «открывать по каждому сотруднику карточку: в разрезе месяца, недели и года зарплату,
// где и сколько часов он отработал, сколько миль проезжал, сколько объектов сделал, сколько и какой плёнки поклеил».
function load(user: Record<string, unknown>, orders: Array<Record<string, unknown>>, accrued = 0, paid = 0) {
  const body = ["employeeCardRange", "employeeLineFilms", "employeeLineDates", "payrollEmployeePaymentEvidence", "payrollEmployeeAccrualEvidence", "employeeWorkStats", "employeeCardWeeks", "payrollWeekMonday"].map(fn).join("\n");
  const factory = new Function(
    "db", "projectLines", "getCatalogItem", "catalogLabel", "windowActualAreaSqft", "projectQuickDateValue", "getClient", "orderAddress", "orderRevenue", "calcUserPayoutForPeriod", "payrollPaidForPeriod",
    `${body}; return { employeeCardRange, employeeWorkStats };`,
  );
  return factory(
    { orders },
    (o: { lines: unknown[] }) => o.lines || [],
    (id: string) => (id ? { id } : null),
    (c: { id: string }) => c.id,
    (win: { sqft: number }) => win.sqft,
    (value: string) => (value ? String(value).slice(0, 10) : ""),
    () => ({ name: "Client" }),
    () => "1 Main St",
    (o: { revenue?: number }) => o.revenue || 0,
    () => ({ total: accrued, breakdown: [] }),
    () => paid,
  ) as {
    employeeCardRange: (mode: string, shift: number, today: Date) => { start: Date; end: Date };
    employeeWorkStats: (u: unknown, s: Date, e: Date, orders: unknown[]) => Record<string, any>;
  };
}

test("the period is a week, a month or a year, and moves by its own length", () => {
  const api = load({ id: "u1" }, []);
  const today = new Date(2026, 11, 3, 17, 0, 0); // Thursday
  const week = api.employeeCardRange("week", 0, today);
  assert.equal(week.start.getDate(), 30); assert.equal(week.start.getMonth(), 10); assert.equal(week.end.getDate(), 6);
  const month = api.employeeCardRange("month", -1, today);
  assert.equal(month.start.getMonth(), 10); assert.equal(month.start.getDate(), 1); assert.equal(month.end.getDate(), 30);
  const year = api.employeeCardRange("year", 0, today);
  assert.equal(year.start.getMonth(), 0); assert.equal(year.start.getDate(), 1);
  assert.equal(year.end.getMonth(), 11); assert.equal(year.end.getDate(), 3, "this year counts to today: the days ahead are not earned yet");
  const before = api.employeeCardRange("year", -1, today);
  assert.equal(before.start.getFullYear(), 2025); assert.equal(before.start.getMonth(), 0); assert.equal(before.end.getMonth(), 11); assert.equal(before.end.getDate(), 31);
  const day = api.employeeCardRange("day", -3, today);
  assert.equal(day.start.getDate(), 30); assert.equal(day.end.getDate(), 30); assert.equal(day.end.getHours(), 23);
});

test("objects, film by kind, miles and hours are read from the projects the employee worked on", () => {
  const user = { id: "u1" };
  const orders = [
    { id: "o1", number: "R-1", clientId: "c", distanceKm: 16.09, laborHours: { u1: 6 }, lines: [
      { kind: "quick", unit: "sqft", qty: 300, installerIds: ["u1", "u2"], sources: [{ catalogId: "SP-35", unit: "sqft", startDate: "2026-11-10", endDate: "2026-11-11" }] },
    ] },
    { id: "o2", number: "R-2", clientId: "c", travel: { miles: 20 }, lines: [
      { kind: "windows", unit: "sqft", qty: 100, installerIds: ["u1"], installationAt: "2026-11-20T18:00:00.000Z", sources: [], windows: [{ catalogId: "Saf-8", sqft: 60 }, { catalogId: "SP-35", sqft: 40 }] },
    ] },
    { id: "o3", number: "R-3", clientId: "c", lines: [
      { kind: "quick", unit: "sqft", qty: 500, installerIds: ["u2"], sources: [{ catalogId: "SP-35", unit: "sqft", endDate: "2026-11-12" }] },
    ] },
    { id: "o4", number: "R-4", clientId: "c", distanceKm: 16.09, lines: [
      { kind: "quick", unit: "sqft", qty: 80, installerIds: ["u1"], sources: [{ catalogId: "SP-35", unit: "sqft", endDate: "2026-10-30" }] },
    ] },
  ];
  const api = load(user, orders, 900, 400);
  const s = api.employeeWorkStats(user, new Date(2026, 10, 1), new Date(2026, 10, 30, 23, 59, 59), orders);
  assert.equal(s.installs, 2, "someone else's object and last month's object are not his");
  assert.equal(Math.round(s.sqft), 250, "300 shared by a crew of two + 100 alone");
  assert.equal(Math.round(s.films["SP-35"]), 190);
  assert.equal(Math.round(s.films["Saf-8"]), 60);
  // Owner, 2026-12-03: «пробег на каждый объект … в одну сторону от офиса».
  assert.equal(Math.round(s.miles), 40, "10 mi × two days + 20 mi × one day, one way");
  assert.equal(s.hours, 6);
  assert.equal(s.hoursMissing, 1, "the object without hours is named, not counted as zero hours");
  assert.equal(s.workDays, 3);
  assert.equal(s.accrued, 900); assert.equal(s.paid, 400);
  // Week by week, Monday to Sunday, clipped to the month: Nov 2026 starts on a Sunday.
  assert.equal(s.weeks.length, 6);
  assert.equal(s.weeks[0].from.getDate(), 1);
  assert.equal(s.weeks[0].to.getDate(), 1);
  assert.equal(s.weeks[5].to.getDate(), 30);
  assert.equal(Math.round(s.weeks.reduce((sum: number, w: any) => sum + w.sqft, 0)), 250, "the weeks add up to the month");
  assert.equal(Math.round(s.weeks.reduce((sum: number, w: any) => sum + w.miles, 0)), 40);
});

test("the owner opens the card from payroll for every employee, and hours are entered in the entry card", () => {
  assert.match(html, /\.filter\(p => viewer\?\.role === 'owner' \|\| p\.server \|\| p\.total > 0 \|\| p\.breakdown\.length > 0\)/);
  assert.match(html, /data-employee-card-open onclick="openEmployeeCard\('\$\{p\.user\.id\}','payroll',0\)">📊 Карточка/);
  const card = fn("openEmployeeCard");
  assert.match(card, /currentUser\(\)\?\.role !== 'owner'\) return alert/);
  assert.match(card, /crmPeriodBar\('employee-card', \{[^}]*call: 'openEmployeeCardPeriod'/);
  // A browser outside Los Angeles must show the week that «Зарплата» shows, in the card and in its PDF.
  assert.match(card, /payrollPeriodBounds\(period\.unit, period\.offset\)/);
  assert.match(card, /now: payrollLaToday\(\)/);
  assert.match(fn("employeeCardPdf"), /payrollPeriodBounds\(view\.mode, view\.shift\)/);
  for (const label of ["Начислено", "Объектов", "Поклеено", "Миль", "Часов на объектах", "Какая плёнка", "Где работал", "За что начислено", "По неделям", "Хронология выплат", "в одну сторону", "📄 PDF", "🎁 Бонус"]) assert.ok(card.includes(label), label);
  // Owner, 2026-12-03: «выгрузка PDF (владельцу и сотруднику)».
  const pdf = fn("employeeCardPdf");
  assert.match(pdf, /rpOpenPrintableDocument\(/);
  for (const label of ["По неделям", "Где работал", "Мили (в одну сторону)", "За что начислено", "Хронология выплат"]) assert.ok(pdf.includes(label), label);
  assert.match(fn("renderHistoryEntryCard"), /data-hist-hours[\s\S]*historySetLaborHours\('\$\{o\.id\}','\$\{id\}',this\.value\)/);
  assert.match(fn("historySetLaborHours"), /o\.laborHours\[userId\] = hours/);
});
