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
    ...['measureAllWindows', 'windowActualAreaSqft', 'windowRetailPrice', 'projectMeasuredRetailPrice', 'orderFilmRevenue', 'orderExtraServicesRevenue', 'projectQuickLineIsActive', 'projectServiceGroups'].map(name => fn(html, name)),
    ...['projectIncludedDirectionOrder', 'projectScopeApprovalsGateMoney', 'projectScopeApproved', 'projectServiceScope', 'projectServicesOnlyOrder', 'projectServiceGroupAmount', 'projectLatestScopeApproval', 'projectFreezeApprovedAmount', 'projectFreezeAcceptedAmounts', 'projectFrozenApprovedAmount', 'projectScopeApprovedQty', 'projectScopeApprovedAmount', 'projectScopeRemovedServices', 'orderRevenue', 'projectServiceIdentity', 'projectSignedProposalAmounts', 'projectRefreezeConfirmedAmounts', 'projectLegacyRemovedAmount', 'projectScopeReplacement', 'projectFrozenOverride', 'projectScopeStaleBySibling', 'projectSignedFrozenAmount'].map(name => fn(stages, name)),
    fn(html, 'projectEstimateIsApproved'),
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
  // Merged with UI stage 1 r4: the same note to the cent (fmtMoneyCents when present).
  assert.match(note, /const money = typeof fmtMoneyCents === 'function' \? fmtMoneyCents : fmtMoney;/);
  assert.match(note, /Утверждено \$\{money\(approved\)\} · новый расчёт \$\{money\(current\)\} ждёт подтверждения клиента/);
  assert.match(note, /const approved = Math\.round\(\(Number\(orderRevenue\(o\)\) \|\| 0\) \* 100\) \/ 100;/);
  // The estimate window and the project header show the same note next to their total.
  assert.match(fn(html, 'renderProjectEstimateWorkspace'), /Цена клиенту<\/span><strong class="text-emerald-700">\$\{fmtMoney\(orderRevenue\(o\)\)\}<\/strong>\$\{typeof projectPendingTotalNoteHtml === 'function' \? projectPendingTotalNoteHtml\(o\) : ''\}/);
});

test('bug 2: the project header shows the approved sum with the waiting calculation beside it', () => {
  // Merged with UI stage 1 (Codex merge review, MAJOR 1): the header reads projectCardTotalView —
  // its total is «Сумма по строкам», the approved sum (orderRevenue) with P0's note beside it.
  const header = fn(html, 'renderProjectCommandHeader');
  assert.match(header, /<span>\$\{academyEsc\(view\.label\)\}<\/span><strong>\$\{fmtMoneyCents\(view\.amount\)\}<\/strong>\$\{view\.noteHtml\}/);
  const view = fn(stages, 'projectCardTotalView');
  assert.match(view, /const p0Note = approved > 0 && typeof projectPendingTotalNoteHtml === 'function' \? projectPendingTotalNoteHtml\(o\) : '';/);
  assert.match(view, /const approved = Number\(totals\?\.revenue\) \|\| 0;/);
  assert.match(view, /return \{ label: 'Сумма по строкам', amount: Number\(totals\?\.lines\) \|\| 0, approved, noteHtml, waiting: !!noteHtml \};/);
  assert.match(fn(stages, 'projectCardLineTotals'), /const revenueCents = cents\(orderRevenue\(o\)\);/);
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
    ...['orderAmountDue', 'companyDepositPct', 'companyDepositCap', 'companyDepositFor', 'orderExpectedDeposit', 'orderClientOwes', 'orderPaidBeforeCrm', 'orderDebt'].map(name => fn(html, name)),
    html.match(/^const PROJECT_PROPOSAL_ACCEPTED_STATUSES = \[[\s\S]*?\];/m)![0],
    html.match(/^const OLD_ORDERS_PAID_BEFORE = .*$/m)![0],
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
  // Round 8 (Codex review 7, blocker 2): an older project (no frozen amount) prices the removed
  // service from its approved volume — not $0 — until the client confirms the removal.
  const legacy: Row = { ...order, serviceApprovedAmounts: undefined, serviceScopeApprovals: order.serviceScopeApprovals.slice(0, -1) };
  assert.equal(Math.round(ctx.orderRevenue(legacy)), 350);
  // A closed project keeps its balance: such a service counts nothing there, as before.
  ctx.CLOSED_PROJECT_STATUSES = ['completed'];
  assert.equal(Math.round(ctx.orderRevenue({ ...legacy, status: 'completed' })), 50);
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
  assert.match(change, /if \(newStatus === 'proposal_accepted' && statusBefore !== 'proposal_accepted' && typeof projectFreezeAcceptedAmounts === 'function'\) projectFreezeAcceptedAmounts\(o, opts\.signedProposalItems \|\| null\);/);
  // The client portal and the inline premium proposal set the status directly.
  assert.match(html, /o\.proposalConfirmedByClient = true;\n  if \(typeof projectFreezeAcceptedAmounts === 'function'\) projectFreezeAcceptedAmounts\(o\);/);
  assert.match(html, /order\.status = 'proposal_accepted';\n      if \(typeof projectFreezeAcceptedAmounts === 'function'\) projectFreezeAcceptedAmounts\(order\);/);
  // The client's link and the offline agreement go through changeStatus.
  assert.match(stages, /changeStatus\(oid, 'proposal_accepted', null, \{[^}]*proposalSignedOnline: true, signedProposalItems: Array\.isArray\(server\.items\) \? server\.items : null \}\)/);
});

