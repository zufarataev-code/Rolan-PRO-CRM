import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-11-28: calculator in the CRM template; smart needs zones and power blocks,
// protective film carries silicone, extras of the direction can be added.
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const from = stages.indexOf("function quickCalcCoefs()");
const offerings = [
  { id: "s95", name: "Smart 95", direction: "smart", unit: "sqft", pricePerSqft: 65, minPricePerUnit: 50 },
  { id: "zone", name: "Подключение зоны", direction: "smart", unit: "zone", pricePerSqft: 50 },
  { id: "block", name: "Установка Блока Питания", direction: "smart", unit: "piece", pricePerSqft: 1000 },
  { id: "multi", name: "Мультизонное управление", direction: "smart", unit: "piece", pricePerSqft: 350 },
  { id: "voice", name: "Голосовое управление", direction: "smart", unit: "piece", pricePerSqft: 200 },
  { id: "a1", name: "A1 Security", direction: "protective", unit: "sqft", pricePerSqft: 15 },
  { id: "sil", name: "Силикон", direction: "protective", unit: "sqft", pricePerSqft: 5, noFilm: true },
];
function load() {
  const ctx: Record<string, any> = {
    state: {}, render: () => {}, document: { getElementById: () => null },
    SERVICE_OFFERING_DIRECTIONS: ["solar", "protective", "smart", "general"],
    serviceOfferingsAll: () => offerings,
    serviceOfferingsFor: (dir: string) => offerings.filter((o) => o.direction === dir),
    serviceOffering: (id: string) => offerings.find((o) => o.id === id) || null,
    serviceOfferingUnit: (o: any) => o.unit,
    serviceOfferingNeedsSizes: (o: any) => o.unit === "sqft",
    serviceOfferingNoFilm: (o: any) => !!o.noFilm,
    serviceOfferingIsDraft: () => false,
    serviceOfferingUnitShort: () => "шт",
    serviceOfferingDirectionTitle: (d: string) => d,
    fmtMoney: (n: number) => `$${Number(n).toFixed(0)}`,
    academyEsc: (v: string) => v,
  };
  vm.createContext(ctx);
  vm.runInContext(stages.slice(from), ctx);
  return ctx;
}

test("smart needs zones and blocks; they are priced from «Услуги и цены»", () => {
  const ctx = load();
  const line = { ...ctx.quickCalcNewLine("smart"), sqft: 100, zones: 0, blocks: 0 };
  assert.equal(ctx.quickCalcLineTotals(line).errors.length, 2);
  const priced = ctx.quickCalcLineTotals({ ...line, zones: 4, blocks: 1, multizone: true, extras: { voice: 1 } });
  assert.equal(priced.errors.length, 0);
  assert.equal(priced.total, 100 * 65 + 4 * 50 + 1000 + 350 + 200);
});

// Owner, 2026-12-18: «силикон… предлагается на месте клиенту, а не в коммерческом предложении».
// Protective film no longer carries silicone by default; the measurer adds it on site.
test("protective film carries no silicone unless the measurer adds it", () => {
  const ctx = load();
  const line = { ...ctx.quickCalcNewLine("protective"), sqft: 40 };
  assert.equal(line.offeringId, "a1", "silicone is not offered as the film");
  assert.equal(ctx.quickCalcLineTotals(line).total, 40 * 15);
  assert.equal(ctx.quickCalcLineTotals({ ...line, silicone: 10 }).total, 40 * 15 + 10 * 5);
});

test("the menu button opens the CRM calculator, and the copy button waits for required smart fields", () => {
  assert.match(readFileSync("app/legacy-crm/route.ts", "utf8"), /if \(typeof window\.openQuickCalculator === 'function'\) \{ window\.openQuickCalculator\(\); return; \}/);
  const ctx = load();
  ctx.state.quickCalc = { lines: [{ ...ctx.quickCalcNewLine("smart"), sqft: 10, zones: 0, blocks: 0 }] };
  assert.match(ctx.quickCalcBodyHtml(), /disabled onclick="quickCalcCopy\(\)"/);
});
