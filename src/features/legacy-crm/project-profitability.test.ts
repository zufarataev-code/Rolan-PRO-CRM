import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

test("project calculator exposes one mixed quick and detailed operational summary", () => {
  assert.match(source, /Объём и расчёт/);
  assert.match(source, /Услуги проекта/);
  assert.match(source, /Общий объём/);
  assert.match(source, /Метраж проекта/);
  assert.match(source, /Расход плёнки/);
  assert.match(source, /Окна \/ двери/);
  assert.match(source, /Резерв оплаты монтажа/);
});

test("installer labor pays the service rate from the directory; old rows keep the direction rate", () => {
  assert.match(source, /function installerRateForWindow\(_user, w\) \{\n  return windowServiceInstallerRate\(w\);/);
  assert.match(source, /function windowServiceInstallerRate\(w\) \{\n  if \(w\?\.offeringId \|\| w\?\.offeringInstallerRate != null\) return serviceOfferingInstallerRate\(w\);/);
  assert.match(source, /function installerServiceRateByCategory\(category\)/);
  assert.match(source, /installerRates\?\.serviceTypes\?\.\[serviceCode\]/);
  assert.match(source, /function orderInstallerPayoutForUser\(o, userId\)/);
  assert.match(source, /source: 'REFERENCE_DEFAULT'/);
  assert.match(source, /source: 'EMPLOYEE_REFERENCE'/);
  assert.match(source, /amount = orderInstallerPayoutForUser\(o, u\.id\)/);
});

test("material, direct costs, fixed expenses and California reserve produce management net profit", () => {
  const calculation = source.match(/function projectProfitability\(o\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.match(calculation, /fixedAllocation = fixedPool \* revenueShare/);
  assert.match(calculation, /grossProfit = orderMargin\(o\)/);
  assert.match(calculation, /profitBeforeTax = grossProfit - fixedAllocation/);
  assert.match(calculation, /monthTaxReserve/);
  assert.match(calculation, /netProfit: profitBeforeTax - taxAllocation/);
  assert.match(source, /Расчётная чистая прибыль/);
  assert.match(source, /Это управленческий резерв, а не налоговая декларация/);
});

test("project direct expense list covers delivery, purchases and hired specialists", () => {
  assert.match(source, /delivery: 'Доставка'/);
  assert.match(source, /material_purchase: 'Разовая закупка материала'/);
  assert.match(source, /subcontractor: 'Наёмный специалист'/);
  assert.match(source, /tools: 'Инструмент \/ оборудование'/);
});

test("tax profile supports California corporation types without hiding configurability", () => {
  assert.match(source, /entityType: 'C_CORP'/);
  assert.match(source, /ratePct: 8\.84/);
  assert.match(source, /value === 'S_CORP'\) \{ profile\.ratePct = 1\.5; profile\.federalRatePct = 0; \}/);
  assert.match(source, /annualMinimum: 800/);
  assert.match(source, /value="CUSTOM"/);
});

test("owner settings keep company fixed costs and break-even in one source of truth", () => {
  assert.match(source, /key: 'company-costs'/);
  assert.match(source, /function renderCompanyFixedExpenseSettings\(\)/);
  assert.match(source, /function companyFixedMonthlyBurn\(\)/);
  assert.match(source, /financeOpenPlanModal\(-1,'company-fixed'\)/);
  assert.match(source, /scope !== 'personal'/);
  assert.match(source, /costBehavior !== 'variable'/);
  assert.match(source, /Это управленческий план, а не списание денег со счёта/);
});

test("company compensation model separates fixed salaries from revenue percentages", () => {
  assert.match(source, /opx_owner_salary', 'Оклад владельца — Зуфар', 3000/);
  assert.match(source, /opx_measurer_salary', 'Оклад замерщика', 4000/);
  assert.match(source, /s\.pricingDefaults\.managerPct = 5/);
  assert.match(source, /s\.pricingDefaults\.marketingPct = 10/);
  assert.match(source, /s\.pricingDefaults\.measurerPct = 0/);
  assert.match(source, /Оклады входят в постоянные расходы месяца/);
  assert.match(source, /Комиссия менеджера от валовой выручки/);
  assert.match(source, /Бюджет рекламы, % от выручки прошлого месяца/);
});

test("project PSS charges the manager's pay (percent of revenue or of gross profit) and its share of the month's ad budget", () => {
  const pss = source.match(/function orderPSS\(o\) \{[\s\S]*?\n\}/)?.[0] || "";
  // Owner, 2026-12-18: a manager on a percent is charged what payroll pays him; a project with no
  // manager on a percent still takes the default percent of revenue.
  assert.match(pss, /managerCommissionAmount\(o, assignedManager\)/);
  assert.match(pss, /: rev \* managerPct \/ 100/);
  assert.match(pss, /const marketing = orderAdAllocation\(o\)/);
  assert.match(source, /legacyAds\.active = false/);
  assert.match(source, /legacyAds\.costBehavior = 'variable'/);
  assert.match(source, /Реклама — доля бюджета месяца/);
});

test("new project opens its card; measurement is not forced before calculation", () => {
  assert.match(source, /createOrder\('draft'\)/);
  assert.match(source, /createOrder\('project'\)/);
  assert.match(source, /function createOrder\(nextStep = 'project'\)/);
  const creator = source.match(/function createOrder\(nextStep = 'project'\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.doesNotMatch(creator, /openManagerMeasureModal/);
  assert.doesNotMatch(creator, /quickProjectLine: true/);
});