// ---------- Round 8 (Codex review 7) ----------
const r8inch = 25.4;
const scopeOf = (ctx: Row, order: Row, id: string) => vm.runInContext(`projectServiceScope(order, projectServiceGroups(order).find(g => g.id === ${JSON.stringify(id)}))`, ctx);

test('round 8 (blocker 1): quick line $300 → windows $400: $300 while waiting, $400 after the confirmation — never $700', () => {
  const line: Row = { id: 'q1', quickProjectLine: true, measurementMode: 'quick', serviceType: 'solar_film', offeringId: 'black', qty: 30, unit: 'sqft', unitPrice: 10, price: 300, pricingMode: 'unit' };
  const order: Row = { id: 'o', status: 'installation_scheduled', serviceType: 'solar_film', paid: 100, measurements: { rooms: [{ id: 'r', windows: [] }] }, extraServices: [line] };
  const ctx = loadMoney(order);
  ctx.accept();
  order.serviceScopeApprovals.forEach((a: Row) => { a.approvedAt = '2026-12-01T10:00:00.000Z'; });
  assert.equal(ctx.orderRevenue(order), 300);
  // The measurement by windows replaces the quick line (40 sq ft × $10).
  order.measurements.rooms[0].windows.push({ id: 'w1', offeringId: 'black', width: 80 * r8inch, height: 72 * r8inch, qty: 1, pricePerSqft: 10 });
  const waiting = ctx.money();
  assert.deepEqual([waiting.revenue, waiting.due, waiting.invoice], [300, 200, 200], 'the approved $300 while the new volume waits — not $0, not $700');
  const removed = ctx.projectScopeRemovedServices(order);
  assert.deepEqual(JSON.parse(JSON.stringify(removed.map((item: Row) => [item.key, item.approvedAmount, item.replacedBy]))), [['line:q1', 300, 'offering:black']]);
  // The client confirms the windows: the server approves, the browser freezes $400.
  const scope = scopeOf(ctx, order, 'offering:black');
  order.serviceScopeApprovals.push({ serviceId: 'offering:black', scope, approvedAt: '2026-12-06T10:00:00.000Z', source: 'client_change_order' });
  ctx.projectFreezeApprovedAmount(order, 'offering:black', scope, 400, 'client_change_order', 'Black');
  const confirmed = ctx.money();
  assert.deepEqual([confirmed.revenue, confirmed.due, confirmed.invoice], [400, 300, 300], 'not $700 / $600');
  assert.equal(ctx.projectScopeRemovedServices(order).length, 0, 'the superseded quick line is dropped');
  // A further change of the windows waits at $400 — the old quick line does not come back.
  order.measurements.rooms[0].windows[0].width = 100 * r8inch;
  assert.equal(ctx.orderRevenue(order), 400);
  // The quick line deleted outright: its identity is kept in the frozen record.
  order.extraServices = [];
  assert.equal(ctx.orderRevenue(order), 400);
});

test('round 8 (blocker 1): the last window deleted with no replacement still keeps its amount', () => {
  const win: Row = { id: 'w1', offeringId: 'black', width: 60 * r8inch, height: 72 * r8inch, qty: 1, pricePerSqft: 10 };
  const order: Row = { id: 'o', status: 'installation_scheduled', serviceType: 'solar_film', measurements: { rooms: [{ id: 'r', windows: [win] }] }, extraServices: [] };
  const ctx = loadMoney(order);
  ctx.accept();
  order.measurements.rooms[0].windows = [];
  const removed = ctx.projectScopeRemovedServices(order);
  assert.equal(removed.length, 1);
  assert.equal(removed[0].replacedBy, undefined, 'its own removal confirmation');
  assert.equal(Math.round(ctx.orderRevenue(order)), 300);
});

