import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// P0, 2026-12-06 (test run, bug 2): after «КП принято» the manager changed a quick line from
// 30 to 40 sq ft. While the client had not confirmed it, the header, «Состав проекта», the
// estimate and the readiness check showed $0 («сумма проекта равна нулю»). The real revenue
// functions now keep the last approved volume ($300) and show the new one ($400) beside it.
type Row = Record<string, any>;
const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
const fn = (src: string, name: string) => { const a = src.indexOf(`\nfunction ${name}(`); assert.ok(a >= 0, name); return src.slice(a, src.indexOf('\n}\n', a) + 3); };
const constLine = (name: string) => { const a = html.indexOf(`const ${name} =`); assert.ok(a >= 0, name); return html.slice(a, html.indexOf('\n', a) + 1); };

function load(order: Row) {
  const ctx: Row = {
    db: { settings: { complexityCoefs: { standard: 1 } }, orders: [order] }, order,
    mm2_to_sqft: (mm2: number) => mm2 / 92903.04,
    measurePanelAreaSqft: () => 0, windowCatalog: () => null,
    serviceOffering: () => null, primaryServiceInfo: () => ({ title: 'Услуга' }),
    projectCardInProduction: (o: Row) => ['proposal_accepted', 'installation_scheduled'].includes(o.status),
    fmtMoney: (n: number) => `$${Math.round(n * 100) / 100}`,
  };
  vm.createContext(ctx);
  vm.runInContext([
    constLine('PROJECT_SCOPE_WINDOW_FIELDS'), constLine('PROJECT_SCOPE_LINE_FIELDS'),
    ...['measureAllWindows', 'windowActualAreaSqft', 'windowRetailPrice', 'orderFilmRevenue', 'orderExtraServicesRevenue', 'projectQuickLineIsActive', 'projectServiceGroups'].map(name => fn(html, name)),
    ...['projectIncludedDirectionOrder', 'projectScopeApprovalsGateMoney', 'projectScopeApproved', 'projectServiceScope', 'projectServicesOnlyOrder', 'projectServiceGroupAmount', 'projectLatestScopeApproval', 'projectFreezeApprovedAmount', 'projectFreezeAcceptedAmounts', 'projectFrozenApprovedAmount', 'projectScopeApprovedQty', 'projectScopeApprovedAmount', 'projectScopeRemovedServices', 'orderRevenue'].map(name => fn(stages, name)),
  ].join('\n'), ctx);
  // The server writes the approval with the volume of each service at «КП принято».
  ctx.approveAll = () => {
    order.serviceScopeApprovals = vm.runInContext('projectServiceGroups(order)', ctx).map((g: Row) => ({ serviceId: g.id, scope: ctx.projectServiceScope(order, g), source: 'accepted_proposal' }));
  };
  return ctx;
}

test('bug 2 (legacy, no frozen amount): a quick line changed 30 → 40 sq ft keeps the approved $300 until the client confirms', () => {
  const line: Row = { id: 'q1', quickProjectLine: true, measurementMode: 'quick', serviceType: 'solar_film', offeringId: 'black', qty: 30, unit: 'sqft', unitPrice: 10, price: 300, pricingMode: 'unit' };
  const order: Row = { id: 'o', status: 'proposal_accepted', serviceType: 'solar_film', measurements: { rooms: [] }, extraServices: [line] };
  const ctx = load(order);
  ctx.approveAll();
  assert.equal(ctx.orderRevenue(order), 300);
  line.qty = 40; line.price = 400; // the manager's change after «КП принято»
  assert.equal(vm.runInContext("projectScopeApproved(order,'line:q1')", ctx), false, 'the new volume waits for the client');
  assert.equal(ctx.orderRevenue(order), 300, 'the last approved amount, never $0');
  // Round 7: without a frozen amount (a project accepted before), a fixed sum has no rate the
  // approved quantity could be priced at — the service keeps its current amount, never $0.
  line.pricingMode = 'total'; line.price = 480; line.unitPrice = 12;
  assert.equal(ctx.orderRevenue(order), 480);
  // The client confirms the new volume: the server writes it, the new total counts.
  order.serviceScopeApprovals = [{ serviceId: 'line:q1', scope: vm.runInContext("projectServiceScope(order, projectServiceGroups(order)[0])", ctx), source: 'client_change_order' }];
  assert.equal(ctx.orderRevenue(order), 480);
});

