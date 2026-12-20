import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-20 (from the measurer thread):
// «в этом окне у нас аванс, цена сквер фит и расходы уже должны показываться, не усложняя процесс»;
// «там где цена скв фит он должен выделяться отдельным цветом»; «дизайн этого бланка нужно улучшить»;
// «под каждый вид серии свои плёнки… сейчас весь справочник выдаёт»;
// «у нас 10 кнопок, который путает… отправить — зачем этот повторять» (the КП send window).
// Screenshot: the manager saw «Плёнка с отходом раскроя» and «Оплата бригады» in «Расчёт проекта перед КП».
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const cloud = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function fn(source: string, name: string) {
  const start = source.search(new RegExp(`\\n(async )?function ${name}\\(`));
  assert.ok(start >= 0, name);
  const next = source.slice(start + 1).search(/\n(async )?function [A-Za-z0-9_]+\(|\n\/\/ /);
  return source.slice(start + 1, next < 0 ? undefined : start + 1 + next);
}

test("the manager no longer sees film cost and crew pay in «Расчёт проекта перед КП»", () => {
  const render = fn(cloud, "renderProjectEstimateWorkspace");
  assert.match(render, /\$\{canSeeInternalEconomics \? `<div class="project-estimate-quick-card"><span>Плёнка с отходом раскроя<\/span>[\s\S]*?Оплата бригады[\s\S]*?` : ''\}/);
  assert.equal((render.match(/Оплата бригады/g) || []).length, 1);
});

test("price per sqft, deposit and extra costs sit at the top of the estimate window", () => {
  const render = fn(cloud, "renderProjectEstimateWorkspace");
  assert.ok(render.indexOf("${projectEstimateKpBasicsHtml(o)}") > 0);
  assert.ok(render.indexOf("${projectEstimateKpBasicsHtml(o)}") < render.indexOf('<div class="project-estimate-quick">'), "before «Объём и расчёт»");
  assert.doesNotMatch(render, /<label>Цена продажи \/ sqft<\/label>/, "moved up, not shown twice");
  assert.match(render, /class="project-estimate-sqft-input"/, "per-window price has its own colour too");

  const context: any = vm.createContext({
    orderUserCanSeeMoney: () => true,
    currentUser: () => ({ role: "manager" }),
    measureAllWindows: () => [{ win: { catalogId: "f1" } }],
    windowCatalog: () => ({ retailPerSqft: 14 }),
    getPremiumProposalByOrder: () => null,
    proposalWizardDepositPercentHtml: () => '<div data-deposit></div>',
    proposalCostLinesHtml: () => '<div data-costs></div>',
  });
  vm.runInContext(fn(cloud, "projectEstimateKpBasicsHtml"), context);
  const html = context.projectEstimateKpBasicsHtml({ id: "o1", priceOverridePerSqft: null });
  assert.match(html, /class="project-estimate-sqft"[\s\S]*placeholder="14 из каталога"[\s\S]*projectEstimateUpdateSetting\('o1','priceOverridePerSqft',this\.value\)/);
  assert.match(html, /data-deposit[\s\S]*data-costs/);
  context.orderUserCanSeeMoney = () => false;
  assert.equal(context.projectEstimateKpBasicsHtml({ id: "o1" }), "", "only the owner and the project's manager");
  assert.match(cloud, /\.project-estimate-sqft \{[^}]*border: 2px solid #0f766e/);
});

test("the deposit is two clear choices with the sum, not hidden on a phone", () => {
  const context: any = vm.createContext({
    proposalWizardDepositPercentEditable: () => true,
    proposalWizardDepositPercent: () => 50,
    orderSiteType: () => "RESIDENTIAL",
    residentialDepositLegalCapOn: () => false,
    orderRevenue: () => 3750,
    premiumPercentDepositFor: (_o: unknown, total: number, pct: number) => Math.round(total * pct) / 100,
    fmtMoneyCents: (value: number) => `$${value.toFixed(2)}`,
    jsQuote: (value: unknown) => String(value),
  });
  vm.runInContext(fn(stages, "proposalWizardDepositPercentHtml"), context);
  const html = context.proposalWizardDepositPercentHtml({ id: "o1" }, null);
  assert.match(html, /data-kp-deposit-pct="10" aria-pressed="false"[^>]*><b>10%<\/b><span>\$375\.00 при согласовании/);
  assert.match(html, /class="rp-kp-deposit-opt on" data-kp-deposit-pct="50" aria-pressed="true"[^>]*><b>50%<\/b><span>\$1875\.00/);
  assert.doesNotMatch(html, /rp-kpwin-views/, "the phone layout hides .rp-kpwin-views");
  assert.match(cloud, /\.rp-kp-deposit-opt\.on \{ background: #002E32;[^}]*color: #fff; \}/);
});

test("a deposit or cost change made in the estimate window redraws that window", () => {
  assert.match(fn(stages, "proposalWizardCostRedraw"), /else proposalEstimateWorkspaceRedraw\(oid\);/);
  const setDeposit = fn(stages, "proposalWizardSetDepositPercent");
  assert.equal((setDeposit.match(/else proposalEstimateWorkspaceRedraw\(oid\);/g) || []).length, 2);
  assert.match(fn(stages, "proposalEstimateWorkspaceRedraw"), /data-workspace="project-estimate"[\s\S]*refreshProjectEstimateWorkspace\(oid\)/);
});

function variantsContext(catalog: any[], order: any) {
  const getCatalogItem = (id: string) => catalog.find((item) => item.id === id) || null;
  const context: any = vm.createContext({
    db: { settings: { catalog } },
    getCatalogItem,
    measureAllWindows: (o: any) => o.windows.map((win: any) => ({ win })),
    serviceOffering: () => null,
    serviceOfferingNoFilm: () => false,
    serviceOfferingAllowedFilmIds: () => [],
    windowCatalog: (win: any) => getCatalogItem(win.catalogId),
    primaryServiceInfo: () => null,
    projectFilmOnSiteWindows: () => [],
  });
  for (const name of ["projectFilmVariantWindows", "projectFilmVariantCandidates", "projectFilmSeriesKey", "projectFilmVariantTargetWindows"]) {
    vm.runInContext(fn(stages, name), context);
  }
  return context;
}

test("the client chooses between films of one series, not the whole catalog", () => {
  const catalog = [
    { id: "mp20", category: "solar", brand: "Rolan PRO", series: "Magnitronic Solar Prime" },
    { id: "mp35", category: "solar", brand: "Rolan PRO", series: "Magnitronic Solar Prime" },
    { id: "ms15", category: "solar", brand: "Rolan PRO", series: "Magnitronic Silver" },
    { id: "ms35", category: "solar", brand: "Rolan PRO", series: "Magnitronic Silver" },
    { id: "c40", category: "solar", brand: "Rolan PRO", productName: "Ceramic" },
    { id: "c60", category: "solar", brand: "Rolan PRO", productName: "Ceramic" },
    { id: "lone", category: "solar", brand: "Rolan PRO", series: "One Film" },
  ];
  const ids = (list: any[]) => list.map((item) => item.id);
  const order: any = { windows: [{ catalogId: "ms15" }], filmVariants: [] };
  const crm = variantsContext(catalog, order);
  assert.deepEqual(ids(crm.projectFilmVariantCandidates(order)), ["ms15", "ms35"], "the series of the film on the windows");
  order.filmVariants = ["c40"];
  assert.deepEqual(ids(crm.projectFilmVariantCandidates(order)), ["c40", "c60"], "the recommended film sets the series");
  order.filmVariants = ["mp20", "ms35"];
  assert.deepEqual(ids(crm.projectFilmVariantCandidates(order)), ["mp20", "mp35", "ms35"], "an older offer stays so it can be taken off");
  order.filmVariants = ["lone"];
  assert.equal(crm.projectFilmVariantCandidates(order).length, catalog.length, "a series of one film keeps the list");
  order.filmVariants = [];
  order.windows = [];
  assert.equal(crm.projectFilmVariantCandidates(order).length, catalog.length, "no film yet: the whole direction");
  assert.notEqual(crm.projectFilmSeriesKey({ brand: "Rolan PRO MS", series: "Vision" }), crm.projectFilmSeriesKey({ brand: "Rolan PRO AR", series: "Vision" }));
});

test("the send window shows only what its state needs", () => {
  const wizard = stages.slice(stages.indexOf("function proposalWizardHtml(o, step)"));
  const send = wizard.slice(wizard.indexOf("} else if (step === 'send' && ready) {"), wizard.indexOf("// UI stage 1 (b1): the price is typed right here"));
  const accepted = send.slice(send.indexOf("if (accepted) {"), send.indexOf("} else {", send.indexOf("if (accepted) {")));
  assert.match(send, /const accepted = typeof premiumProposalSignedOrApproved === 'function' \? premiumProposalSignedOrApproved\(o, prop\)/);
  assert.match(accepted, /✓ Клиент согласовал КП/);
  assert.doesNotMatch(accepted, /proposalWizardSendNow|proposalWizardCopyLink|openPremiumProposalManagerModal|proposalWizardVariantsHtml/, "nothing to send after the client accepted");
  assert.match(send, /<details class="rp-kpwin-extra"><summary>Ещё: настройки КП, второе КП<\/summary>[\s\S]*Все настройки КП: оплата, версии[\s\S]*proposalWizardVariantsHtml\(o, prop\)[\s\S]*<\/details>/);
  assert.match(send, /class="rp-kpwin-send\$\{sent \|\| run\?\.result\?\.ok \? ' again' : ''\}"/, "a second send is a quiet button");
  assert.match(cloud, /\.rp-kpwin-send\.again \{ background: #fff !important; color: #002E32 !important;/);
});