test('round 8 (blocker 2): the online signature freezes the signed KP version\'s amounts', () => {
  const line: Row = { id: 'q1', quickProjectLine: true, measurementMode: 'quick', serviceType: 'solar_film', offeringId: 'black', qty: 30, unit: 'sqft', unitPrice: 10, price: 300, pricingMode: 'unit' };
  const win: Row = { id: 'w9', offeringId: 'tint', width: 12 * r8inch, height: 12 * r8inch, qty: 1, pricePerSqft: 5 };
  const extra: Row = { id: 'x', type: 'other', unit: 'fixed', qty: 1, price: 50 };
  const order: Row = { id: 'o', status: 'proposal_accepted', serviceType: 'solar_film', measurements: { rooms: [{ id: 'r', windows: [win] }] }, extraServices: [line, extra] };
  const ctx = loadMoney(order);
  line.price = 360; line.qty = 36; // the card changed after the client signed (30 sq ft for $280 with the KP discount)
  ctx.approveAll();
  const items = [
    { line_price: 280, dynamic_fields: { project_line_key: 'line:q1' } },
    { line_price: 4, is_optional: true, client_selected: true, dynamic_fields: { choice_group: 'film', window_ids: ['w9'] } },
    { line_price: 9, is_optional: true, client_selected: false, dynamic_fields: { choice_group: 'film', window_ids: ['w9'] } },
    { line_price: 25, is_optional: true, client_selected: false, dynamic_fields: { offering_id: 'remote' } },
  ];
  ctx.projectFreezeAcceptedAmounts(order, items);
  const frozen = order.serviceApprovedAmounts;
  assert.deepEqual([frozen['line:q1'].amount, frozen['line:q1'].source], [280, 'signed_proposal']);
  assert.deepEqual([frozen['offering:tint'].amount, frozen['offering:tint'].source], [4, 'signed_proposal'], 'the chosen film variant');
  assert.deepEqual([frozen['line:x'].amount, frozen['line:x'].source], [50, 'accepted_proposal'], 'not in the KP items: the current amount');
  // Without the server's items: the current prices, as before.
  ctx.projectFreezeAcceptedAmounts(order);
  assert.equal(order.serviceApprovedAmounts['line:q1'].amount, 360);
});

test('round 8 (blocker 2): a project accepted before (no frozen amount) keeps a deleted service\'s amount and asks to confirm the removal', () => {
  const win: Row = { id: 'w1', offeringId: 'black', width: 60 * r8inch, height: 72 * r8inch, qty: 1, pricePerSqft: 12 }; // 30 sq ft
  const order: Row = { id: 'o', status: 'installation_scheduled', serviceType: 'solar_film', measurements: { rooms: [{ id: 'r', windows: [win] }] }, extraServices: [] };
  const ctx = loadMoney(order);
  ctx.serviceOffering = (id: string) => (id === 'black' ? { id, name: 'Black Silver', pricePerSqft: 12 } : null);
  ctx.approveAll(); // the server's approval only — no frozen amounts
  assert.equal(Math.round(ctx.orderRevenue(order)), 360);
  order.measurements.rooms[0].windows = []; // the last window deleted
  assert.equal(Math.round(ctx.orderRevenue(order)), 360, 'not $0');
  const removed = ctx.projectScopeRemovedServices(order);
  assert.deepEqual(JSON.parse(JSON.stringify(removed.map((item: Row) => [item.key, item.name, item.approvedAmount, item.legacy]))), [['offering:black', 'Black Silver', 360, true]]);
  // The removal confirmed: the empty volume is approved and the amount leaves the total.
  order.serviceScopeApprovals.push({ serviceId: 'offering:black', scope: '[]', source: 'client_change_order' });
  assert.equal(Math.round(ctx.orderRevenue(order)), 0);
});