test('bug 2 (legacy, no frozen amount): a measured window resized after «КП принято» keeps its approved size in revenue', () => {
  const inch = 25.4;
  const win: Row = { id: 'w1', offeringId: 'black', width: 60 * inch, height: 72 * inch, qty: 1, pricePerSqft: 10 }; // 30 sq ft
  const other: Row = { id: 'w2', offeringId: 'tint', width: 12 * inch, height: 12 * inch, qty: 1, pricePerSqft: 5 }; // 1 sq ft
  const order: Row = { id: 'o', status: 'installation_scheduled', serviceType: 'solar_film', measurements: { rooms: [{ id: 'r', windows: [win, other] }] }, extraServices: [] };
  const ctx = load(order);
  ctx.approveAll();
  assert.equal(Math.round(ctx.orderRevenue(order)), 305);
  win.actualWidth = 80 * inch; // 40 sq ft, waits
  assert.equal(Math.round(ctx.orderRevenue(order)), 305, 'approved $300 + $5, not $5');
  win.pricePerSqft = 11; // a price change is not part of the approval: approved size × current rate
  assert.equal(Math.round(ctx.orderRevenue(order)), 335);
  // A service the client never approved still counts nothing.
  order.serviceScopeApprovals = order.serviceScopeApprovals.filter((a: Row) => a.serviceId !== 'offering:black');
  assert.equal(Math.round(ctx.orderRevenue(order)), 5);
});

test('bug 2: before «КП принято» everything counts as calculated', () => {
  const line: Row = { id: 'q1', quickProjectLine: true, measurementMode: 'quick', serviceType: 'solar_film', qty: 40, unit: 'sqft', unitPrice: 10, price: 400, pricingMode: 'unit' };
  const order: Row = { id: 'o', status: 'proposal_sent', serviceType: 'solar_film', measurements: { rooms: [] }, extraServices: [line], serviceScopeApprovals: [] };
  assert.equal(load(order).orderRevenue(order), 400);
});

test('bug 2: the card shows «Утверждено $300 · новый расчёт $400 ждёт подтверждения клиента»', () => {
  const note = fn(stages, 'projectPendingTotalNoteHtml');
  assert.match(note, /Утверждено \$\{fmtMoney\(approved\)\} · новый расчёт \$\{fmtMoney\(current\)\} ждёт подтверждения клиента/);
  assert.match(note, /const approved = Math\.round\(\(Number\(orderRevenue\(o\)\) \|\| 0\) \* 100\) \/ 100;/);
  // The estimate window and the project header show the same note next to their total.
  assert.match(fn(html, 'renderProjectEstimateWorkspace'), /Цена клиенту<\/span><strong class="text-emerald-700">\$\{fmtMoney\(orderRevenue\(o\)\)\}<\/strong>\$\{typeof projectPendingTotalNoteHtml === 'function' \? projectPendingTotalNoteHtml\(o\) : ''\}/);
});

test('bug 2: the project header shows the approved sum with the waiting calculation beside it', () => {
  assert.match(fn(html, 'renderProjectCommandHeader'), /<span>Сумма<\/span><strong>\$\{fmtMoney\(orderRevenue\(o\)\)\}<\/strong>\$\{typeof projectPendingTotalNoteHtml === 'function' \? projectPendingTotalNoteHtml\(o\) : ''\}/);
});

