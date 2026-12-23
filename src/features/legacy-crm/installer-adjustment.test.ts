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
  vm.runInContext(['installerAdjustmentRows', 'installerAdjustmentTotal', 'payrollAdjustmentItems', 'payrollAddExtras'].map(name => fn(stages, name)).join('\n'), ctx);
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
  assert.match(html, /installerAdjustmentPanelHtml/);
  assert.match(stages, /installerAdjustmentPanelHtml\(o\)/);
  assert.match(html, /Доплата:/);
  assert.match(html, /seniorInstallerBonusEnabled !== true/);
});
