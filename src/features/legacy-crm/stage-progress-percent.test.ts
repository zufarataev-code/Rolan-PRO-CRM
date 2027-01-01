import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Owner, 2026-12-20: «этапы проекта должны иметь цветовой индикатор на каждом этапе… от 0 до 100».
// Each stage's line fills 0–100% in its own colour, and the project shows its overall percent.
const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
type Row = Record<string, any>;
const slice = (from: string, to: string) => {
  const start = html.indexOf(from);
  assert.ok(start >= 0, from);
  const end = html.indexOf(to, start + from.length);
  assert.ok(end > start, to);
  return html.slice(start, end);
};

function load(proposal: Row | null = null, step = 2, revenue = 0, paid = 0) {
  const context: any = vm.createContext({
    Math, Date,
    getOrderStatus: () => ({ step }),
    projectProductionPrepared: () => false,
    PROJECT_PRE_PROPOSAL_STATUSES: ['new', 'consultation_scheduled', 'measurement_scheduled', 'measurement_done'],
    projectStagePastMeasurement: () => false,
    orderNeedsMeasurements: () => true,
    projectHasScheduledVisit: () => true,
    currentUser: () => ({ role: 'manager' }),
    measureAllWindows: (o: Row) => o.windows || [],
    orderUserCanSeeMoney: () => true,
    getPremiumProposalByOrder: () => proposal,
    orderPaidTotal: () => paid,
    orderRevenue: () => revenue,
    T: (key: string) => key,
    academyEsc: (v: unknown) => String(v ?? ''),
    fmtDateTime: String, fmtMoneyCents: (v: number) => `$${v}`, fmtInstallSpan: () => '',
    projectWindowsWord: () => 'окон', projectAreaSqftTotal: () => 10, orderActualAreaSqft: () => 10,
  });
  vm.runInContext(slice('function renderOrderCleanProgress(o) {', 'function clientSocialHandle('), context);
  return context;
}
const pcts = (out: string) => [...out.matchAll(/data-stage-percent="(\d*)"/g)].map(m => m[1]);

