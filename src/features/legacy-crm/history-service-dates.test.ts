import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const fn = (src: string, name: string) => { const a = src.indexOf(`function ${name}(`); assert.ok(a >= 0, name); return src.slice(a, src.indexOf("\n}\n", a) + 3); };

// Owner, 2026-12-18: «Не даёт сохранить, пишет: нужна начало и конец в карточке. У нас там в начале есть
// начало проекта и конец по дате, и у каждой услуги дата исполнения. Этого достаточно».
function sandbox() {
  const ctx: any = vm.createContext({
    Date, Set, Number, String, Array, Object,
    projectHistoricalEntryLines: (o: any) => o.extraServices || [],
    projectQuickRequiredSqftByCatalog: () => ({}), projectQuickRequiredSupplies: () => ({}),
    projectLineUsesFilm: () => true, projectQuickManualFilmName: () => "",
    warehouseCatalogStockStats: () => ({ availableSqft: 999, pricedSqft: 999 }), warehouseCatalogCostPerSqft: () => 1,
    ensureSupplies: () => [], orderRevenue: () => 5000,
  });
  vm.runInContext(["projectQuickDateValue", "projectQuickLineDates", "projectQuickFillLineDates", "projectQuickCompletionIssues"].map(name => fn(html, name)).join("\n"), ctx);
  return ctx;
}
const line = (extra: any = {}) => ({ id: "l1", quickProjectLine: true, serviceType: "solar_film", offeringId: "of1", catalogId: "c1", label: "Солнцезащитная", qty: 100, price: 5000, installerIds: ["i1"], startDate: "", endDate: "", ...extra });

test("a service without its own dates takes the project's start and end", () => {
  const ctx = sandbox();
  const o = { projectStartedAt: "2026-12-10T20:00:00.000Z", projectEndedAt: "2026-12-12T20:00:00.000Z", extraServices: [line()] };
  assert.deepEqual([...ctx.projectQuickCompletionIssues(o)], []);
  assert.equal(ctx.projectQuickFillLineDates(o), true);
  assert.equal(o.extraServices[0].startDate, "2026-12-10");
  assert.equal(o.extraServices[0].endDate, "2026-12-12");
});

test("a service's work date alone is enough, and it wins over the project dates", () => {
  const ctx = sandbox();
  const o = { projectStartedAt: "2026-12-01T20:00:00.000Z", extraServices: [line({ startDate: "2026-12-05" })] };
  assert.deepEqual([...ctx.projectQuickCompletionIssues(o)], []);
  ctx.projectQuickFillLineDates(o);
  assert.equal(o.extraServices[0].startDate, "2026-12-05");
  assert.equal(o.extraServices[0].endDate, "2026-12-05");
});

test("with no date anywhere the card still asks for one, in plain words", () => {
  const ctx = sandbox();
  const issues = [...ctx.projectQuickCompletionIssues({ extraServices: [line()] })];
  assert.ok(issues.includes("укажите начало и конец проекта или дату работ у услуги"), issues.join("; "));
  assert.ok(!issues.some((issue: string) => /у каждой услуги нужны даты начала и окончания/.test(issue)));
});

test("a schedule saved before the dates gets them too, so the job shows in the calendar", () => {
  const ctx = sandbox();
  const o: any = { projectStartedAt: "2026-12-10T20:00:00.000Z", projectEndedAt: "2026-12-12T20:00:00.000Z", extraServices: [line()],
    serviceSchedules: [{ id: "line:l1", installerIds: ["i1"], installationAt: "", endsAt: "" }, { id: "line:other", installerIds: [], installationAt: "2026-11-01T09:00:00", endsAt: "" }] };
  ctx.projectQuickFillLineDates(o);
  assert.equal(o.serviceSchedules[0].installationAt, "2026-12-10T09:00:00");
  assert.equal(o.serviceSchedules[0].endsAt, "2026-12-12T17:00:00");
  assert.equal(o.serviceSchedules[1].installationAt, "2026-11-01T09:00:00", "a set date stays");
});

test("the dates are written into the services when the project is added", () => {
  assert.match(fn(stages, "historyCloseDraft"), /projectQuickFillLineDates\(o\);\s*const issues = projectQuickCompletionIssues\(o\)/);
  assert.match(fn(stages, "historyAddProject"), /projectQuickFillLineDates\(o\);\s*const issues = projectQuickCompletionIssues\(o\)/);
});

// Owner, 2026-12-18: «жму "Полная карточка" — кидает на окно "Продолжить перенос". Это не то».
test("«Полная карточка» of a draft opens the card, not the «Продолжить перенос» placeholder", () => {
  const details = fn(html, "renderOrderDetails");
  const placeholder = details.indexOf("Черновик переноса");
  const gate = details.slice(0, placeholder);
  assert.match(gate, /state\.historyFullCard\?\.\[o\.id\]/);
  assert.match(gate, /if \(orderIsHistoricalDraft\(o\) && !draftCardOpens\)/);
});
