import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { composeEngineSource, runCrmEngine } from '../crm-shell/engine';
import { withoutOwnerMoney } from './owner-money';

const source=composeEngineSource();const owner={legacyUserIds:['u_o1'],role:'owner' as const,timeZone:'America/Los_Angeles'};
const seed:any=runCrmEngine(null,owner,{model:'overview'},new vm.Script(source+'\ncrmShellRun=function(){seedDemo();migrateSchema();return JSON.stringify(db)};'));
function fixture(expenses:any[],payments:any[]) {
  const data=structuredClone(seed);
  data.users.push({id:'manager-fixture',name:'Manager',role:'manager',active:true,payConfig:{type:'commission',commissionPct:5,commissionBase:'gross'}});
  data.orders=[{id:'audit',number:'TEST ONLY',clientId:data.clients[0].id,managerId:'manager-fixture',status:'completed',quickEntry:true,historyMode:true,quickProjectImportedCompleted:true,serviceType:'solar_film',complexity:'standard',measurements:{rooms:[]},extraServices:[{id:'q',quickProjectLine:true,unit:'fixed',qty:1,price:1000}],extraExpenses:expenses,installerIds:[],payments:[],timeline:[],installationDoneAt:'2026-12-21T23:00:00Z',actSignedAt:'2026-12-21T23:00:00Z'}];
  data.finance.transactions=payments.map((p,i)=>({id:'tx'+i,type:'expense',scope:'business',orderId:'audit',category:'project_expense',date:'2026-12-21',...p}));
  return data;
}
const calcScript=new vm.Script(source+`
crmShellRun=function(input){const {payload,viewer}=JSON.parse(input);db=payload;migrateSchema();state.currentUserId=viewer.legacyUserIds[0];state.lang='ru';const o=db.orders[0], h=historyEconomics(o),cost=orderPSS(o);return JSON.stringify({direct:projectFinanceDirectCost(o),basis:projectFinanceExpenseBasis(o),historyMaterials:h.materials,unassigned:h.unassigned,historyGross:h.gross,manual:cost.manual,gas:cost.gas,rent:cost.rent,consumables:cost.consumables,commissionGross:orderGrossProfitForCommission(o)});}
`);
const read=(data:any,viewer:any=owner):any=>runCrmEngine(data,viewer,{model:'overview'},calcScript);
test('planned $100 and two linked actual settlements totaling $150 become one $150 expense, not $100 or $250',()=>{
  const data=fixture([{id:'a',type:'delivery',amount:100,projectDirect:true}],[{projectExpenseId:'a',amount:90},{projectExpenseId:'a',amount:60},{projectExpenseId:'a',scope:'personal',amount:1000}]);
  const before=JSON.stringify(data),r=read(data);
  assert.equal(r.basis.rows[0].plannedAmount,100);assert.equal(r.basis.rows[0].paidAmount,150);
  assert.equal(r.direct,150);assert.equal(r.manual,150);assert.equal(r.historyMaterials,150);
  assert.equal(r.historyGross,850);assert.equal(r.commissionGross,850);
  const manager={legacyUserIds:['manager-fixture'],role:'manager' as const,timeZone:'America/Los_Angeles'};
  const own=read(withoutOwnerMoney(data,['manager-fixture']),manager);
  assert.equal(own.commissionGross,r.commissionGross,'manager own project cost basis stays while bank data stays private');
  assert.equal(JSON.stringify(data),before,'calculation is read only');
});
test('gas, rent, supplies and direct expense each count once; additional paid amounts are not lost',()=>{
  const data=fixture([{id:'d',type:'delivery',amount:100},{id:'g',type:'gas',amount:50},{id:'r',type:'rent',amount:200},{id:'c',type:'consumables',amount:20}],
    [{projectExpenseId:'d',amount:150},{projectExpenseId:'g',amount:60},{projectExpenseId:'r',amount:220},{projectExpenseId:'c',amount:20}]);
  const r=read(data);
  assert.equal(r.historyMaterials,450);
  assert.equal(r.manual+r.gas+r.rent+r.consumables,450);
  assert.equal(r.manual,180,'direct category plus dedicated settlement deltas, never full rent or supplies twice');
  assert.equal(r.historyGross,550);
});
test('a matching legacy total is not additive; new unmatched project expense appears once as unallocated',()=>{
  const data=fixture([{id:'a',type:'delivery',amount:100}],[{amount:100},{projectExpenseId:null,amount:25}]);
  const r=read(data);
  assert.equal(r.basis.legacyResidual,0);assert.equal(r.unassigned,25);
  assert.equal(r.direct,125);assert.equal(r.historyMaterials+r.unassigned,125);assert.equal(r.historyGross,875);
});