test('round 8 (blocker 3): confirmed $400, price became $500 — the total, balance, invoice and deposit stay at $400 until «Подтвердить расчёт»', () => {
  const { line, order } = quickOrder('unit');
  const ctx = loadMoney(order);
  vm.runInContext(['projectScopePendingLines', 'projectScopeNewTotal', 'projectPendingTotalNoteHtml'].map(name => fn(stages, name)).join('\n'), ctx);
  ctx.accept();
  order.projectEstimateApprovedAt = '2026-12-01T10:00:00.000Z';
  line.qty = 40; line.price = 400; order.projectEstimateApprovedAt = null; // the change reopens the calculation
  // The client confirmed 40 sq ft for $400; the price became $500 during the request.
  const scope = scopeOf(ctx, order, 'line:q1');
  order.serviceScopeApprovals = [{ serviceId: 'line:q1', scope, source: 'client_change_order' }];
  ctx.projectFreezeApprovedAmount(order, 'line:q1', scope, 400, 'client_change_order', 'Black');
  line.price = 500;
  const money = ctx.money();
  assert.deepEqual([money.revenue, money.debt, money.due, money.deposit, money.invoice], [400, 300, 300, 40, 300], 'not $500 / $400 / $50');
  assert.deepEqual(JSON.parse(JSON.stringify(money.lines)), [{ title: 'Услуга', qty: 40, unit: 'sq ft', amount: 400 }]);
  assert.match(ctx.projectPendingTotalNoteHtml(order), /Утверждено \$400 · новый расчёт \$500 ждёт «Подтвердить расчёт»/);
  // «Подтвердить расчёт»: the $500 becomes the approved amount.
  order.projectEstimateApprovedAt = '2026-12-06T11:00:00.000Z';
  assert.equal(ctx.projectRefreezeConfirmedAmounts(order), true);
  assert.equal(order.serviceApprovedAmounts['line:q1'].amount, 500);
  assert.equal(ctx.orderRevenue(order), 500);
  assert.equal(ctx.projectPendingTotalNoteHtml(order), '');
  // The next price change waits at the confirmed $500.
  order.projectEstimateApprovedAt = null; line.price = 550;
  assert.equal(ctx.orderRevenue(order), 500);
});

test('round 8 (blocker 3): «Подтвердить расчёт» refreezes the approved amounts on every path', () => {
  assert.match(fn(stages, 'projectReapproveEstimate'), /projectRefreezeConfirmedAmounts\(o\);/);
  assert.match(fn(html, 'approveProjectEstimateAndOpenProposal'), /projectRefreezeConfirmedAmounts\(o\);/);
});

// ---------- Round 9 (Codex review 8) ----------
test('round 9 (blocker 1): quick $300 → windows $400 (confirmed) → windows deleted: $400 / $300 due, not $700 / $600', () => {
  const line: Row = { id: 'q1', quickProjectLine: true, measurementMode: 'quick', serviceType: 'solar_film', offeringId: 'black', qty: 30, unit: 'sqft', unitPrice: 10, price: 300, pricingMode: 'unit' };
  const order: Row = { id: 'o', status: 'installation_scheduled', serviceType: 'solar_film', paid: 100, measurements: { rooms: [{ id: 'r', windows: [] }] }, extraServices: [line] };
  const ctx = loadMoney(order);
  vm.runInContext(['projectScopePendingLines'].map(name => fn(stages, name)).join('\n'), ctx);
  ctx.accept();
  order.serviceScopeApprovals.forEach((a: Row) => { a.approvedAt = '2026-12-01T10:00:00.000Z'; });
  order.measurements.rooms[0].windows.push({ id: 'w1', offeringId: 'black', width: 80 * r8inch, height: 72 * r8inch, qty: 1, pricePerSqft: 10 });
  const scope = scopeOf(ctx, order, 'offering:black');
  order.serviceScopeApprovals.push({ serviceId: 'offering:black', scope, approvedAt: '2026-12-06T10:00:00.000Z', source: 'client_change_order' });
  ctx.projectFreezeApprovedAmount(order, 'offering:black', scope, 400, 'client_change_order', 'Black');
  assert.equal(ctx.orderRevenue(order), 400);
  // Every window deleted: the old quick line is active again and matches its old approval.
  order.measurements.rooms[0].windows = [];
  const back = ctx.money();
  assert.deepEqual([back.revenue, back.due, back.invoice], [400, 300, 300], 'the latest approved $400 — not $700 / $600');
  assert.equal(ctx.projectScopeApproved(order, 'line:q1'), false, 'the quick line waits for the client again');
  assert.equal(ctx.projectScopeStaleBySibling(order, 'line:q1'), 'offering:black');
  const removed = ctx.projectScopeRemovedServices(order);
  assert.deepEqual(JSON.parse(JSON.stringify(removed.map((item: Row) => [item.key, item.approvedAmount, item.replacedBy]))), [['offering:black', 400, 'line:q1']]);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.projectScopePendingLines(order).map((item: Row) => item.key))), ['line:q1'], 'one button: the quick line\'s own confirmation');
  // The client confirms the quick line again: the server refreshes its approval.
  order.serviceScopeApprovals[0].approvedAt = '2026-12-07T10:00:00.000Z';
  const after = ctx.money();
  assert.deepEqual([after.revenue, after.due, after.invoice], [300, 200, 200]);
  assert.equal(ctx.projectScopeRemovedServices(order).length, 0, 'the windows are superseded');
});

