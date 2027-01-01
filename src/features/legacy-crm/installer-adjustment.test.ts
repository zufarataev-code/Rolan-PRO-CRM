import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');

function fn(src: string, name: string) {
  const start = src.indexOf(`function ${name}(`);
  const end = src.indexOf('\n}\n', start);
  assert.ok(start >= 0 && end > start, name);
  return src.slice(start, end + 3);
}

test('a cash adjustment stays in the week and is already marked paid', () => {
  const order = {
    id: 'o1', number: 'R-1',
    installerAdjustments: [
      { id: 'a1', userId: 'nurik', amount: 40, date: '2026-12-18', reason: 'Первый день, демонтаж', alreadyPaid: true },
      { id: 'a2', userId: 'rinat', amount: 40, date: '2026-12-18', reason: 'Первый день, демонтаж', alreadyPaid: false },
      { id: 'a3', userId: 'nurik', amount: 15, date: '2026-12-18', reason: 'архив', archived: true },
    ],
  };
  const ctx: any = vm.createContext({
    db: { orders: [order] },
    payrollPaidForAccrual: () => 0,
    payrollWeeklyMinimumItems: () => [],
    payrollBonusItems: () => [],
  });
  vm.runInContext(['installerAdjustmentRows', 'installerAdjustmentTotal', 'installerAdjustmentWhen', 'payrollAdjustmentItems', 'payrollAddExtras'].map(name => fn(stages, name)).join('\n'), ctx);
  assert.equal(ctx.installerAdjustmentTotal(order), 80);
  assert.equal(ctx.installerAdjustmentTotal(order, 'nurik'), 40);
  const nurik = ctx.payrollAddExtras({ id: 'nurik' }, new Date('2026-12-14'), new Date('2026-12-20T23:59:59'), ctx.db.orders, { total: 100, breakdown: [] });
  assert.equal(nurik.total, 140);
  assert.equal(nurik.breakdown[0].paid, true);
  assert.match(nurik.breakdown[0].label, /уже выдано наличными/);
  const rinat = ctx.payrollAddExtras({ id: 'rinat' }, new Date('2026-12-14'), new Date('2026-12-20T23:59:59'), ctx.db.orders, { total: 100, breakdown: [] });
  assert.equal(rinat.breakdown[0].paid, false);
});

test('an installer sees only their own adjustment amount', async () => {
  const { createFieldWorkspace } = await import('./field-workspace');
  const { ROLE_CODES } = await import('../../lib/auth/constants');
  const field = createFieldWorkspace({
    users: [{ id: 'nurik', role: 'installer' }, { id: 'rinat', role: 'installer' }],
    clients: [],
    orders: [{
      id: 'o1', installerIds: ['nurik', 'rinat'],
      installerAdjustments: [
        { id: 'a1', userId: 'nurik', amount: 40, date: '2026-12-22', reason: 'демонтаж', alreadyPaid: true },
        { id: 'a2', userId: 'rinat', amount: 40, date: '2026-12-22', reason: 'демонтаж', alreadyPaid: true },
      ],
    }],
    settings: { seniorInstallerBonusEnabled: false },
  }, [ROLE_CODES.INSTALLER], ['nurik']);
  const orders = field.orders as Array<{ installerAdjustments: Array<Record<string, unknown>> }>;
  assert.deepEqual(orders[0].installerAdjustments, [
    { id: 'a1', userId: 'nurik', amount: 40, date: '2026-12-22', reason: 'демонтаж', alreadyPaid: true },
  ]);
});