test('passed stages are 100%, the current one shows its own percent, later ones 0%', () => {
  const c = load(null, 2);
  const out = c.renderOrderCleanProgress({ id: 'o', status: 'measurement_scheduled', consultationAt: '2026-12-01T10:00:00Z', measurementAt: '2026-12-01T10:00:00Z', windows: [1, 2, 3] });
  assert.deepEqual(pcts(out), ['100', '100', '70', '0', '0', '0', '0', '0', '0']);
  assert.match(out, /--stage:#ac8dfe;--stage-pct:70%/, 'the measurement line fills 70% in its V2 reference colour');
  assert.deepEqual([...out.matchAll(/--stage:(#[0-9a-f]+);--stage-pct:/g)].map(m => m[1]), ['#8d9ba0','#32bde6','#ac8dfe','#ffc351','#bd8df1','#35d6a2','#d9c55c','#e88bae','#5adb9d']);
  assert.match(out, /3 окон · 10 sq ft · 70%/, 'the current stage names its percent');
  assert.match(out, /Проект выполнен на <b>30%<\/b>/, '(100+100+70)/9 = 30');
  assert.match(out, /этап 3 из 9/);
  assert.match(out, /<span class="order-clean-stage-btn-fill"><\/span>/);
});

test('the proposal stage follows the proposal: draft 20, link 40, sent 60, viewed 80, signed 100', () => {
  const c = load();
  for (const [p, want] of [[null, 0], [{ status: 'Draft' }, 20], [{ status: 'Draft', publishedAt: 'x' }, 40], [{ status: 'Sent' }, 60], [{ status: 'Viewed' }, 80], [{ status: 'Accepted' }, 100]] as const) {
    assert.equal(c.projectStageCurrentPercent({}, 3, { proposal: p }), want);
  }
});

test('a closed project (completed) fills the last stage and shows 100%', () => {
  const c = load(null, 8);
  for (const status of ['completed', 'review_received']) {
    assert.equal(c.projectStageCurrentPercent({ status }, 8, {}), 100, status);
  }
  assert.equal(c.projectStageCurrentPercent({ status: 'payment_received' }, 8, {}), 0);
  const out = c.renderOrderCleanProgress({ id: 'o', status: 'completed', windows: [1] });
  assert.match(out, /Проект выполнен на <b>100%<\/b>/);
});

test('payment is the paid share of the sum; a skipped stage is left out of the project percent', () => {
  const c = load(null, 7, 2000, 500);
  assert.equal(c.projectStageCurrentPercent({}, 7, { paidTotal: 500 }), 25);
  assert.equal(c.projectStageCurrentPercent({}, 7, { paidTotal: 5000 }), 100);
  const skip = load(null, 0);
  const out = skip.renderOrderCleanProgress({ id: 'o', status: 'new' });
  const list = pcts(out);
  assert.equal(list[1], '', 'consultation is «не нужен»: no percent');
  assert.match(out, /этап 2 из 8/, 'the skipped consultation is not counted');
});

test('the fill is drawn in the live CRM style: stage colour, white on the filled current button', () => {
  assert.match(html, /\.order-clean-stage-btn-fill \{ display:block; height:100%; width: var\(--stage-pct, 0%\); background: var\(--stage\)/);
  assert.match(html, /\.order-clean-stage-btn\.current \.order-clean-stage-btn-fill \{ background:#fff; \}/);
});


test("reference Pulse uses exactly the existing progress model, including skipped stages", () => {
  const c = load(null, 2);
  const order = { id:'o', status:'measurement_scheduled', consultationAt:'2026-12-01T10:00:00Z', measurementAt:'2026-12-01T10:00:00Z', windows:[1,2,3] };
  const model = c.renderOrderCleanProgress(order,{model:true});
  assert.equal(model.overall,30);
  assert.equal(model.position,3);
  assert.equal(model.count,9);
  assert.equal(model.label,'stepMeasurement');
  assert.match(c.renderOrderCleanProgress(order),/data-project-progress="30"/);
  const skipped = load(null,0).renderOrderCleanProgress({id:'o',status:'new'},{model:true});
  assert.equal(skipped.count,8);
});


test('reference Pulse uses same actual stage colour as the highlighted chevron for all nine stages', () => {
  const expected=['#19bfae','#377cf4','#f7bb37','#ff9a1e','#a855f7','#22c55e','#38bdf8','#22c99a','#14b8a6'];
  for (const [index,step,status] of [[0,0,'new'],[1,1,'consultation_scheduled'],[2,2,'measurement_scheduled'],[3,3,'proposal_sent'],[4,3,'proposal_accepted'],[5,4,'installation_scheduled'],[6,5,'act_signed'],[7,6,'payment_received'],[8,7,'completed']] as const) {
    const ctx=load(null,step);
    const o={id:'o',status,consultationAt:'2026-12-01T10:00:00Z',measurementAt:'2026-12-01T10:00:00Z',windows:[1]};
    const model=ctx.renderOrderCleanProgress(o,{model:true,reference:true});
    const html=ctx.renderOrderCleanProgress(o,{reference:true});
    assert.equal(model.hue,expected[index],status);
    assert.match(html,new RegExp('order-clean-stage-btn current" style="--stage:'+model.hue),status);
  }
  const historic=load(null,4).renderOrderCleanProgress({id:'o',status:'installation_done'},{model:true,reference:true,historical:true});
  assert.equal(historic.hue,'#22c55e');
  for(const [step,status,hue] of [[7,'completed','#14b8a6'],[6,'payment_received','#22c99a'],[3,'proposal_accepted','#ff9a1e']] as const) {
    assert.equal(load(null,step).renderOrderCleanProgress({id:'o',status},{model:true,reference:true,historical:true}).hue,hue);
  }
});