test('round 9 (blocker 2): the signed KP snapshot $280 counts while the calculation is confirmed: $180 due, not $260', () => {
  const line: Row = { id: 'q1', quickProjectLine: true, measurementMode: 'quick', serviceType: 'solar_film', offeringId: 'black', qty: 30, unit: 'sqft', unitPrice: 12, price: 360, pricingMode: 'unit' };
  const order: Row = { id: 'o', status: 'proposal_accepted', serviceType: 'solar_film', paid: 100, projectEstimateApprovedAt: '2026-12-01T10:00:00.000Z', measurements: { rooms: [] }, extraServices: [line] };
  const ctx = loadMoney(order);
  vm.runInContext(['projectScopePendingLines', 'projectScopeNewTotal', 'projectPendingTotalNoteHtml'].map(name => fn(stages, name)).join('\n'), ctx);
  ctx.projectEstimateIsApproved = () => true; // the calculation confirmation is valid
  ctx.approveAll();
  ctx.projectFreezeAcceptedAmounts(order, [{ line_price: 280, dynamic_fields: { project_line_key: 'line:q1' } }]);
  const money = ctx.money();
  assert.deepEqual([money.revenue, money.due, money.invoice], [280, 180, 180]);
  assert.deepEqual(JSON.parse(JSON.stringify(money.lines)), [{ title: 'Услуга', qty: 30, unit: 'sq ft', amount: 280 }]);
  assert.match(ctx.projectPendingTotalNoteHtml(order), /По подписанному КП \$280 · расчёт карточки \$360/);
  // «Подтвердить расчёт» does not replace what the client signed.
  ctx.projectRefreezeConfirmedAmounts(order);
  assert.deepEqual([order.serviceApprovedAmounts['line:q1'].amount, order.serviceApprovedAmounts['line:q1'].source], [280, 'signed_proposal']);
  assert.equal(ctx.orderRevenue(order), 280);
  // A new volume confirmed by the client (a change order) replaces the signed amount.
  line.qty = 40; line.price = 480;
  assert.equal(ctx.orderRevenue(order), 280, 'waiting: the signed amount');
  const scope = scopeOf(ctx, order, 'line:q1');
  order.serviceScopeApprovals = [{ serviceId: 'line:q1', scope, source: 'client_change_order' }];
  ctx.projectFreezeApprovedAmount(order, 'line:q1', scope, 480, 'client_change_order', 'Black');
  assert.equal(ctx.orderRevenue(order), 480);
});

test('round 9 (blocker 3): an older project deletes its only approved quick line $300 — not $0, the removal button stays', () => {
  const line: Row = { id: 'q1', quickProjectLine: true, measurementMode: 'quick', serviceType: 'solar_film', offeringId: 'black', qty: 30, unit: 'sqft', unitPrice: 10, price: 300, pricingMode: 'unit' };
  const order: Row = { id: 'o', status: 'installation_scheduled', serviceType: 'solar_film', paid: 100, measurements: { rooms: [] }, extraServices: [line] };
  const ctx = loadMoney(order);
  vm.runInContext(['projectScopePendingLines'].map(name => fn(stages, name)).join('\n'), ctx);
  ctx.approveAll(); // no frozen amounts: accepted before round 7
  assert.equal(ctx.orderRevenue(order), 300);
  order.extraServices = []; // the only line deleted
  // 1) The directory rate of its service.
  ctx.serviceOffering = (id: string) => (id === 'black' ? { id, name: 'Black', pricePerSqft: 10 } : null);
  const priced = ctx.money();
  assert.deepEqual([priced.revenue, priced.due, priced.invoice], [300, 200, 200], 'not $0');
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.projectScopePendingLines(order).map((item: Row) => [item.key, item.approvedAmount]))), [['line:q1', 300]]);
  // 2) No directory rate: the price in the last confirmed calculation.
  ctx.serviceOffering = () => null;
  order.projectEstimateSnapshot = { lines: [{ key: 'line:q1', quantity: 30, clientPrice: 300 }] };
  assert.equal(ctx.orderRevenue(order), 300);
  // 3) Nothing to price it by: the amount is unknown, but the confirmation button stays.
  delete order.projectEstimateSnapshot;
  const unknown = ctx.projectScopePendingLines(order);
  assert.deepEqual(JSON.parse(JSON.stringify(unknown.map((item: Row) => [item.key, item.unpriced]))), [['line:q1', true]]);
  // The removal confirmed: nothing waits any more.
  order.serviceScopeApprovals.push({ serviceId: 'line:q1', scope: '[]', source: 'client_change_order' });
  assert.equal(ctx.projectScopePendingLines(order).length, 0);
  assert.equal(ctx.orderRevenue(order), 0);
});