test('the project card and the installer breakdown name the adjustment', () => {
  assert.match(stages, /\+ Доплата монтажнику/);
  assert.match(stages, /installerAdjustmentPanelHtml/); // the panel now lives inside the project feed
  assert.match(stages, /installerAdjustmentPanelHtml\(o\)/);
  assert.match(html, /Доплата:/);
  assert.match(html, /seniorInstallerBonusEnabled !== true/);
  assert.match(stages, /formatAdjustmentDateRu/);
  assert.match(stages, /adjust-search/);
  assert.match(stages, /Каждому:/);
  assert.doesNotMatch(stages, /<b>\$\{academyEsc\(user\?\.name \|\| 'Монтажник'\)\}<\/b> · \$\{fmtMoney/);
  const phoneOnly = html.indexOf("@media (max-width:768px)");
  const phoneClose = html.indexOf("\n  }\n    .installer-adjust {", phoneOnly);
  const adjustCss = html.indexOf(".installer-adjust-person input[type=\"checkbox\"]");
  assert.ok(phoneClose > phoneOnly && adjustCss > phoneClose, "desktop dialog styles sit outside the phone-only measure sheet");
});

test('a Monday adjustment stays in the Los Angeles payroll week', () => {
  const order = {
    id: 'o1', number: 'R-1',
    installerAdjustments: [{ id: 'a1', userId: 'nurik', amount: 40, date: '2026-12-21', reason: 'демонтаж', alreadyPaid: false }],
  };
  const ctx: any = vm.createContext({ db: { orders: [order] } });
  vm.runInContext(['installerAdjustmentRows', 'installerAdjustmentWhen', 'payrollAdjustmentItems'].map(name => fn(stages, name)).join('\n'), ctx);
  const start = new Date('2026-12-21T08:00:00.000Z');
  const end = new Date('2026-12-28T07:59:59.999Z');
  assert.equal(ctx.payrollAdjustmentItems({ id: 'nurik' }, start, end).length, 1);
  assert.equal(ctx.payrollAdjustmentItems({ id: 'nurik' }, new Date('2026-12-14T08:00:00.000Z'), new Date('2026-12-21T07:59:59.999Z')).length, 0);
});

test('the live payout breakdown includes the extra payment', () => {
  assert.match(stages, /function orderInstallerPayoutBreakdown\(o\) \{\n  const adjustments = typeof installerAdjustmentTotal/);
});

test('field roles do not receive another installer adjustment in the timeline', async () => {
  const { createFieldWorkspace } = await import('./field-workspace');
  const { ROLE_CODES } = await import('../../lib/auth/constants');
  const field = createFieldWorkspace({
    users: [{ id: 'nurik', role: 'installer' }, { id: 'rinat', role: 'installer' }],
    clients: [],
    orders: [{
      id: 'o1', installerIds: ['nurik', 'rinat'],
      installerAdjustments: [{ id: 'a2', userId: 'rinat', amount: 40, date: '2026-12-22', reason: 'демонтаж' }],
      timeline: [{ at: '2026-12-22T10:00:00.000Z', key: 'installer_adjustment_added', note: 'демонтаж · 40' }],
    }],
  }, [ROLE_CODES.INSTALLER], ['nurik']);
  const orders = field.orders as Array<{ timeline: Array<{ key: string }>; installerAdjustments: unknown[] }>;
  assert.deepEqual(orders[0].timeline, []);
  assert.deepEqual(orders[0].installerAdjustments, []);
  assert.doesNotMatch(JSON.stringify(field), /"amount":40/);
});

test('the extra-payment picker keeps active installers and contractors', () => {
  const ctx: any = vm.createContext({
    db: {
      users: [
        { id: 'owner', role: 'owner', name: 'Owner', active: true },
        { id: 'rinat', role: 'installer', name: 'Ринат', active: true },
        { id: 'gone', role: 'installer', name: 'Архив', active: false },
        { id: 'qa', role: 'installer', name: 'QA Diag Installer', email: 'qa-diag-installer@example.com', active: true },
      ],
    },
    getUser: (id: string) => ctx.db.users.find((user: { id: string }) => user.id === id),
    userHasRole: (user: { role: string }, role: string) => user.role === role,
    historyServiceProviders: () => [{ id: 'c1', name: 'Иван Электрик' }],
    academyEsc: (value: string) => value,
    installerAdjustmentRows: () => [],
  });
  vm.runInContext(['installerAdjustmentQaPerson', 'installerAdjustmentPersonName', 'installerAdjustmentCandidates'].map(name => fn(stages, name)).join('\n'), ctx);
  const names = ctx.installerAdjustmentCandidates({ installerIds: ['rinat'] }, null).map((person: { name: string }) => person.name);
  assert.equal(names.join('|'), 'Ринат|Иван Электрик');
});
