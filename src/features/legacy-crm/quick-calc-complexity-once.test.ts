import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// A project priced with the quick sq ft calculation pays the crew quantity × rate × complexity,
// with the complexity coefficient applied once. Since #928 every service is paid through the
// installer's service share (quantity × rate × the line's coefficient ÷ its crew).
const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
const fn = (src: string, name: string) => { const a = src.indexOf(`function ${name}(`); assert.ok(a >= 0, name); return src.slice(a, src.indexOf('\n}\n', a) + 3); };

type Row = Record<string, any>;

function load(order: Row, settings: Row = {}) {
  const users: Row[] = [
    { id: 'a', role: 'installer', payConfig: { type: 'per_sqft' } },
    { id: 'b', role: 'installer', payConfig: { type: 'per_sqft' } },
  ];
  const ctx: any = vm.createContext({
    db: { settings: { seniorInstallerBonusPct: 10, complexityCoefs: { standard: 1, scaffold: 1.35 }, ...settings } },
    getUser: (id: string) => users.find(u => u.id === id),
    projectStages: () => [],
    measureAllWindows: () => [],
    projectServiceCrew: (o: Row) => o.installerIds,
    windowActualAreaSqft: () => 0,
    installerRateForWindow: () => 0,
    serviceOffering: () => null,
    serviceOfferingInstallerRate: () => 0,
    installerAdditionalWorkRate: () => 0,
    projectServiceGroups: (o: Row) => [{ id: 'quick', windows: [], lines: o.quickLines }],
    projectServiceAssignment: (o: Row) => ({ installationAt: o.installationAt }),
    projectQuickLines: (o: Row) => o.quickLines,
    projectLines: (o: Row) => o.quickLines.map((line: Row) => ({ ...line, name: 'Плёнка', windows: [], sources: [line], unitShort: 'sq ft' })),
    installerRateForQuickLine: (_u: Row, line: Row) => line.rate,
    orderRevenue: () => 0,
  });
  vm.runInContext(['installerPayRules', 'installerComplexityFactor', 'payrollPieceRateOn', 'installerFrenchFactor', 'installerWindowPayFactor', 'installPlanEnd', 'installPlanDayKeys', 'installServiceDays', 'installTripCount',
    'installerWorkLinePay', 'orderAdditionalWorkPayoutForUser', 'orderQuickInstallerPayoutForUser', 'orderInstallerBrigadeBase', 'installerTravel',
    'installerVisitExtras', 'payrollLineKind', 'installerStaffCrew', 'installerLineContractorOnly', 'installerLineCoefficient', 'installerLineRate',
    'installerServiceShareLines', 'installerServiceShare', 'installerTypedServiceShare', 'orderInstallerPayoutForUser'].map(name => fn(stages, name)).join('\n') + fn(html, 'installerSeniorFactor'), ctx);
  const round = (n: number) => Math.round(n * 100) / 100;
  return { pay: (id: string) => round(ctx.orderInstallerPayoutForUser(order, id)), lines: (id: string) => ctx.installerServiceShareLines(order, id) };
}

const quickOrder = (installerIds: string[], complexity: string) => ({
  installerIds, complexity, installationAt: '2026-12-18T09:00', extraServices: [], travel: { miles: 5, minutes: 10 },
  quickLines: [{ id: 'q1', quickProjectLine: true, unit: 'sqft', qty: 200, rate: 2.5, installerIds }],
});

test('quick sq ft line on scaffold: 200 sq ft × $2.50 × the coefficient is paid once, not twice', () => {
  const { pay, lines } = load(quickOrder(['a'], 'scaffold'));
  // The service share takes the complexity once: 200 × 2.5 × 1.2 = 600 (twice would be 720).
  assert.equal(pay('a'), 600);
  assert.deepEqual(lines('a').map((line: Row) => [line.qty, line.rate, line.coef, line.total]), [[200, 2.5, 1.2, 600]]);
});

test('quick sq ft line split between two installers keeps the single coefficient', () => {
  const { pay } = load(quickOrder(['a', 'b'], 'scaffold'));
  assert.equal(pay('a'), 300);
  assert.equal(pay('b'), 300);
});

test('a standard quick project is unchanged', () => {
  const { pay } = load(quickOrder(['a'], 'standard'));
  assert.equal(pay('a'), 500);
});