// Round 10 (Codex review 9, blocker 3): the deletion itself reopens the calculation
// (invalidateProjectEstimate) and cleared the snapshot the removed line was priced from.
test('round 10 (blocker 3): deleting the only line of an older project reopens the calculation but keeps $300, not $0', () => {
  const { order } = quickOrder('total');
  order.status = 'installation_scheduled';
  const ctx = loadMoney(order);
  vm.runInContext(['projectScopePendingLines'].map(name => fn(stages, name)).join('\n'), ctx);
  ctx.approveAll(); // no frozen amounts, no directory rate: an older project
  order.projectEstimateApprovedAt = '2026-12-06';
  order.projectEstimateFingerprint = 'before';
  order.projectEstimateSnapshot = { lines: [{ key: 'line:q1', clientPrice: 300 }] };
  Object.assign(ctx, { state: { currentUserId: 'm' }, projectEstimatePriceFingerprint: () => 'after', projectProductionFingerprint: () => '', projectIsHistory: () => false });
  vm.runInContext(fn(html, 'invalidateProjectEstimate'), ctx);
  order.extraServices = []; // the only line deleted
  ctx.invalidateProjectEstimate(order);
  assert.equal(order.projectEstimateApprovedAt, null, 'the calculation is reopened as before');
  assert.equal(order.projectEstimateSnapshot, null);
  const money = ctx.money();
  assert.deepEqual([money.revenue, money.due, money.invoice], [300, 200, 200], 'not $0 before the deletion is confirmed');
  const pending = ctx.projectScopePendingLines(order);
  assert.deepEqual(JSON.parse(JSON.stringify(pending.map((item: Row) => [item.key, item.approvedAmount, !!item.unpriced]))), [['line:q1', 300, false]]);
  // A second reopen (nothing confirmed in between) keeps the last confirmed calculation.
  order.projectEstimateApprovedAt = null;
  ctx.invalidateProjectEstimate(order);
  assert.equal(ctx.orderRevenue(order), 300);
  // The removal confirmed with the client: $0 now.
  order.serviceScopeApprovals.push({ serviceId: 'line:q1', scope: '[]', source: 'client_change_order' });
  assert.equal(ctx.orderRevenue(order), 0);
});

// Round 10 (Codex review 9, blocker 4): with the real KP calculator and the $1 000 cap, the share
// of the new total ($1 000 / $20 000 × $15 000 = $750) lowered the capped deposit before approval.
test('round 10 (blocker 4): approved $15 000, pending $20 000, capped deposit — $1 000 until the client approves', () => {
  const { order, line } = quickOrder('total');
  line.price = 15000;
  const ctx = loadMoney(order);
  Object.assign(ctx, { getPremiumProposalByOrder: () => ({ orderId: 'o', selections: { paymentMode: 'deposit50' } }), getOrder: () => order, LEGACY_PROPOSAL_EXTRAS: [] });
  ctx.db.settings.depositCapUsd = 1000;
  vm.runInContext([...['orderExpectedDeposit', 'premiumProposalCalc', 'premiumDepositFor', 'premiumPaymentDue', 'premiumNum', 'premiumClamp'].map(name => fn(html, name)),
    ...['projectScopePendingLines', 'projectScopeNewTotal'].map(name => fn(stages, name))].join('\n'), ctx);
  ctx.accept();
  assert.deepEqual([ctx.orderRevenue(order), ctx.orderExpectedDeposit(order)], [15000, 1000]);
  line.qty = 40; line.price = 20000; // waits for the client
  assert.deepEqual([ctx.orderRevenue(order), ctx.orderExpectedDeposit(order)], [15000, 1000], 'not $750');
  // Below the cap: the KP's 10% of the approved amount, not of the new one.
  ctx.db.settings.depositCapUsd = 5000;
  order.siteType = 'COMMERCIAL'; ctx.orderSiteType = () => 'COMMERCIAL';
  assert.equal(ctx.orderExpectedDeposit(order), 1500, '10% of $15 000, not $2 000');
  // Pay in full: the approved amount minus what is paid.
  ctx.getPremiumProposalByOrder = () => ({ orderId: 'o', selections: { paymentMode: 'full' } });
  assert.equal(ctx.orderExpectedDeposit(order), 14900);
});