// ---------- Round 7 (Codex review 6, blocker 1): the approved amount is frozen ----------
// The amount the client approved is frozen at «КП принято» (projectFreezeAcceptedAmounts) and
// after a recorded confirmation; it is not recomputed from the new volume.
function loadMoney(order: Row) {
  const ctx = load(order);
  Object.assign(ctx, {
    orderPaidTotal: () => 0, getClient: () => null, orderSiteType: () => 'RESIDENTIAL', localDateKey: () => '2026-12-06', orderAddress: () => '',
  });
  vm.runInContext([
    ...['orderAmountDue', 'companyDepositPct', 'companyDepositCap', 'companyDepositFor', 'orderDebt'].map(name => fn(html, name)),
    ...['invoiceDraft', 'invoiceTerm', 'invoiceTerms', 'invoiceAddDays', 'invoicePaymentMethods', 'invoiceNextNumber'].map(name => fn(stages, name)),
  ].join('\n'), ctx);
  // The project's rows as projectLines builds them: one per service, its current volume and price.
  ctx.projectLines = (o: Row) => vm.runInContext('projectServiceGroups', ctx)(o).map((g: Row) => ({
    key: g.id, name: g.name, kind: g.windows.length ? 'windows' : 'quick', unitShort: 'sq ft', windows: g.windows, sources: g.lines,
    qty: g.windows.length ? g.windows.reduce((s: number, w: Row) => s + ctx.windowActualAreaSqft(w), 0) : Number(g.lines[0]?.qty) || 0,
    price: ctx.projectServiceGroupAmount(o, g),
  }));
  // «КП принято»: the server approves every volume, the browser freezes the amounts beside it.
  ctx.accept = () => { ctx.approveAll(); ctx.projectFreezeAcceptedAmounts(order); };
  ctx.money = () => { const invoice = ctx.invoiceDraft(order); return { revenue: ctx.orderRevenue(order), debt: ctx.orderDebt(order), due: ctx.orderAmountDue(order), deposit: ctx.companyDepositFor(ctx.orderRevenue(order)), invoice: invoice.amount, lines: invoice.lines }; };
  return ctx;
}
const quickOrder = (pricingMode: string) => {
  const line: Row = { id: 'q1', quickProjectLine: true, measurementMode: 'quick', serviceType: 'solar_film', qty: 30, unit: 'sqft', unitPrice: 10, price: 300, pricingMode };
  const order: Row = { id: 'o', status: 'proposal_accepted', serviceType: 'solar_film', paid: 100, measurements: { rooms: [] }, extraServices: [line] };
  return { line, order };
};

test('round 7: a fixed total $300 stays $300 while 40 sq ft waits; paid $100 keeps $200 due, the invoice and the 10% deposit', () => {
  const { line, order } = quickOrder('total');
  const ctx = loadMoney(order);
  ctx.accept();
  assert.deepEqual(order.serviceApprovedAmounts['line:q1'].amount, 300);
  const approved = ctx.money();
  assert.deepEqual([approved.revenue, approved.debt, approved.due, approved.deposit, approved.invoice], [300, 200, 200, 30, 200]);
  line.qty = 40; // a fixed sum: the price stays $300, the area grows
  assert.equal(vm.runInContext("projectScopeApproved(order,'line:q1')", ctx), false);
  const pending = ctx.money();
  assert.deepEqual([pending.revenue, pending.debt, pending.due, pending.deposit, pending.invoice], [300, 200, 200, 30, 200], 'not $225 / $125 / $22.50');
  // The invoice bills the approved volume and amount — no fake «Discount».
  assert.deepEqual(JSON.parse(JSON.stringify(pending.lines)), [{ title: 'Услуга', qty: 30, unit: 'sq ft', amount: 300 }]);
  line.qty = 0; // zero area while waiting
  const zero = ctx.money();
  assert.deepEqual([zero.revenue, zero.debt, zero.invoice], [300, 200, 200], 'not $0');
  assert.equal(zero.lines.some((l: Row) => /Discount|Adjustment/.test(l.title)), false);
});

test('round 7: a unit-priced quick line 30 → 40 sq ft keeps $300; after the confirmation the new $400 is frozen', () => {
  const { line, order } = quickOrder('unit');
  const ctx = loadMoney(order);
  ctx.accept();
  line.qty = 40; line.price = 400;
  assert.equal(ctx.orderRevenue(order), 300);
  line.price = 500; // a price change while waiting does not move the approved amount
  assert.equal(ctx.orderRevenue(order), 300);
  line.price = 400;
  // The client confirms 40 sq ft for $400: the server writes the volume, the browser freezes $400.
  const scope = vm.runInContext("projectServiceScope(order, projectServiceGroups(order)[0])", ctx);
  order.serviceScopeApprovals = [{ serviceId: 'line:q1', scope, source: 'client_change_order' }];
  ctx.projectFreezeApprovedAmount(order, 'line:q1', scope, 400, 'client_change_order', 'Black');
  assert.equal(ctx.orderRevenue(order), 400);
  line.qty = 50; line.price = 500; // the next change waits at the newly approved $400
  assert.equal(ctx.orderRevenue(order), 400);
  // A frozen amount of another volume (an approval written elsewhere) is not used.
  order.serviceScopeApprovals = [{ serviceId: 'line:q1', scope: '[{"id":"q1","qty":45}]', source: 'client_change_order' }];
  assert.equal(ctx.projectFrozenApprovedAmount(order, 'line:q1'), null);
});

