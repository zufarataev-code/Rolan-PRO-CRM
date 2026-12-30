import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { ENTITY_TOKENS } from './entity-tokens';
import { stageNeon } from '../crm-shell/stage-neon';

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
    Math, Date, RP_ENTITY: ENTITY_TOKENS,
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
  assert.match(out, new RegExp('--stage:' + stageNeon('measure', '') + ';--stage-pct:70%'), 'the measurement line fills 70% in the same neon colour as the board');
  assert.deepEqual([...out.matchAll(/--stage:(#[0-9a-fA-F]+);--stage-pct:/g)].map(m => m[1]), ['lead','consult','measure','proposal','production','install','act','payment','done'].map(k => stageNeon(k, 'missing')));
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