// Codex merge review (MAJOR 2): the KP window showed «Итого $300» beside «Аванс при подписи $40»
// (the rebuilt KP's own paymentDue) while the project expects $30. The window's deposit is the
// project's rule; both sums are labelled and the deposit names the one it is taken from.
test('merge review: the KP window\'s total and deposit agree with orderExpectedDeposit / premiumDepositFor (approved $300, new $400)', () => {
  const { line, order } = quickOrder('unit');
  order.paid = 0;
  order.number = 'R-1';
  const ctx = loadMoney(order);
  const prop: Row = { orderId: 'o', token: 't', status: 'Sent', publishedAt: '2026-12-06', selections: { paymentMode: 'deposit50' } };
  Object.assign(ctx, {
    getPremiumProposalByOrder: () => prop, getOrder: () => order, LEGACY_PROPOSAL_EXTRAS: [],
    projectEstimateIsApproved: () => true, getClient: () => ({ name: 'Kenya' }), projectDirectionGroups: () => [], projectDirectionExcluded: () => false,
    academyEsc: (v: unknown) => String(v ?? ''), jsQuote: (v: unknown) => String(v ?? ''), premiumProposalUrl: () => 'https://kp', orderUserCanSeeMoney: () => true, currentUser: () => ({}),
    CLOSED_PROJECT_STATUSES: [], projectEstimateReadiness: () => [], projectProposalOptionsHtml: () => '', projectFilmVariantsHtml: () => '',
    // Owner, 2026-12-18: the internal cost lines are filled here; their gate has its own test.
    proposalCostLineIssues: () => [], proposalCostLinesHtml: () => '', proposalWizardDepositPercentHtml: () => '', proposalSmartBaseNoteHtml: () => '',
    fmtMoney: (n: number) => `$${Math.round(Number(n) || 0)}`, fmtMoneyCents: (n: number) => `$${(Number(n) || 0).toFixed(2)}`,
  });
  vm.runInContext([...['orderExpectedDeposit', 'premiumProposalCalc', 'premiumDepositFor', 'proposalDepositPercents', 'premiumPickedDepositPercent', 'premiumPercentDepositFor', 'premiumPaymentDue', 'premiumNum', 'premiumClamp'].map(name => fn(html, name)),
    ...['projectScopePendingLines', 'projectScopeNewTotal', 'premiumProposalFormed', 'proposalWizardSteps', 'proposalWizardIssues', 'proposalWizardHtml', 'proposalWizardSummaryHtml', 'proposalWizardPreviewMode', 'proposalWizardPreviewHtml'].map(name => fn(stages, name))].join('\n'), ctx);
  const depositOf = (out: string) => out.match(/Аванс при подписи[^<]*<\/span><b>\$([\d.]+)<\/b>/)?.[1];
  ctx.accept();
  line.qty = 40; line.price = 400; // the new calculation waits for the client
  assert.equal(ctx.orderRevenue(order), 300);
  assert.equal(ctx.premiumProposalCalc(prop).paymentDue, 40, 'the rebuilt KP alone would ask $40');
  const expected = ctx.orderExpectedDeposit(order);
  assert.equal(expected, 30);
  assert.equal(ctx.premiumDepositFor(order, ctx.orderRevenue(order)), 30);
  for (const step of ['compose', 'preview']) {
    const out = ctx.proposalWizardHtml(order, step);
    assert.equal(Number(depositOf(out)), expected, `${step}: the window asks the project's deposit`);
    assert.doesNotMatch(out, /Аванс при подписи[^<]*<\/span><b>\$40/, `${step}: not $40`);
    assert.match(out, /<span>Итого \(утверждено\)<\/span><b>\$300(\.00)?<\/b>/, step);
    assert.match(out, /<span>Новый расчёт — ждёт подтверждения клиента<\/span><b>\$400(\.00)?<\/b>/, step);
    assert.match(out, /Аванс при подписи \(от утверждённой суммы\)<\/span>/, `${step}: the deposit names its base`);
  }
  // Nothing waits: one «Итого», the KP's own deposit, no second sum.
  line.qty = 30; line.price = 300;
  for (const step of ['compose', 'preview']) {
    const out = ctx.proposalWizardHtml(order, step);
    assert.equal(Number(depositOf(out)), ctx.orderExpectedDeposit(order), step);
    assert.equal(Number(depositOf(out)), 30, step);
    assert.match(out, /<span>Итого<\/span>/, step);
    assert.doesNotMatch(out, /Новый расчёт — ждёт|от утверждённой суммы/, step);
  }
  // A KP that asks nothing at signing stays $0 (not the company 10%).
  prop.selections.paymentMode = 'after_completion';
  assert.equal(Number(depositOf(ctx.proposalWizardHtml(order, 'compose'))), 0);
});