test('round 7: deleting the last window keeps the approved amount until the client confirms the removal', () => {
  const inch = 25.4;
  const win: Row = { id: 'w1', offeringId: 'black', width: 60 * inch, height: 72 * inch, qty: 1, pricePerSqft: 10 }; // 30 sq ft, $300
  const line: Row = { id: 'x', type: 'other', unit: 'fixed', qty: 1, price: 50 };
  const order: Row = { id: 'o', status: 'installation_scheduled', serviceType: 'solar_film', measurements: { rooms: [{ id: 'r', windows: [win] }] }, extraServices: [line] };
  const ctx = loadMoney(order);
  ctx.accept();
  assert.equal(Math.round(ctx.orderRevenue(order)), 350);
  order.measurements.rooms[0].windows = []; // the last window of «black» deleted
  assert.equal(Math.round(ctx.orderRevenue(order)), 350, 'the approved $300 stays');
  const removed = ctx.projectScopeRemovedServices(order);
  assert.deepEqual(JSON.parse(JSON.stringify(removed.map((item: Row) => [item.key, item.approvedAmount]))), [['offering:black', 300]]);
  assert.equal(ctx.invoiceDraft(order).total, 350);
  assert.equal(ctx.invoiceDraft(order).lines.some((l: Row) => l.title === 'Discount'), false);
  // The client confirms the removal: the server approves the empty volume, the browser freezes $0.
  order.serviceScopeApprovals.push({ serviceId: 'offering:black', scope: '[]', source: 'client_change_order' });
  ctx.projectFreezeApprovedAmount(order, 'offering:black', '[]', 0, 'client_change_order');
  assert.equal(Math.round(ctx.orderRevenue(order)), 50);
  assert.equal(ctx.projectScopeRemovedServices(order).length, 0);
  // An older project (no frozen amount) counts a removed service as before: nothing.
  const legacy: Row = { ...order, serviceApprovedAmounts: undefined, serviceScopeApprovals: order.serviceScopeApprovals.slice(0, -1) };
  assert.equal(Math.round(ctx.orderRevenue(legacy)), 50);
});

test('round 7: a direction excluded from the project is not a «removed» service', () => {
  const inch = 25.4;
  const win: Row = { id: 'w1', offeringId: 'black', measureScope: 'solar_film', width: 60 * inch, height: 72 * inch, qty: 1, pricePerSqft: 10 };
  const order: Row = { id: 'o', status: 'proposal_accepted', serviceType: 'solar_film', measurements: { rooms: [{ id: 'r', windows: [win] }] }, extraServices: [] };
  const ctx = loadMoney(order);
  ctx.accept();
  assert.equal(ctx.projectScopeRemovedServices({ ...order, excludedProjectDirections: ['solar_film'] }).length, 0);
});

test('round 7: a project accepted before (no frozen amount) never shows $0 for an approved service', () => {
  const { line, order } = quickOrder('unit');
  const ctx = loadMoney(order);
  ctx.approveAll(); // the server's approval only
  line.qty = 0; line.price = 0; // zero area, the rate stays on the line
  assert.equal(ctx.orderRevenue(order), 300, 'the approved 30 sq ft at the line\'s rate, not $0');
  line.qty = 40; line.price = 400;
  assert.equal(ctx.orderRevenue(order), 300, 'unit price, quantity above 0: the approved 30 sq ft');
  order.manualProjectTotal = 400;
  assert.equal(ctx.orderRevenue(order), 400, 'a manual total: the current amount, not a recomputation');
});

test('round 7: every «КП принято» path freezes the approved amounts', () => {
  const change = fn(html, 'changeStatus');
  assert.match(change, /const statusBefore = o\.status;/);
  assert.match(change, /if \(newStatus === 'proposal_accepted' && statusBefore !== 'proposal_accepted' && typeof projectFreezeAcceptedAmounts === 'function'\) projectFreezeAcceptedAmounts\(o\);/);
  // The client portal and the inline premium proposal set the status directly.
  assert.match(html, /o\.proposalConfirmedByClient = true;\n  if \(typeof projectFreezeAcceptedAmounts === 'function'\) projectFreezeAcceptedAmounts\(o\);/);
  assert.match(html, /order\.status = 'proposal_accepted';\n      if \(typeof projectFreezeAcceptedAmounts === 'function'\) projectFreezeAcceptedAmounts\(order\);/);
  // The client's link and the offline agreement go through changeStatus.
  assert.match(stages, /changeStatus\(oid, 'proposal_accepted', null, \{[^}]*proposalSignedOnline: true \}\)/);
});
