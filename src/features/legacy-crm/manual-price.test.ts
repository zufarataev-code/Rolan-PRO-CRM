import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

import { prepareServiceSolutions } from './service-solutions';

// Owner, 2026-10-26: «менеджер видит лист расчёта, и у него должна быть
// возможность писать цену вручную; перед отправкой он должен видеть всё».
const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
const fn = (src: string, name: string) => { const a = src.indexOf(`function ${name}(`); assert.ok(a >= 0, name); return src.slice(a, src.indexOf('\n}\n', a) + 3); };

function load(offering: any, user = { role: 'manager' }) {
  const source: any = { id: 's1', offeringId: 'svc', qty: 10, unitPrice: 5, price: 50 };
  const win: any = { id: 'w', pricePerSqft: 15 };
  const lines = [
    { key: 'q', kind: 'quantity', name: 'Силикон', offeringId: 'svc', qty: 10, price: 50, sources: [source] },
    { key: 'w', kind: 'windows', name: 'Ceramic', offeringId: 'film', qty: 42, price: 630, windows: [win], sources: [] },
  ];
  const offerings: Record<string, any> = { svc: offering, film: { id: 'film', name: 'Ceramic', pricePerSqft: 15 } };
  const alerts: string[] = [];
  const ctx: any = {
    db: { settings: { complexityCoefs: { standard: 1 } } }, alerts, source, win,
    getOrder: () => ({ id: 'o', status: 'measurement_done', complexity: 'standard' }),
    orderUserCanSeeMoney: () => true, currentUser: () => user, CLOSED_PROJECT_STATUSES: ['completed'],
    projectLines: () => lines, serviceOffering: (id: string) => offerings[id] || null,
    fmtMoney: (n: number) => `$${n}`, alert: (m: string) => alerts.push(m), projectEstimateMarkChanged: () => {}, save: () => {},
  };
  vm.createContext(ctx);
  vm.runInContext(['projectServicePriceRange'].map(n => fn(readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8'), n)).join('') + fn(stages, 'projectApplyLineUnitPrice') + fn(stages, 'projectSetLinePrice') + fn(stages, 'projectLineUnitPrice') + fn(stages, 'projectLineListPrice') + fn(stages, 'projectLinePriceIsManual'), ctx);
  return { ctx, lines };
}

test('the manager types a price by hand for a quantity service without a corridor', () => {
  const { ctx } = load({ id: 'svc', name: 'Силикон', pricePerSqft: 5 });
  assert.equal(vm.runInContext("projectSetLinePrice('o','q','6')", ctx), true);
  assert.equal(ctx.source.unitPrice, 6);
  assert.equal(ctx.source.price, 60);
});

test('a window service takes the price per sq ft; the line shows it is manual', () => {
  const { ctx, lines } = load({ id: 'svc', name: 'Силикон', pricePerSqft: 5 });
  vm.runInContext("projectSetLinePrice('o','w','18')", ctx);
  assert.equal(ctx.win.pricePerSqft, 18);
  (lines[1] as any).price = 756;
  assert.equal(vm.runInContext('projectLinePriceIsManual({ complexity: "standard" }, projectLines()[1])', ctx), true);
});

test('the service min/max no longer bounds the hand price (Owner, 2026-12-17)', () => {
  const { ctx } = load({ id: 'svc', name: 'Силикон', pricePerSqft: 5, minPricePerUnit: 4, maxPricePerUnit: 8 });
  assert.equal(vm.runInContext("projectSetLinePrice('o','q','9')", ctx), true);
  assert.equal(ctx.source.unitPrice, 9);
  assert.equal(vm.runInContext("projectSetLinePrice('o','q','2')", ctx), true);
  assert.equal(ctx.source.unitPrice, 2);
  assert.deepEqual(ctx.alerts, []);
});

test('the server keeps a hand unit price without a corridor', () => {
  const offering = { id: 'svc', direction: 'protective', name: 'Силикон', unit: 'lft', pricePerSqft: 5, active: true };
  const old = { orders: [{ id: 'o', serviceType: 'protective_film', extraServices: [{ id: 's1', type: 'offering', offeringId: 'svc', unit: 'lft', qty: 10, unitPrice: 5, price: 50 }] }], settings: { serviceOfferings: [offering] } };
  const next = JSON.parse(JSON.stringify(old));
  next.orders[0].extraServices[0].unitPrice = 6;
  assert.equal(prepareServiceSolutions(old, next, false), null);
  const saved = next.orders[0].extraServices[0];
  assert.equal(saved.unitPrice, 6);
  assert.equal(saved.price, 60);
});

// UI stage 1 (a4/b1, 2026-12-06): one setter for the card row, the KP «Состав» and the direction
// window; a quick row takes its sum; every refusal says why, at the row and in an alert.
function loadRow(opts: { status?: string; role?: string; range?: any; coefficient?: number } = {}) {
  const quick: any = { id: 'q1', quickProjectLine: true, qty: 100, unitPrice: 6, price: 600 };
  const qty: any = { id: 's1', offeringId: 'svc', qty: 10, unitPrice: 5, price: 50 };
  const work: any = { id: 'k1', price: 200 };
  const win: any = { id: 'w', pricePerSqft: 15 };
  const coefficient = opts.coefficient ?? 1;
  const lines = [
    { key: 'w', kind: 'windows', name: 'Ceramic', offeringId: 'film', qty: 42, price: 42 * 15 * coefficient, windows: [win], sources: [] },
    { key: 'q', kind: 'quantity', name: 'Электрика', offeringId: 'svc', qty: 10, unitShort: 'шт', price: 50, sources: [qty] },
    { key: 'k', kind: 'work', name: 'Демонтаж', qty: 1, price: 200, sources: [work] },
    { key: 'f', kind: 'quick', name: 'Smart PDLC', offeringId: 'smart', qty: 100, unitShort: 'sq ft', price: 600, sources: [quick] },
    { key: 'i', kind: 'included', name: 'Блок питания', offeringId: 'psu', qty: 1, price: 0, sources: [{ id: 'p1' }] },
  ];
  const offerings: Record<string, any> = { svc: { id: 'svc', name: 'Электрика', pricePerSqft: 5 }, film: { id: 'film', name: 'Ceramic', pricePerSqft: 15 }, smart: { id: 'smart', name: 'Smart PDLC', pricePerSqft: 6, ...(opts.range || {}) } };
  const calls: string[] = [];
  const order = { id: 'o', status: opts.status || 'proposal_accepted', complexity: 'hard' };
  const ctx: any = {
    db: { settings: { complexityCoefs: { hard: coefficient } } }, state: {}, calls, quick, qty, work, win, order,
    getOrder: (id: string) => (id === 'o' ? order : null),
    orderUserCanSeeMoney: () => opts.role !== 'installer', currentUser: () => ({ role: opts.role || 'manager' }), CLOSED_PROJECT_STATUSES: ['completed'],
    historyCardEditable: () => false, projectLines: () => lines, serviceOffering: (id: string) => offerings[id] || null,
    fmtMoney: (n: number) => `$${n}`, alert: (m: string) => calls.push('alert:' + m), cloudStatus: (m: string) => calls.push('status:' + m),
    projectEstimateMarkChanged: (_o: any, reason: string) => calls.push('estimate:' + reason), save: () => calls.push('save'),
    academyEsc: (v: unknown) => String(v), Date,
  };
  vm.createContext(ctx);
  vm.runInContext(['projectServicePriceRange'].map(n => fn(readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8'), n)).join('') + ['projectApplyLineUnitPrice', 'projectSetLinePrice', 'projectLinePriceResult', 'projectLinePriceResultHtml', 'projectLineUnitPrice'].map(n => fn(stages, n)).join(''), ctx);
  return ctx;
}

test('every kind of row takes its price; the estimate must be confirmed again', () => {
  const ctx = loadRow({ coefficient: 1.2 });
  // Windows: the rate per sq ft before the complexity factor (the card shows «× 1.2 сложность»).
  assert.equal(ctx.projectLineUnitPrice(ctx.order, ctx.projectLines()[0]), 15);
  assert.equal(ctx.projectSetLinePrice('o', 'w', '18'), true);
  assert.equal(ctx.win.pricePerSqft, 18);
  // Quantity × rate: the sum follows the quantity.
  assert.equal(ctx.projectSetLinePrice('o', 'q', '7.5'), true);
  assert.equal(ctx.qty.unitPrice, 7.5);
  assert.equal(ctx.qty.price, 75);
  // Fixed work: the sum.
  assert.equal(ctx.projectSetLinePrice('o', 'k', '250'), true);
  assert.equal(ctx.work.price, 250);
  // Quick row: the sum, the rate is derived from it.
  assert.equal(ctx.projectSetLinePrice('o', 'f', '900'), true);
  assert.equal(ctx.quick.price, 900);
  assert.equal(ctx.quick.unitPrice, 9);
  assert.equal(ctx.calls.filter((c: string) => c.startsWith('estimate:')).length, 4, 'each change invalidates the confirmed estimate');
  assert.match(ctx.projectLinePriceResultHtml('o', 'f'), /data-line-price-result="ok"[^>]*>Цена принята в CRM: \$900 за услугу\. Перед отправкой КП подтвердите расчёт заново/);
  assert.ok(ctx.calls.includes('status:Цена принята в CRM'));
});

test('a wrong price, a package row, a gone row, a closed project or no rights say why and change nothing', () => {
  for (const bad of ['', '  ', '-5', 'abc']) {
    const ctx = loadRow();
    assert.equal(ctx.projectSetLinePrice('o', 'q', bad), false, JSON.stringify(bad));
    assert.match(ctx.calls[0], /^alert:Цена «Электрика» не сохранена: введите число от 0/);
    assert.equal(ctx.qty.unitPrice, 5);
    assert.match(ctx.projectLinePriceResultHtml('o', 'q'), /data-line-price-result="error"/);
  }
  const included = loadRow();
  assert.equal(included.projectSetLinePrice('o', 'i', '10'), false);
  assert.match(included.calls[0], /«Блок питания» входит в пакет/);
  const gone = loadRow();
  assert.equal(gone.projectSetLinePrice('o', 'nope', '10'), false);
  assert.match(gone.calls[0], /услуга уже изменилась или удалена/);
  const closed = loadRow({ status: 'completed', role: 'owner' });
  assert.equal(closed.projectSetLinePrice('o', 'q', '6'), false);
  assert.match(closed.calls[0], /проект закрыт/);
  const field = loadRow({ role: 'installer' });
  assert.equal(field.projectSetLinePrice('o', 'q', '6'), false);
  assert.match(field.calls[0], /владелец и ответственный менеджер/);
  for (const ctx of [included, gone, closed, field]) assert.ok(!ctx.calls.includes('save'));
  assert.equal(loadRow().projectSetLinePrice('missing', 'q', '6'), false);
});

test('a quick row takes any sum; under the minimum per unit it is noted, not refused', () => {
  const ctx = loadRow({ range: { minPricePerUnit: 5, maxPricePerUnit: 8 } });
  assert.equal(ctx.projectSetLinePrice('o', 'f', '900'), true, '$9 per sq ft over the max is saved');
  assert.equal(ctx.quick.price, 900);
  assert.equal(ctx.projectSetLinePrice('o', 'f', '400'), true, '$4 per sq ft under the min is saved');
  assert.equal(ctx.quick.price, 400);
  assert.match(ctx.projectLinePriceResultHtml('o', 'f'), /ниже минимума \$5 за sq ft, владелец увидит это в статистике/);
});

test('the card row and the KP «Состав» edit the price in place with the same setter', () => {
  const card = fn(stages, 'renderProjectCardServices');
  assert.match(card, /const priceMode = projectLinePriceInputMode\(line\);\s*const sumInput = priceMode\.sum;/);
  assert.match(card, /const priceUnit = sumInput \? priceMode\.label :/);
  assert.match(card, /data-inline-price="\$\{academyEsc\(line\.key\)\}"/);
  assert.match(card, /onchange="projectCardSetPrice\('\$\{o\.id\}','\$\{jsQuote\(line\.key\)\}',this\.value\)"/);
  assert.match(card, /const inlinePrice = priceEditable && !CLOSED_PROJECT_STATUSES\.includes\(o\.status\);/);
  assert.match(fn(stages, 'projectCardSetPrice'), /projectSetLinePrice\(oid, key, value\);\s*preservePositionForNextRender\(\); render\(\);/, 'the screen keeps its place');
  const wizard = fn(stages, 'proposalWizardHtml');
  assert.match(wizard, /onchange="proposalWizardSetPrice\('\$\{o\.id\}','\$\{jsQuote\(line\.key\)\}',this\.value\)"/);
  assert.match(wizard, /if \(line\.kind === 'included'\) return '<span>в пакете<\/span>';/);
  // The wizard redraws the same «Состав» step with the new total.
  const calls: string[] = [];
  const ctx: any = vm.createContext({ state: {}, getOrder: () => ({ id: 'o' }), orderUserCanSeeMoney: () => true, currentUser: () => ({ role: 'manager' }), projectSetLinePrice: (...args: unknown[]) => calls.push('set:' + args.join(',')), proposalWizardHtml: (_o: unknown, step: string) => `wizard:${step}`, render: () => calls.push('render') });
  vm.runInContext(fn(stages, 'proposalWizardSetPrice'), ctx);
  ctx.proposalWizardSetPrice('o', 'f', '900');
  assert.deepEqual(calls, ['set:o,f,900', 'render']);
  assert.equal(ctx.state.modal, 'wizard:compose');
  assert.equal(ctx.state._proposalWizard.step, 'compose');
});

test('the price step has the inputs; the KP preview starts with what the client gets', () => {
  assert.match(fn(stages, 'projectDirectionWindowHtml'), /edit && money && !line\.excluded \? projectPriceRowHtml\(o, directionKey, line\) : lineRow\(line\)/);
  assert.match(fn(stages, 'projectPriceRowHtml'), /projectDirectionSetPrice\(/);
  assert.match(fn(stages, 'proposalWizardHtml'), /\$\{proposalWizardSummaryHtml\(o, groups, total, deposit, client, totals\)\}/);
  const summary = fn(stages, 'proposalWizardSummaryHtml');
  for (const text of ['Проверьте перед отправкой — это получит клиент', 'нет телефона', 'нет email', 'цена вручную', 'Аванс при подписи', 'Условия']) assert.ok(summary.includes(text), text);
});

// P0, 2026-12-06 (test run, B): the KP preview read «30 sq ft · $300 / sq ft» for a quick line at $10 / sq ft.
test('B: the KP preview shows a quick line\'s rate per sq ft and its total separately', () => {
  const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
  const ctx: any = {
    db: { settings: { complexityCoefs: { standard: 1 }, currency: '$' } }, state: { lang: 'en' }, T: String,
    fmtMoney: (n: number) => `$${Math.round(n * 100) / 100}`, academyEsc: String,
    projectLinePriceIsManual: () => false,
  };
  vm.createContext(ctx);
  vm.runInContext(fn(html, 'fmtMoneyCents') + fn(html, 'fmtSqftPrice') + fn(html, 'projectLineQtyText') + fn(stages, 'projectLinePriceInputMode') + fn(stages, 'projectLineUnitPrice') + fn(stages, 'proposalWizardSummaryHtml'), ctx);
  const quick = { key: 'line:q1', kind: 'quick', name: 'Black Silver', qty: 30, unitShort: 'sq ft', price: 300, sources: [{ id: 'q1', qty: 30, unitPrice: 10, price: 300 }] };
  const win = { key: 'w', kind: 'windows', name: 'Ceramic', qty: 42, unitShort: 'sq ft', price: 630, windows: [{ pricePerSqft: 15 }], sources: [] };
  ctx.groups = [{ key: 'solar', title: 'Солнцезащитная', lines: [quick, win], pending: [] }];
  const view = vm.runInContext(`proposalWizardSummaryHtml({ complexity: 'standard' }, groups, 930, 465, { name: 'Client' })`, ctx);
  assert.match(view, /Black Silver<\/b><small>Солнцезащитная · 30 sq ft · \$10\.00 \/ sq ft<\/small><\/span>\s*<b>\$300<\/b>/);
  assert.doesNotMatch(view, /\$300(\.00)? \/ sq ft/);
  assert.match(view, /42 sq ft · \$15\.00 \/ sq ft/);
  // The «Цена» step still edits a quick line's total (its «unit price» there is the total).
  assert.equal(vm.runInContext('projectLineUnitPrice({}, groups[0].lines[0])', ctx), 300);
});

// P0 round 7 (Codex review 6, minor): a measured line with a difficulty coefficient (x1.2) read
// «30 sq ft · $10 / sq ft» for $360 — the rate shown is the line's total per sq ft ($12).
test('round 7: the KP preview rate of a measured line includes the difficulty coefficient', () => {
  const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
  const ctx: any = {
    db: { settings: { complexityCoefs: { standard: 1, hard: 1.2 }, currency: '$' } }, state: { lang: 'en' }, T: String,
    fmtMoney: (n: number) => `$${Math.round(n * 100) / 100}`, academyEsc: String,
    projectLinePriceIsManual: () => false,
  };
  vm.createContext(ctx);
  vm.runInContext(fn(html, 'fmtMoneyCents') + fn(html, 'fmtSqftPrice') + fn(html, 'projectLineQtyText') + fn(stages, 'projectLinePriceInputMode') + fn(stages, 'projectLineUnitPrice') + fn(stages, 'proposalWizardSummaryHtml'), ctx);
  ctx.groups = [{ key: 'solar', title: 'Солнцезащитная', lines: [{ key: 'w', kind: 'windows', name: 'Ceramic', qty: 30, unitShort: 'sq ft', price: 360, windows: [{ pricePerSqft: 10 }], sources: [] }], pending: [] }];
  const view = vm.runInContext(`proposalWizardSummaryHtml({ complexity: 'hard' }, groups, 360, 180, { name: 'Client' })`, ctx);
  assert.match(view, /30 sq ft · \$12\.00 \/ sq ft/);
  assert.doesNotMatch(view, /\$10\.00 \/ sq ft/);
});

// Codex merge review (MINOR 3): the KP preview rounded to the dollar — $749.67 read «$750» and a
// positive sum below $0.50 read «$0». It is to the cent, like the header and the client KP.
test('merge review: the KP preview shows lines, total and deposit to the cent', () => {
  const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
  const ctx: any = {
    db: { settings: { complexityCoefs: { standard: 1 }, currency: '$' } }, state: { lang: 'en' }, T: String,
    fmtMoney: (n: number) => `$${Math.round(Number(n) || 0)}`, academyEsc: String,
    projectLinePriceIsManual: () => false,
  };
  vm.createContext(ctx);
  vm.runInContext(fn(html, 'fmtMoneyCents') + fn(html, 'fmtSqftPrice') + fn(html, 'projectLineQtyText') + fn(stages, 'projectLinePriceInputMode') + fn(stages, 'projectLineUnitPrice') + fn(stages, 'proposalWizardSummaryHtml'), ctx);
  ctx.groups = [{ key: 'solar', title: 'Солнцезащитная', lines: [
    { key: 'w', kind: 'windows', name: 'Ceramic', qty: 30, unitShort: 'sq ft', price: 749.67, windows: [{ pricePerSqft: 25 }], sources: [] },
    { key: 'line:s', kind: 'quantity', name: 'Silicone', qty: 1, unitShort: 'pc', price: 0.3, sources: [{ id: 's', qty: 1, unitPrice: 0.3, price: 0.3 }] },
  ], pending: [] }];
  const view = vm.runInContext(`proposalWizardSummaryHtml({ complexity: 'standard' }, groups, 749.97, 75, { name: 'Client' }, { newTotal: 750.4 })`, ctx);
  assert.match(view, /Ceramic<\/b>[\s\S]*?<b>\$749\.67<\/b>/);
  assert.match(view, /Silicone<\/b>[\s\S]*?<b>\$0\.30<\/b>/, 'a positive sum below $0.50 is not «$0»');
  assert.match(view, /<span>Итого \(утверждено\)<\/span><b>\$749\.97<\/b>/);
  assert.match(view, /Новый расчёт — ждёт подтверждения клиента<\/span><b>\$750\.40<\/b>/);
  assert.match(view, /Аванс при подписи \(от утверждённой суммы\)<\/span><b>\$75<\/b>/);
  assert.doesNotMatch(view, /<b>\$750<\/b>|<b>\$0<\/b>/);
});

// UI stage 1, Codex review r1 (b1): one rule of units, no price in the history, no edit of an
// excluded line, and the KP wizard checks the right before it draws anything.
test('one rule of units: a quick row is typed as its sum in the card, the wizard and the direction window', () => {
  const ctx = loadRow();
  vm.runInContext(['projectLinePriceInputMode', 'projectLineListPrice', 'projectLinePriceIsManual', 'projectPriceRowHtml'].map(n => fn(stages, n)).join(''), ctx);
  Object.assign(ctx, { projectLineQtyText: (line: any) => `${line.qty} ${line.unitShort || ''}`, fmtSqftPrice: (n: number) => `$${n}`, jsQuote: (v: unknown) => String(v) });
  const [win, qty, work, quick] = ctx.projectLines();
  assert.deepEqual({ ...ctx.projectLinePriceInputMode(quick) }, { sum: true, unit: '', label: 'Сумма, $' });
  assert.deepEqual({ ...ctx.projectLinePriceInputMode(work) }, { sum: true, unit: '', label: 'Сумма, $' });
  assert.deepEqual({ ...ctx.projectLinePriceInputMode({ ...work, unitPriced: true, unitShort: 'sq ft' }) }, { sum: false, unit: 'sq ft', label: '$ / sq ft' });
  assert.deepEqual({ ...ctx.projectLinePriceInputMode(win) }, { sum: false, unit: 'sq ft', label: '$ / sq ft' });
  assert.deepEqual({ ...ctx.projectLinePriceInputMode(qty) }, { sum: false, unit: 'шт', label: '$ / шт' });
  // The direction window: the quick row (100 sq ft, $600) reads «Сумма, $» with the sum in the field.
  const row = ctx.projectPriceRowHtml(ctx.order, 'smart', quick);
  assert.match(row, /<span>Сумма, \$<\/span><input[^>]*value="600"[^>]*aria-label="Сумма: Smart PDLC"/);
  assert.doesNotMatch(row, /\$ \/ sq ft/);
  // Typing «10» there is $10 for the whole service, as the label says — not $10 per sq ft.
  assert.equal(ctx.projectSetLinePrice('o', 'f', '10'), true);
  assert.equal(ctx.quick.price, 10);
  // A window row keeps its rate label.
  assert.match(ctx.projectPriceRowHtml(ctx.order, 'film', win), /<span>Цена, \$ \/ sq ft<\/span>/);
  // All editors read the one helper.
  for (const name of ['renderProjectCardServices', 'proposalWizardHtml', 'projectPriceRowHtml', 'proposalWizardSummaryHtml']) assert.match(fn(stages, name), /projectLinePriceInputMode\(line\)/, name);
});

test('the price change goes into the history without the amount', () => {
  const ctx = loadRow();
  assert.equal(ctx.projectSetLinePrice('o', 'k', '250'), true);
  assert.deepEqual(ctx.calls.filter((c: string) => c.startsWith('estimate:')), ['estimate:Изменена цена «Демонтаж»']);
  assert.doesNotMatch(fn(stages, 'projectSetLinePrice'), /projectEstimateMarkChanged\([^)]*fmtMoney/);
});

test('an excluded direction\'s line is not priced: no field in the card, the setter refuses', () => {
  const ctx = loadRow();
  ctx.projectLines()[1].excluded = true;
  assert.equal(ctx.projectSetLinePrice('o', 'q', '7'), false);
  assert.match(ctx.calls[0], /^alert:Цена «Электрика» не сохранена: направление исключено из расчёта и КП/);
  assert.equal(ctx.qty.unitPrice, 5);
  assert.ok(!ctx.calls.includes('save'));
  assert.match(fn(stages, 'renderProjectCardServices'), /const priceEditable = edit && !line\.excluded && line\.kind !== 'included'/);
});

test('the KP wizard refuses a user without the right before it draws prices', () => {
  const calls: string[] = [];
  const ctx: any = vm.createContext({
    state: { _proposalWizard: { oid: 'o', step: 'compose' }, modal: 'wizard' }, getOrder: () => ({ id: 'o' }),
    orderUserCanSeeMoney: () => false, currentUser: () => ({ role: 'installer' }), alert: (m: string) => calls.push('alert:' + m),
    closeProposalWizard: () => { calls.push('close'); ctx.state.modal = ''; ctx.state._proposalWizard = null; },
    projectSetLinePrice: () => calls.push('set'), proposalWizardHtml: () => { calls.push('draw'); return 'wizard:compose'; }, render: () => calls.push('render'),
  });
  vm.runInContext(fn(stages, 'proposalWizardSetPrice'), ctx);
  assert.equal(ctx.proposalWizardSetPrice('o', 'f', '900'), false);
  assert.deepEqual(calls, ['alert:Цена не сохранена: цены этого проекта видят и меняют владелец и ответственный менеджер.', 'close']);
  assert.equal(ctx.state.modal, '');
});