test('round 9 (blocker 4): the real orderExpectedDeposit asks 10% of the approved $300 ($30), not of the rebuilt KP $400', () => {
  const { line, order } = quickOrder('unit');
  order.paid = 0;
  const ctx = loadMoney(order);
  vm.runInContext([fn(html, 'orderExpectedDeposit'), ...['projectScopePendingLines', 'projectScopeNewTotal'].map(name => fn(stages, name))].join('\n'), ctx);
  // The KP is rebuilt from the card: its total is the card's calculation, 10% due at signing.
  ctx.getPremiumProposalByOrder = () => ({ token: 't' });
  ctx.premiumProposalCalc = () => { const total = ctx.projectScopeNewTotal(order); return { total, paymentDue: Math.round(total * 10) / 100 }; };
  ctx.accept();
  assert.equal(ctx.orderExpectedDeposit(order), 30, 'nothing waits: the KP\'s own deposit');
  line.qty = 40; line.price = 400; // waits for the client
  assert.equal(ctx.orderRevenue(order), 300);
  assert.equal(ctx.orderExpectedDeposit(order), 30, 'not $40');
  // No KP total to take the share from: the company deposit % of the approved amount.
  ctx.premiumProposalCalc = () => ({ paymentDue: 40 });
  assert.equal(ctx.orderExpectedDeposit(order), 30);
  // Without a waiting change the KP's deposit stays as it is (tax or discount in the KP).
  line.qty = 30; line.price = 300;
  ctx.premiumProposalCalc = () => ({ total: 324, paymentDue: 32.4 });
  assert.equal(ctx.orderExpectedDeposit(order), 32.4);
});


test('an orphaned automatic TintWiz placeholder approval never locks actual closed historical service prices at zero', () => {
  const line: Row = {id:'real', quickProjectLine:true, measurementMode:'quick', serviceType:'solar_film', offeringId:'solar', qty:69.44, unit:'sqft', price:700, pricingMode:'total', unitPrice:700/69.44};
  const stale = {serviceId:'line:placeholder', source:'accepted_proposal', scope:JSON.stringify([{id:'placeholder',qty:1,type:'custom'}]), approvedAt:'2026-12-01T18:16:31Z'};
  const order: Row = {id:'o', status:'completed', _importSource:'wiz', _imported:true, _wizPlaceholderCleared:'2026-12-31T21:42:00Z', quickProjectImportedCompleted:true, serviceType:'solar_film', measurements:{rooms:[]}, extraServices:[line], serviceScopeApprovals:[stale], paid:700, payments:[{id:'p',amount:700}]};
  const ctx=load(order); ctx.projectCardInProduction=()=>true;
  assert.equal(ctx.projectScopeApprovalsGateMoney(order),false);
  assert.equal(ctx.orderRevenue(order),700);
  assert.equal(ctx.projectScopeApproved(order,'line:real'),true);
  line.price=800; line.unitPrice=800/69.44;
  assert.equal(ctx.orderRevenue(order),800);
  assert.equal(order.paid,700); assert.deepEqual(order.payments,[{id:'p',amount:700}]); assert.deepEqual(order.serviceScopeApprovals,[stale]);
  // Do not relax signed deals, a real/current approval, or frozen money.
  ctx.db.proposals=[{orderId:'o',status:'Accepted',lockedSnapshot:{total:700}}];
  assert.equal(ctx.projectScopeApprovalsGateMoney(order),true);
  ctx.db.proposals=[]; order.serviceScopeApprovals=[{...stale,serviceId:'line:real'}];
  assert.equal(ctx.projectScopeApprovalsGateMoney(order),true);
  order.serviceScopeApprovals=[stale]; order.serviceApprovedAmounts={ 'line:placeholder':{amount:700,source:'signed_proposal'} };
  assert.equal(ctx.projectScopeApprovalsGateMoney(order),true);
  delete order.serviceApprovedAmounts; order.status='installation_scheduled';
  assert.equal(ctx.projectScopeApprovalsGateMoney(order),true);
});
