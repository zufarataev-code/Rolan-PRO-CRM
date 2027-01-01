import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Owner, 2026-12-21: the sum typed in «Монтажникам за услугу» is what the whole crew gets for that
// service. The installer cabinet's service share (one share for Works, Today, Week, payroll and the
// project's cost) must use it instead of quantity × rate × coefficient.
const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
const fn = (src: string, name: string) => { const a = src.indexOf(`function ${name}(`); assert.ok(a >= 0, name); return src.slice(a, src.indexOf('\n}\n', a) + 3); };

type Row = Record<string, any>;
const offerings: Row = { decor: { id: 'decor', installerRatePerSqft: 5 }, zone: { id:'zone', installerRatePerSqft:25 } };

function load(order: Row) {
  const users: Row[] = [
    { id: 'a', role: 'installer', payConfig: { type: 'per_sqft' } },
    { id: 'b', role: 'installer', payConfig: { type: 'per_sqft' } },
  ];
  const ctx: any = vm.createContext({
    db: { settings: { seniorInstallerBonusPct: 10, complexityCoefs: { standard: 1 } } },
    getUser: (id: string) => users.find(u => u.id === id),
    projectStages: () => [],
    measureAllWindows: () => [],
    projectServiceCrew: (o: Row) => o.installerIds,
    windowActualAreaSqft: (w: Row) => w.sqft,
    installerRateForWindow: () => 0,
    serviceOffering: (id: string) => offerings[id],
    serviceOfferingInstallerRate: (line: Row) => offerings[line.offeringId]?.installerRatePerSqft || 0,
    installerAdditionalWorkRate: () => 0,
    projectServiceGroups: (o: Row) => o.extraServices.map((line: Row) => ({ id: `line:${line.id}`, windows: [], lines: [line] })),
    projectServiceAssignment: (o: Row) => ({ installationAt: o.installationAt }),
    projectQuickLines: () => [],
    // Like the CRM's projectLines(): the owner's typed sum stays on the source row.
    projectLines: (o: Row) => o.extraServices.map((line: Row) => ({
      name: line.offeringId, offeringId: line.offeringId, windows: [], sources: [line],
      installerIds: line.installerIds || o.installerIds, qty: line.qty, unit: 'sqft', unitShort: 'sq ft',
    })),
    installerRateForQuickLine: () => 0,
    orderRevenue: () => 0,
  });
  vm.runInContext(['projectLineManualInstallerPay', 'installerPayRules', 'installerComplexityFactor', 'payrollPieceRateOn', 'installerFrenchFactor', 'installerWindowPayFactor', 'installPlanEnd', 'installPlanDayKeys', 'installServiceDays', 'installTripCount',
    'installerWorkLinePay', 'orderAdditionalWorkPayoutForUser', 'orderQuickInstallerPayoutForUser', 'orderInstallerBrigadeBase', 'installerTravel',
    'installerVisitExtras', 'payrollLineKind', 'installerStaffCrew', 'installerLineContractorOnly', 'installerLineCoefficient', 'installerLineRate', 'installerServiceShareLines', 'installerServiceShare', 'orderInstallerPayoutForUser'].map(name => fn(stages, name)).join('\n') + fn(html, 'installerSeniorFactor'), ctx);
  return ctx;
}

const order = (manual?: number) => ({
  installerIds: ['a', 'b'], installationAt: '2026-11-02T09:00', travel: {},
  extraServices: [{ id: 's', offeringId: 'decor', qty: 100, ...(manual === undefined ? {} : { installerPayManual: manual }) }],
});
const crewTotal = (ctx: any, o: Row) => Math.round((ctx.orderInstallerPayoutForUser(o, 'a') + ctx.orderInstallerPayoutForUser(o, 'b')) * 100) / 100;

test('a typed crew sum replaces quantity × rate in the project cost and in each share', () => {
  const o = order(900);
  const ctx = load(o);
  assert.equal(crewTotal(ctx, o), 900, 'the crew costs the typed 900, not 100 × $5 = 500');
  assert.equal(ctx.installerServiceShare(o, 'a'), 450);
  const [line] = ctx.installerServiceShareLines(o, 'a');
  assert.equal(line.total, 900);
  assert.equal(line.coef, 1);
  assert.equal(line.manual, true);
});

test('without a typed sum the service still pays quantity × rate', () => {
  const o = order();
  const ctx = load(o);
  assert.equal(crewTotal(ctx, o), 500);
  assert.equal(ctx.installerServiceShareLines(o, 'a')[0].manual, false);
});

test('a typed zero means the service itself adds nothing to the share', () => {
  const o = order(0);
  const ctx = load(o);
  assert.equal(ctx.installerServiceShare(o, 'a'), 0, 'the visit minimum is a separate rule and is not tested here');
});

test('contractor work still pays the staff installer nothing, typed sum or not', () => {
  const o = { ...order(900), extraServices: [{ id: 's', offeringId: 'decor', qty: 100, installerPayManual: 900, contractorPayout: 300 }] };
  const ctx = load(o);
  // projectLines carries contractorPayout on the line in the CRM; mirror that here.
  ctx.projectLines = (x: Row) => x.extraServices.map((line: Row) => ({ name: 'decor', offeringId: 'decor', windows: [], sources: [line], installerIds: x.installerIds, qty: line.qty, contractorPayout: line.contractorPayout }));
  assert.equal(crewTotal(ctx, o), 0);
});


test('three connected Smart zones at $25 per crew, split across two assigned installers', () => {
  const o={...order(),extraServices:[{id:'z',offeringId:'zone',qty:3}]};
  const ctx=load(o);
  assert.equal(ctx.installerServiceShare(o,'a'),37.5);
  assert.equal(ctx.installerServiceShare(o,'b'),37.5);
  assert.equal(ctx.installerServiceShareLines(o,'a')[0].total,75);
  const manualZero={...o,extraServices:[{id:'z',offeringId:'zone',qty:3,installerPayManual:0}]};
  assert.equal(ctx.installerServiceShare(manualZero,'a'),0,'explicit owner override stays intact');
});
