import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// UI stage 1, Codex review r4 (follow-up): the client KP said 74.96 sq ft / $749.67 / deposit $74.97,
// the card 74.97 sq ft / $750 and the «Следующий шаг» hint «$75». Two causes: the KP added window areas
// already rounded to 0.01 (the card rounds the exact total once), and the card and hint rounded money
// to whole dollars. One rule now: exact areas added, the total rounded once; money shown to the cent.

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const fnOf = (src: string, name: string) => {
  const a = src.indexOf(`function ${name}(`);
  assert.ok(a >= 0, name);
  return src.slice(a, src.indexOf("\n}\n", a) + 3);
};

// Three equal windows, 2321 × 1000 mm: each 24.983036… sq ft. Rounded per window: 3 × 24.98 = 74.94;
// the exact total 74.949… rounds to 74.95. At $10 / sq ft that is $749.49, deposit 10% = $74.95.
function world() {
  const windows = [1, 2, 3].map((n) => ({ id: `w${n}`, actualWidth: 2321, actualHeight: 1000, actualQty: 1 }));
  const ctx: any = {
    SQFT_PER_M2: 10.7639104,
    db: { settings: { currency: "$" } },
    state: { lang: "en" },
    T: () => "$",
  };
  vm.createContext(ctx);
  vm.runInContext(
    `${readFileSync("private/legacy/installer-rate-core.js", "utf8")}\nconst WINDOW_QTY_MAX = 999;\n${["windowQtyOf", "windowActualQtyOf", "mm2_to_sqft", "measurePanelAreaSqft", "windowActualAreaSqft", "projectAreaSqftTotal", "fmtMoney", "fmtMoneyCents"].map((name) => fnOf(html, name)).join("")}`,
    Object.assign(ctx, { measureWindowPanels: () => [] }),
  );
  const priced = (win: any) => {
    const area = ctx.windowActualAreaSqft(win);
    return { area, price: area * 10 };
  };
  return { ctx, windows, priced };
}

test("one area rule: the KP line, the card line and the stage hint show the same sq ft", () => {
  const { ctx, windows, priced } = world();
  const perWindowRoundedSum = windows.reduce((sum, win) => sum + Math.round(priced(win).area * 100) / 100, 0);
  assert.equal(Math.round(perWindowRoundedSum * 100) / 100, 74.94, "the old KP sum of rounded windows");

  // The card line (projectLines) and the KP line (projectProposalItemsFromEstimate) both use projectAreaSqftTotal.
  const cardQty = ctx.projectAreaSqftTotal(windows.map((win) => ctx.windowActualAreaSqft(win)));
  assert.equal(cardQty, 74.95);
  assert.match(fnOf(html, "projectLines"), /qty: projectAreaSqftTotal\(group\.windows\.map\(win => windowActualAreaSqft\(win\)\)\),/);

  const kpCtx: any = {
    projectLines: () => [{ key: "w", kind: "windows", direction: "solar_film", windows, sources: [] }],
    projectEstimateQuickLinesForBasis: () => [],
    premiumWindowIncluded: () => true,
    premiumWindowPrice: (_p: unknown, _o: unknown, win: any) => priced(win),
    premiumNum: (v: unknown) => Number(v) || 0,
    premiumSelectedCatalog: () => null, windowCatalog: () => null, getCatalogItem: () => null,
    premiumCatalogTitleEn: () => "", canonicalServiceCodeForOrderService: () => "SOLAR_FILM",
    projectProposalDirectionTitle: () => "Solar Window Film", premiumWindowDrawingData: () => ({}),
    premiumFilmSpecsList: () => [],
  };
  vm.createContext(kpCtx);
  vm.runInContext(fnOf(html, "projectProposalItemsFromEstimate") + fnOf(html, "projectAreaSqftTotal"), kpCtx);
  const order = { id: "o", measurements: { rooms: [{ id: "r", name: "Room", windows }] } };
  const [line] = JSON.parse(JSON.stringify(kpCtx.projectProposalItemsFromEstimate(order, {}, { byWindow: {} })));
  assert.equal(line.quantity, cardQty, "the KP line has the card's sq ft");
  assert.match(line.description_en, /3 openings · 74\.95 sq ft/);
  // Each window keeps its own rounded sqft for its drawing; the price is still the exact one.
  assert.deepEqual(line.measurement_snapshot.windows.map((w: any) => w.sqft), [24.98, 24.98, 24.98]);
  assert.ok(Math.abs(line.line_price - 749.4911) < 0.001, "line price formula unchanged");

  // The stage strip's windows meta uses the same rounding.
  assert.match(html, /projectWindowsWord\(windowsCount\) : 'окон'\} · \$\{projectAreaSqftTotal\(\[orderActualAreaSqft\(o\)\]\)\} sq ft/);
});

test("money to the cent: card total, KP line and the deposit hint name the same sums", () => {
  const { ctx, windows, priced } = world();
  const linePrice = windows.reduce((sum, win) => sum + priced(win).price, 0);
  // The client KP shows the server's cent-exact line price; the card shows the same.
  assert.equal(ctx.fmtMoneyCents(linePrice), "$749.49");
  assert.equal(ctx.fmtMoney(linePrice), "$749", "the old whole-dollar display that disagreed");
  // Deposit (orderExpectedDeposit rounds to cents; P0 formula untouched): 10% → $74.95, not «$75».
  const deposit = Math.round(linePrice * 0.1 * 100) / 100;
  assert.equal(ctx.fmtMoneyCents(deposit), "$74.95");
  assert.equal(ctx.fmtMoneyCents(1000), "$1,000", "whole sums keep their short form");
  assert.equal(ctx.fmtMoneyCents(0), "$0");
  assert.equal(ctx.fmtMoneyCents(null), "—");

  // Where the manager reads them: header facts, lines table, «Следующий шаг» hint, project feed, KP window.
  // Merge with P0: the header total is projectCardTotalView's amount, still to the cent.
  assert.match(html, /<span>\$\{academyEsc\(view\.label\)\}<\/span><strong>\$\{fmtMoneyCents\(view\.amount\)\}<\/strong>/);
  assert.match(html, /Проверьте поступление \$\{fmtMoneyCents\(orderExpectedDeposit\(o\)\)\} и отметьте\./);
  assert.match(html, /По КП аванс \$\{fmtMoneyCents\(orderExpectedDeposit\(o\)\)\}\./);
  assert.match(html, /line\.kind === 'included' \? 'в пакете · \$0' : fmtMoneyCents\(line\.price\)/);
  assert.match(stages, /<h3>Состав проекта<\/h3>\$\{money \? `<b>\$\{fmtMoneyCents\(totalView\.amount\)\}<\/b>/);
  assert.match(stages, /'Аванс при подписи \(от утверждённой суммы\)' : 'Аванс при подписи'\}<\/span><b>\$\{fmtMoneyCents\(deposit\)\}<\/b>/);
  // The approved amount still defines the standard deposit, while custom $0 is explicit.
  // (Merged: P0 round 10 #3 moved orderRevenue(o) into `revenue` — the approved amount while a change waits.)
  const depositFn = fnOf(html, "orderExpectedDeposit");
  assert.match(depositFn, /const revenue = orderRevenue\(o\);/);
  assert.match(depositFn, /paymentMode === 'custom'\)\s*\? Math\.round\(fromProposal \* 100\) \/ 100 : companyDepositFor\(revenue\);/);
});
