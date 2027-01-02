import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
const start = stages.indexOf('function projectOwnerFinanceHtml(');
const source = stages.slice(start, stages.indexOf('\n}\n', start) + 3);
function fixture() {
  let missing: string[] = [];
  let historicPaid = false;
  let receiptAmount = 250;
  let allowed = true;
  const esc = (v: unknown) => String(v ?? '').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const context: any = vm.createContext({
    orderUserCanSeeInternalEconomics: () => allowed,
    orderRevenue: () => 1000, orderPaidTotal: () => receiptAmount, orderPaidBeforeCrm: () => historicPaid,
    orderClientOwes: () => true, orderDebt: () => historicPaid ? 0 : 750,
    orderPSS: () => ({ film: 100, installers: 200, manager: 50, total: 400 }),
    historyEconomics: () => ({ film: 100, staff: 200, labor: 30, managerPay: 50, managerName: 'Danil', road: 10, cost: 350, crew: [], filmGaps: [] }),
    orderInstallerPayoutBreakdown: () => ({ byInstaller: [{name:'Rinat',amount:125},{name:'Nurik',amount:75}] }),
    getUser: () => ({name:'Danil'}), calcFilmPlan: () => ({consumedSqft:35}),
    projectMissingCosts: () => missing, orderFilmPriceGaps: () => [],
    projectIsSoldForMargin: () => true, CLOSED_PROJECT_STATUSES: ['completed'],
    fmtMoneyCents: (amount: number) => '$' + amount.toFixed(2), academyEsc: esc,
    projectFeedBtn: () => '<button>Расходы / расчёт</button>',
  });
  vm.runInContext(source, context);
  return { render: (role = 'owner', historical = false, paid = 250, compact = false) => context.projectOwnerFinanceHtml({id:'order',status:'completed',paid}, {role}, {historical, compact}),
    setMissing: (v: string[]) => { missing = v; }, setHistoricPaid: () => { historicPaid = true; receiptAmount = 0; },
    deny: () => { allowed = false; } };
}
test('owner sees price, recorded money, debt, film, named crew, manager and full cost without recalculating payroll', () => {
  const card = fixture().render();
  for (const phrase of ['$1000.00','$250.00','$750.00','35.0 sqft','$100.00','$200.00','Danil','$50.00','$400.00','$600.00','60.0%','Rinat: $125.00','Nurik: $75.00']) assert.ok(card.includes(phrase), phrase);
  assert.match(card,/Начисления/);
  assert.match(card,/не означают выплату/);
});
test('no financial HTML for non-owners or denied project access', () => {
  const f = fixture();
  for (const role of ['manager','measurer','installer','client']) assert.equal(f.render(role), '');
  f.deny(); assert.equal(f.render(), '');
});
test('incomplete expenses and historical paid marker do not claim bank receipts or confirmed profit', () => {
  const f = fixture(); f.setMissing(['плёнка']); f.setHistoricPaid();
  const card = f.render('owner',true,0);
  assert.match(card,/До CRM/);
  assert.match(card,/Неполные затраты: плёнка/);
  assert.match(card,/не подтверждённая прибыль/);
  assert.match(card,/\$410\.00/);
  assert.match(card,/\$590\.00/);
  assert.doesNotMatch(card,/Расчётная прибыль до налога/);
});
test('same overview is present on the working and historical cards, not client documents', () => {
  assert.match(html,/internalEconomics && typeof projectOwnerFinanceHtml === 'function' \? projectOwnerFinanceHtml\(o, user, \{ historical: projectIsHistory\(o\), compact: true \}\)/);
  assert.match(stages,/owner && !draft \? projectOwnerFinanceHtml\(o, currentUser\(\), \{ historical: !liveEdit \}\)/);
  assert.match(html,/html\[data-rp-crm-theme="emerald"\] \.rp-owner-finance/);
  assert.match(html,/grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
});

test('V2 owner compact header opens the same breakdown, and missing costs never masquerade as profit', () => {
 const f=fixture();const card=f.render('owner',false,250,true);assert.match(card,/data-project-owner-summary="cost"/);assert.match(card,/data-project-owner-summary="profit"/);assert.match(card,/<details class="project-owner-breakdown">/);assert.equal(f.render('manager',false,250,true),'');f.setMissing(['плёнка']);assert.match(f.render('owner',false,250,true),/Нет полного расчёта/);
});
