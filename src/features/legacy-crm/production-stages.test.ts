import { composeProductionHtml } from './production-ui';
import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareProductionStages, mergeFieldProductionStages, stagePayroll, serviceLaborBudget, settleProductionProject } from './production-stages';
import { prepareServiceSolutions, projectServicesFinished, serviceSolutionsForViewer, serviceGroupIds, serviceGroupScope } from './service-solutions';
import { createFieldWorkspace } from './field-workspace';
import { ROLE_CODES } from '@/lib/auth/constants';
import { prepareServiceScopeApprovals, scopeApprovalServiceIds, SCOPE_APPROVAL_STALE_TAB, serviceScopeApproved } from './service-scope-approvals';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
type Row = Record<string, any>;
function fixture(status = 'proposal_accepted'): Row {
  return { settings: { catalog: [], serviceOfferings: [{ id:'film', name:'Защитная A1', direction:'protective', unit:'sqft', pricePerSqft:14, installerRatePerSqft:3 }], complexityCoefs:{standard:1} },
    users: [{id:'m',role:'manager'}, {id:'i1',role:'installer',payConfig:{type:'per_sqft'}}, {id:'i2',role:'installer',payConfig:{type:'per_sqft'}}],
    orders:[{id:'o',managerId:'m',serviceType:'protective_film',status,extraExpenses:[],extraServices:[],
      measurements:{rooms:[{id:'r',windows:[{id:'w',offeringId:'film',offeringInstallerRate:3, width:3048,height:3048,qty:1}]}]}}] };
}
function stages(contractor = false): Row[] {
  return [
    {id:'a',serviceId:'offering:film',title:'Монтаж',startsAt:'2026-10-12T16:00:00Z',endsAt:'2026-10-12T22:00:00Z',installerIds:['i1','i2'],responsibleId:'i1',contractors:[],laborSharePct:60,status:'planned'},
    {id:'b',serviceId:'offering:film',title:'Герметизация',startsAt:'2026-10-19T16:00:00Z',endsAt:'2026-10-19T22:00:00Z',installerIds:contractor ? [] : ['i2'],responsibleId:contractor ? '' : 'i2',contractors:contractor ? [{name:'Electrical LLC',amount:200}] : [],laborSharePct:40,status:'planned',dependsOn:'a'},
  ];
}
function plan(contractor = false): Row {
  const before=fixture(), next=structuredClone(before); next.orders[0].productionStages=stages(contractor);
  assert.equal(prepareProductionStages(before,next,false,['m']),null);
  assert.equal(prepareServiceSolutions(before,next,false),null);
  return next;
}
test('only the responsible manager plans stages after accepted proposal',()=>{
  const before=fixture('proposal_sent'),next=structuredClone(before);next.orders[0].productionStages=stages();
  assert.match(prepareProductionStages(before,next,false,['m'])!,/после принятия КП/);
  before.orders[0].status=next.orders[0].status='proposal_accepted';
  assert.match(prepareProductionStages(before,next,false,['other'])!,/ответственный менеджер/);
  assert.equal(prepareProductionStages(before,next,false,['m']),null);
});
test('a mixed project retains separate stages and one contractor expense',()=>{
  const planned=plan(true),o=planned.orders[0];
  assert.deepEqual(o.serviceSchedules[0].installerIds,['i1','i2']);
  assert.equal(o.serviceSchedules[0].externalExecutor,true);
  assert.equal(o.extraExpenses.length,1);assert.equal(o.extraExpenses[0].amount,200);
  const again=structuredClone(planned);
  assert.equal(prepareProductionStages(planned,again,false,['m']),null);
  assert.equal(again.orders[0].extraExpenses.length,1);
  assert.equal(serviceLaborBudget(planned,o,'offering:film'),300);
  assert.deepEqual(stagePayroll(planned,o,o.productionStages[0]).map(row=>row.amount),[90,90]);
  assert.deepEqual(stagePayroll(planned,o,o.productionStages[1]),[]);
  o.extraExpenses[0].paid=true;o.extraExpenses[0].paidAt='2026-10-12T19:00:00Z';
  const settled=structuredClone(planned);
  assert.equal(prepareProductionStages(planned,settled,false,['m']),null);
  assert.equal(settled.orders[0].extraExpenses[0].paid,true,'reprojection retains payment history');
  assert.equal(settled.orders[0].extraExpenses[0].paidAt,o.extraExpenses[0].paidAt);
});
test('dependency and every required stage block early service/project completion',()=>{
  const before=plan(),o=before.orders[0];o.status='installation_scheduled';
  const invalid=structuredClone(before);invalid.orders[0].productionStages[1].status='done';
  assert.match(prepareProductionStages(before,invalid,false,['m'])!,/предыдущий этап/);
  const first=structuredClone(before);first.orders[0].productionStages[0].status='done';
  assert.equal(prepareProductionStages(before,first,false,['m']),null);
  assert.equal(first.orders[0].serviceProgress['offering:film'].status,'in_progress');
  assert.equal(projectServicesFinished(first.orders[0],first),false);
  const second=structuredClone(first);second.orders[0].productionStages[1].status='done';
  assert.equal(prepareProductionStages(first,second,false,['m']),null);
  assert.equal(projectServicesFinished(second.orders[0],second),true);
  const closed=structuredClone(second);closed.orders[0].status='installation_done';
  assert.equal(prepareProductionStages(second,closed,false,['m']),null);
  assert.equal(prepareProductionStages(closed,structuredClone(closed),false,['m']),null,'closed stages round-trip unchanged');
});
test('a completed stage has an immutable server-calculated payroll snapshot',()=>{
  const before=plan();before.orders[0].status='installation_scheduled';
  const next=structuredClone(before);next.orders[0].productionStages[0].status='done';
  next.orders[0].productionStages[0].payroll=[{userId:'i1',amount:99999}];
  next.orders[0].measurements.rooms[0].windows[0].offeringInstallerRate=999;
  assert.equal(prepareProductionStages(before,next,false,['m']),null);
  assert.deepEqual(next.orders[0].productionStages[0].payroll.map((row:Row)=>row.amount),[90,90]);
  // Future changes to the directory cannot rewrite the completed obligation.
  const after=structuredClone(next);after.settings.serviceOfferings[0].installerRatePerSqft=10;
  assert.equal(prepareProductionStages(next,after,true,[]),null);
  assert.deepEqual(after.orders[0].productionStages[0].payroll,next.orders[0].productionStages[0].payroll);
  const changed=structuredClone(next);changed.orders[0].productionStages[0].installerIds=['i1'];
  assert.match(prepareProductionStages(next,changed,false,['m'])!,/сохраняет/);
});
test('field writes cannot change crews, rates or another specialist stage',()=>{
  const before=plan(),o=before.orders[0];o.status='installation_scheduled';
  const submitted=stages();submitted[0].status='done';submitted[0].installerIds=['attacker'];submitted[1].status='done';submitted[1].contractors=[{name:'Fake',amount:999}];
  const merged=mergeFieldProductionStages(o,submitted,new Set(['i1']),'2026-10-12T21:00:00Z');
  assert.equal(merged[0].status,'done');assert.deepEqual(merged[0].installerIds,['i1','i2']);assert.equal(merged[0].doneBy,'i1');
  assert.equal(merged[1].status,'planned');assert.deepEqual(merged[1].contractors,[]);
  o.productionStages=merged;
  const next=structuredClone(before);assert.equal(prepareProductionStages(planWithStatus(),next,false,[],true),null);
  const own=createFieldWorkspace(next,[ROLE_CODES.INSTALLER],['i1']) as Row;
  assert.equal(own.orders[0].productionStages[0].ownEarnings,90);
  assert.equal(own.orders[0].productionStages[0].payroll,undefined);
  assert.equal(own.orders[0].productionStages[0].laborSharePct,undefined);
  assert.equal(own.orders[0].productionStages[1].ownEarnings,0);
  function planWithStatus(){const value=plan();value.orders[0].status='installation_scheduled';return value;}
});
test('cent allocation conserves the service budget over several stages and people',()=>{
  const data=fixture(),o=data.orders[0];o.measurements.rooms[0].windows[0].width=304.8;o.measurements.rooms[0].windows[0].height=304.8;
  data.settings.serviceOfferings[0].installerRatePerSqft=1;o.measurements.rooms[0].windows[0].offeringInstallerRate=1;
  o.productionStages=['a','b','c'].map((id,index)=>({...stages()[0],id,laborSharePct:index===2?33.34:33.33}));
  assert.equal(o.productionStages.flatMap((stage:Row)=>stagePayroll(data,o,stage)).reduce((sum:number,row:Row)=>sum+Math.round(row.amount*100),0),100);
});
test('cyclic dependencies, inconsistent shares and contractor shortcuts are rejected',()=>{
  for(const mutate of [(s:Row[])=>s[0].dependsOn='b',(s:Row[])=>s[1].laborSharePct=99,(s:Row[])=>s[0].contractors=[{name:'Firm',amount:-1}]]){
    const before=fixture(),next=structuredClone(before);next.orders[0].productionStages=stages();mutate(next.orders[0].productionStages);
    assert.ok(prepareProductionStages(before,next,false,['m']));
  }
  const before=fixture(),next=structuredClone(before);next.orders[0].serviceSchedules=[{id:'offering:film',installerIds:[],installationAt:'2026-10-12T16:00:00Z',externalExecutor:true}];
  assert.match(prepareServiceSolutions(before,next,false)!,/связано с этапом/);
});
test('a new service requires recorded client approval before it enters production',()=>{
  const before=fixture('installation_scheduled'),next=structuredClone(before);
  next.orders[0].extraServices.push({id:'new',type:'other',unit:'fixed',qty:1,price:200});
  assert.equal(prepareServiceScopeApprovals(before,next,false,['m'],'manager-session'),null);
  assert.equal(serviceScopeApproved(next.orders[0],'offering:film'),true);
  assert.equal(serviceScopeApproved(next.orders[0],'line:new'),false);
  const approved=structuredClone(next);
  approved.orders[0].serviceScopeApprovals.push({serviceId:'line:new',requestApproval:true,expectedScope:serviceGroupScope(approved.orders[0],'line:new'),note:'Client confirmed by email on October 12'});
  approved.orders[0].serviceApprovedAmounts={'line:new':{amount:120,scope:serviceGroupScope(approved.orders[0],'line:new'),source:'client_change_order'}};
  assert.equal(prepareServiceScopeApprovals(next,approved,false,['m'],'manager-session'),null);
  assert.equal(serviceScopeApproved(approved.orders[0],'line:new'),true);
  assert.equal(approved.orders[0].serviceScopeApprovals.at(-1).approvedBy,'manager-session');
  assert.equal(approved.orders[0].timeline.at(-1).key,'service_change_approved');
});
test('two completed stages accrue in their own weeks and payment cannot count either twice',()=>{
  const payload=plan(),o=payload.orders[0];
  o.status='installation_done';o.installerIds=['i1','i2'];o.installationDoneAt='2026-10-12T19:00:00Z';
  o.productionStages.forEach((stage:Row,index:number)=>{stage.status='done';stage.doneAt=index===0?'2026-10-05T19:00:00Z':'2026-10-12T19:00:00Z';stage.payroll=stagePayroll(payload,o,stage);});
  payload.payrollPayments=[];
  const html=composeProductionHtml(readFileSync('private/legacy/rolanpro-crm-cloud.html','utf8'), readFileSync('private/legacy/production-stages.js','utf8'));
  const source=(name:string)=>{const start=html.indexOf(`function ${name}(`);return html.slice(start,html.indexOf('\n}',start)+2);};
  const c=vm.createContext({db:payload,state:{currentUserId:'owner'},getOrder:()=>o,getUser:(id:string)=>payload.users.find((u:Row)=>u.id===id),installerSeniorFactor:()=>1,
    measureAllWindows:(order:Row)=>order.measurements.rooms.flatMap((room:Row)=>room.windows.map((win:Row)=>({room,win}))),
    orderQuickInstallerPayoutForUser:()=>0,orderAdditionalWorkPayoutForUser:()=>0,orderActualAreaSqft:()=>100,
    financeDate:(value:string)=>new Date(value),fmtMoney:String,uid:()=>String(payload.payrollPayments.length),save:()=>{},render:()=>{},confirm:()=>true,alert:()=>{},
  });
  vm.runInContext(['projectStages','projectStageEmployeeAmount','projectStageUnstagedOrder','orderInstallerPayoutForUser','calcUserPayoutForPeriod',
    'payrollPeriodAllocatedAmount','payrollPaidForPeriod','markPayoutPaid'].map(source).join('\n'),c);
  const start=new Date('2026-10-05T00:00:00Z'),end=new Date('2026-10-11T23:59:59Z');
  assert.equal(c.calcUserPayoutForPeriod('i2',start,end).total,90);
  assert.equal(c.calcUserPayoutForPeriod('i2',new Date('2026-10-12'),new Date('2026-10-18T23:59:59Z')).total,120);
  c.markPayoutPaid('i2',start.toISOString(),end.toISOString());
  c.markPayoutPaid('i2','2026-10-01T00:00:00Z','2026-10-31T23:59:59Z');
  assert.deepEqual(payload.payrollPayments.map((p:Row)=>p.amount),[90,120]);
  c.markPayoutPaid('i2','2026-10-12T00:00:00Z','2026-10-18T23:59:59Z');
  assert.equal(payload.payrollPayments.length,2);
  assert.deepEqual(JSON.parse(JSON.stringify(o.payouts.map((p:Row)=>p.stageId))),['a','b']);
});
test('historical services accrue and settle in each service completion period',()=>{
  const payload:Row={settings:{},users:[{id:'i1',role:'installer',name:'Installer',payConfig:{type:'per_sqft'}}],payrollPayments:[],orders:[]};
  const order:Row={id:'old',number:'R-OLD',quickProjectImportedCompleted:true,installerIds:['i1'],installationDoneAt:'2026-02-20T12:00:00.000Z',payouts:[]};
  payload.orders.push(order);
  const lines=[
    {key:'line:jan',name:'January service',qty:100,unitShort:'sq ft',installerPay:100,installerIds:['i1'],installationAt:'2026-01-12T12:00:00.000Z',sources:[{endDate:'2026-01-12'}]},
    {key:'line:feb',name:'February service',qty:200,unitShort:'sq ft',installerPay:200,installerIds:['i1'],installationAt:'2026-02-20T12:00:00.000Z',sources:[{endDate:'2026-02-20'}]},
  ];
  const html=composeProductionHtml(readFileSync('private/legacy/rolanpro-crm-cloud.html','utf8'), readFileSync('private/legacy/production-stages.js','utf8'));
  const source=(name:string)=>{const start=html.indexOf(`function ${name}(`);return html.slice(start,html.indexOf('\n}',start)+2);};
  const c=vm.createContext({db:payload,state:{currentUserId:'owner'},getOrder:()=>order,getUser:(id:string)=>payload.users.find((u:Row)=>u.id===id),
    projectQuickLines:()=>[{id:'jan'},{id:'feb'}],projectLines:()=>lines,projectStages:()=>[],projectQuickDateValue:(value:string)=>value,
    projectLineQtyText:(line:Row)=>`${line.qty} ${line.unitShort}`,installerSeniorFactor:()=>1,orderInstallerPayoutForUser:()=>300,
    financeDate:(value:string)=>new Date(value),fmtMoney:String,uid:()=>String(payload.payrollPayments.length+order.payouts.length),save:()=>{},render:()=>{},confirm:()=>true,alert:()=>{},
  });
  vm.runInContext(['historicalProjectInstallerAccruals','calcUserPayoutForPeriod','payrollPeriodAllocatedAmount','payrollPaidForPeriod','markPayoutPaid'].map(source).join('\n'),c);
  const january=[new Date('2026-01-01T00:00:00Z'),new Date('2026-01-31T23:59:59Z')];
  const february=[new Date('2026-02-01T00:00:00Z'),new Date('2026-02-28T23:59:59Z')];
  assert.deepEqual(JSON.parse(JSON.stringify(c.calcUserPayoutForPeriod('i1',...january))),{total:100,breakdown:[{kind:'per_sqft',orderId:'old',orderNumber:'R-OLD',accrualId:'line:jan',label:'January service · 100 sq ft',amount:100,date:'2026-01-12T12:00:00.000Z',paid:false}]});
  assert.equal(c.calcUserPayoutForPeriod('i1',...february).total,200);
  c.markPayoutPaid('i1',january[0].toISOString(),january[1].toISOString());
  c.markPayoutPaid('i1',february[0].toISOString(),february[1].toISOString());
  assert.deepEqual(payload.payrollPayments.map((payment:Row)=>payment.amount),[100,200]);
  assert.deepEqual(order.payouts.map((payment:Row)=>payment.accrualId),['line:jan','line:feb']);
});
test('each historical visit receives its minimum in the month when it happened',()=>{
  const user:Row={id:'i1',role:'installer',name:'Installer',payConfig:{type:'per_sqft'}};
  const payload:Row={settings:{},users:[user],orders:[]};
  const order:Row={id:'old',number:'R-OLD',quickProjectImportedCompleted:true,installerIds:['i1'],installationDoneAt:'2026-02-20T12:00:00.000Z',payouts:[]};
  payload.orders.push(order);
  const lines=[
    {key:'line:jan',name:'January service',qty:10,unitShort:'sq ft',installerPay:50,installerIds:['i1'],sources:[{startDate:'2026-01-12',endDate:'2026-01-12'}]},
    {key:'line:feb',name:'February service',qty:10,unitShort:'sq ft',installerPay:50,installerIds:['i1'],sources:[{startDate:'2026-02-20',endDate:'2026-02-20'}]},
  ];
  const html=composeProductionHtml(readFileSync('private/legacy/rolanpro-crm-cloud.html','utf8'), readFileSync('private/legacy/production-stages.js','utf8'));
  const source=(name:string)=>{const start=html.indexOf(`function ${name}(`);return html.slice(start,html.indexOf('\n}',start)+2);};
  const c=vm.createContext({db:payload,state:{currentUserId:'owner'},getUser:()=>user,projectStages:()=>[],
    projectQuickLines:()=>[{id:'jan'},{id:'feb'}],projectLines:()=>lines,projectQuickDateValue:(value:string)=>value,
    projectLineQtyText:(line:Row)=>`${line.qty} ${line.unitShort}`,installerSeniorFactor:()=>1,
    installerPayRules:()=>({minimumPerVisit:200,travelPerHour:20}),installerTravel:()=>({paid:false,hours:0}),
  });
  vm.runInContext(['historicalProjectInstallerAccruals','calcUserPayoutForPeriod'].map(source).join('\n'),c);
  const accruals=JSON.parse(JSON.stringify(c.historicalProjectInstallerAccruals(order,user)));
  assert.deepEqual(accruals.map((item:Row)=>[item.accrualId,item.amount,item.date]),[
    ['line:jan',50,'2026-01-12T12:00:00.000Z'],
    ['line:feb',50,'2026-02-20T12:00:00.000Z'],
    ['historical-visit:2026-01-12:i1',150,'2026-01-12T12:00:00.000Z'],
    ['historical-visit:2026-02-20:i1',150,'2026-02-20T12:00:00.000Z'],
  ]);
  assert.equal(c.calcUserPayoutForPeriod('i1',new Date('2026-01-01T00:00:00Z'),new Date('2026-01-31T23:59:59Z')).total,200);
  assert.equal(c.calcUserPayoutForPeriod('i1',new Date('2026-02-01T00:00:00Z'),new Date('2026-02-28T23:59:59Z')).total,200);
});
test('a historical service longer than fourteen days keeps every visit accrual',()=>{
  const user:Row={id:'i1',role:'installer',name:'Installer',payConfig:{type:'per_sqft'}};
  const order:Row={id:'long',number:'R-LONG',quickProjectImportedCompleted:true,installerIds:['i1'],installationDoneAt:'2026-01-20T12:00:00.000Z'};
  const lines=[{key:'line:long',name:'Long service',qty:100,unitShort:'sq ft',installerPay:1000,installerIds:['i1'],sources:[{startDate:'2026-01-01',endDate:'2026-01-20'}]}];
  const html=composeProductionHtml(readFileSync('private/legacy/rolanpro-crm-cloud.html','utf8'), readFileSync('private/legacy/production-stages.js','utf8'));
  const source=(name:string)=>{const start=html.indexOf(`function ${name}(`);return html.slice(start,html.indexOf('\n}',start)+2);};
  const c=vm.createContext({projectQuickLines:()=>[{id:'long'}],projectLines:()=>lines,projectQuickDateValue:(value:string)=>value,
    projectLineQtyText:(line:Row)=>`${line.qty} ${line.unitShort}`,installerSeniorFactor:()=>1,
    installerPayRules:()=>({minimumPerVisit:200,travelPerHour:20}),installerTravel:()=>({paid:false,hours:0}),
  });
  vm.runInContext(source('historicalProjectInstallerAccruals'),c);
  const accruals=JSON.parse(JSON.stringify(c.historicalProjectInstallerAccruals(order,user)));
  const visits=accruals.filter((item:Row)=>item.accrualId.startsWith('historical-visit:'));
  assert.equal(visits.length,20);
  assert.equal(visits[0].date,'2026-01-01T12:00:00.000Z');
  assert.equal(visits.at(-1).date,'2026-01-20T12:00:00.000Z');
  assert.equal(accruals.reduce((sum:number,item:Row)=>sum+item.amount,0),4000);
});
test('fixed-per-job installer receives one historical accrual on the last service date',()=>{
  const payload:Row={settings:{},users:[{id:'i1',role:'installer',name:'Installer',payConfig:{type:'fixed_per_job',fixedPerJob:450}}],payrollPayments:[],orders:[]};
  const order:Row={id:'old',number:'R-OLD',quickProjectImportedCompleted:true,installerIds:['i1'],installationDoneAt:'2026-02-20T12:00:00.000Z',payouts:[]};
  payload.orders.push(order);
  const lines=[
    {key:'line:jan',name:'January service',installerIds:['i1'],sources:[{endDate:'2026-01-12'}]},
    {key:'line:feb',name:'February service',installerIds:['i1'],sources:[{endDate:'2026-02-20'}]},
  ];
  const html=composeProductionHtml(readFileSync('private/legacy/rolanpro-crm-cloud.html','utf8'), readFileSync('private/legacy/production-stages.js','utf8'));
  const source=(name:string)=>{const start=html.indexOf(`function ${name}(`);return html.slice(start,html.indexOf('\n}',start)+2);};
  const c=vm.createContext({db:payload,state:{currentUserId:'owner'},getOrder:()=>order,getUser:(id:string)=>payload.users.find((u:Row)=>u.id===id),
    projectQuickLines:()=>[{id:'jan'},{id:'feb'}],projectLines:()=>lines,projectQuickDateValue:(value:string)=>value,
    installerSeniorFactor:()=>1,financeDate:(value:string)=>new Date(value),fmtMoney:String,uid:()=>String(payload.payrollPayments.length+order.payouts.length),save:()=>{},render:()=>{},confirm:()=>true,alert:()=>{},
  });
  vm.runInContext(['historicalProjectInstallerAccruals','calcUserPayoutForPeriod','payrollPeriodAllocatedAmount','payrollPaidForPeriod','markPayoutPaid'].map(source).join('\n'),c);
  const january=[new Date('2026-01-01T00:00:00Z'),new Date('2026-01-31T23:59:59Z')];
  const february=[new Date('2026-02-01T00:00:00Z'),new Date('2026-02-28T23:59:59Z')];
  assert.equal(c.calcUserPayoutForPeriod('i1',...january).total,0);
  assert.deepEqual(JSON.parse(JSON.stringify(c.calcUserPayoutForPeriod('i1',...february))),{total:450,breakdown:[{kind:'fixed_per_job',orderId:'old',orderNumber:'R-OLD',accrualId:'historical-fixed:i1',label:'Фикс за проект · $450',amount:450,date:'2026-02-20T12:00:00.000Z',paid:false}]});
  c.markPayoutPaid('i1',february[0].toISOString(),february[1].toISOString());
  assert.equal(payload.payrollPayments[0].amount,450);
  assert.deepEqual(order.payouts.map((payment:Row)=>payment.accrualId),['historical-fixed:i1']);
});
test('owner assigned as historical surveyor receives fixed survey pay',()=>{
  const owner:Row={id:'owner',role:'owner',name:'Owner',payConfig:{type:'fixed_per_job',fixedPerJob:175}};
  const order:Row={id:'old',number:'R-OLD',quickProjectImportedCompleted:true,measurerId:'owner',measurementDoneAt:'2026-01-10T12:00:00.000Z',installerIds:[],payouts:[]};
  const payload:Row={settings:{},users:[owner],orders:[order]};
  const html=composeProductionHtml(readFileSync('private/legacy/rolanpro-crm-cloud.html','utf8'), readFileSync('private/legacy/production-stages.js','utf8'));
  const source=(name:string)=>{const start=html.indexOf(`function ${name}(`);return html.slice(start,html.indexOf('\n}',start)+2);};
  const c=vm.createContext({db:payload,getUser:()=>owner,projectStages:()=>[],projectHistoricalEntryLines:()=>[{id:'service'}],projectQuickLines:()=>[{id:'service'}]});
  vm.runInContext(['historicalProjectInstallerAccruals','calcUserPayoutForPeriod'].map(source).join('\n'),c);
  const result=JSON.parse(JSON.stringify(c.calcUserPayoutForPeriod('owner',new Date('2026-01-01T00:00:00Z'),new Date('2026-01-31T23:59:59Z'))));
  assert.equal(result.total,175);
  assert.equal(result.breakdown[0].date,'2026-01-10T12:00:00.000Z');
});
test('an unassigned internal stage retains a labor reserve; an external stage uses its invoice instead',()=>{
  const html=composeProductionHtml(readFileSync('private/legacy/rolanpro-crm-cloud.html','utf8'), readFileSync('private/legacy/production-stages.js','utf8'));const start=html.indexOf('function projectStageReferenceAmount(');
  const c=vm.createContext({db:{settings:{complexityCoefs:{standard:1}}},projectLines:()=>[{key:'service',unit:'sqft',installerPay:300}]});
  vm.runInContext(html.slice(start,html.indexOf('\n}',start)+2),c);
  assert.equal(c.projectStageReferenceAmount({complexity:'standard'},{serviceId:'service',installerIds:[],contractors:[],laborSharePct:40,status:'planned'}),120);
  assert.equal(c.projectStageReferenceAmount({complexity:'standard'},{serviceId:'service',installerIds:[],contractors:[{name:'Firm',amount:200}],laborSharePct:40,status:'planned'}),0);
});
test('a separately completed service receives its own server-stamped payroll stage',()=>{
  const before=fixture('installation_scheduled');
  before.orders[0].serviceSchedules=[{id:'offering:film',installationAt:'2026-10-12T16:00:00Z',installerIds:['i1','i2']}];
  const next=structuredClone(before);
  next.orders[0].serviceProgress={'offering:film':{status:'done',doneBy:'i1',doneAt:'2000-01-01'}};
  assert.equal(prepareProductionStages(before,next,false,[],true),null);
  const stage=next.orders[0].productionStages[0];
  assert.equal(stage.status,'done');assert.notEqual(stage.doneAt,'2000-01-01');
  assert.deepEqual(stage.payroll.map((p:Row)=>p.amount),[150,150]);
  const repeat=structuredClone(next);assert.equal(prepareProductionStages(next,repeat,false,[],true),null);
  assert.equal(repeat.orders[0].productionStages.length,1);
});

test('settling a completed installation never rewinds payment states or duplicates history',()=>{
  const payload=plan();const o=payload.orders[0];o.status='installation_done';
  o.productionStages.forEach((s:Row)=>s.status='done');o.serviceProgress={'offering:film':{status:'done',doneAt:'2026-10-12T19:00:00Z'}};
  settleProductionProject({status:'installation_in_progress'},o,payload,'owner');
  assert.equal(o.timeline.length,1);
  for(const status of ['installation_done','act_signed','payment_received','completed','review_received']){
    o.status=status;const before=structuredClone(o);settleProductionProject(before,o,payload,'owner');assert.deepEqual(o,before);
  }
});

test('legacy actual-size defaults preserve approval while a real size change requires approval',()=>{
  const original=fixture(),before=structuredClone(original);
  assert.equal(prepareServiceScopeApprovals(original,before,true,[],'owner'),null);
  const next=structuredClone(before),w=next.orders[0].measurements.rooms[0].windows[0];
  w.actualWidth=w.width;w.actualHeight=w.height;w.actualQty=w.qty;
  next.orders[0].serviceSchedules=[{id:'offering:film',installationAt:'2026-10-12T16:00:00Z',installerIds:['i1']}];
  assert.equal(prepareServiceScopeApprovals(before,next,true,[],'owner'),null);
  assert.equal(serviceScopeApproved(next.orders[0],'offering:film'),true);
  assert.equal(prepareServiceSolutions(before,next,true),null);
  w.actualWidth+=100;assert.equal(serviceScopeApproved(next.orders[0],'offering:film'),false);
});
test('a manager saves a closed project although completed-stage payroll is hidden from them',()=>{
  // The installer completes the only service; the server stamps a payroll snapshot.
  const scheduled=fixture('installation_scheduled');
  scheduled.orders[0].serviceSchedules=[{id:'offering:film',installationAt:'2026-10-12T16:00:00Z',installerIds:['i1','i2']}];
  const done=structuredClone(scheduled);
  done.orders[0].serviceProgress={'offering:film':{status:'done',doneBy:'i1',doneAt:'2026-10-12T20:00:00Z'}};
  assert.equal(prepareProductionStages(scheduled,done,false,[],true),null);
  done.orders[0].status='installation_done';
  const saved=done.orders[0].productionStages[0].payroll;
  assert.ok(saved.length>0);
  // The manager's browser received the workspace without payroll and saves an unrelated change.
  const managerView=serviceSolutionsForViewer(done,false);
  assert.equal(managerView.orders[0].productionStages[0].payroll,undefined);
  const managerSave=structuredClone(managerView);managerSave.orders[0].notes='клиент просит счёт';
  assert.equal(prepareProductionStages(done,managerSave,false,['m']),null);
  assert.deepEqual(managerSave.orders[0].productionStages[0].payroll,saved,'payroll stays server-owned');
  // A real edit of the completed stage on a closed project is still refused.
  const moved=structuredClone(managerView);moved.orders[0].productionStages[0].startsAt='2026-10-13T16:00:00Z';
  assert.match(prepareProductionStages(done,moved,false,['m'])!,/после принятия КП/);
});

test('stages that are not a list are rejected even when the project had none',()=>{
  const before=fixture('proposal_accepted');before.orders[0].productionStages=[];
  for(const bad of ['stages',{id:'x'},7]){
    const next=structuredClone(before);next.orders[0].productionStages=bad;
    assert.equal(prepareProductionStages(before,next,true,[]),'Некорректные этапы проекта.');
  }
});

// ---------- P0, 2026-12-06: #3 change after «КП принято», #4 one service row ----------
function accepted(): Row {
  const sent=fixture('proposal_sent'),acc=structuredClone(sent);acc.orders[0].status='proposal_accepted';
  assert.equal(prepareServiceScopeApprovals(sent,acc,false,['m'],'m'),null);
  return acc;
}
function request(order: Row, serviceId: string, expectedScope?: string, note='06.12, клиент согласовал по SMS'): Row {
  // Round 9 (blocker 5): the browser sends the agreed amount of that volume in the same save.
  if(expectedScope!==undefined) order.serviceApprovedAmounts={...(order.serviceApprovedAmounts||{}),[serviceId]:{amount:expectedScope==='[]'?0:100,scope:expectedScope,source:'client_change_order'}};
  return {serviceId,requestApproval:true,note,...(expectedScope===undefined?{}:{expectedScope})};
}
// P0 review #7: the same quick-line rule as the card (projectQuickLineIsActive).
test('#7 server: an active quick line of a mixed project can be approved; an inactive one is not a service', ()=>{
  const before=accepted();
  const o=before.orders[0];
  o.extraServices=[...(o.extraServices||[]),{id:'q1',quickProjectLine:true,offeringId:'smart',offeringName:'Smart',unit:'sqft',qty:40,price:2400},
    {id:'q2',quickProjectLine:true,offeringId:'deco',offeringName:'Deco',unit:'sqft',qty:10,price:300}];
  o.offeringMeasurementModes={smart:'quick'};
  const ids=scopeApprovalServiceIds(o);
  assert.ok(ids.includes('line:q1'),'a quick line set to «quick» stays a service next to windows');
  assert.ok(!ids.includes('line:q2'),'a quick line without the mode is replaced by the windows');
  assert.ok(ids.includes('offering:film'));
  const next=structuredClone(before);next.orders[0].serviceScopeApprovals.push(request(next.orders[0],'line:q1',serviceGroupScope(next.orders[0],'line:q1')));
  assert.equal(prepareServiceScopeApprovals(before,next,false,['m'],'m'),null);
  assert.equal(serviceScopeApproved(next.orders[0],'line:q1'),true,'the server takes the approval the card offers');
  const inactive=structuredClone(before);inactive.orders[0].serviceScopeApprovals.push(request(inactive.orders[0],'line:q2',serviceGroupScope(inactive.orders[0],'line:q2')));
  assert.match(prepareServiceScopeApprovals(before,inactive,false,['m'],'m')!,/Запишите подтверждение/);
  // Round 3: the server stage check uses the same rule — the approved quick line gets a stage.
  const stage={id:'q1s',serviceId:'line:q1',title:'Smart монтаж',startsAt:'2026-12-08T16:00:00Z',endsAt:'2026-12-08T22:00:00Z',installerIds:['i1'],responsibleId:'i1',contractors:[],laborSharePct:100,status:'planned'};
  const staged=structuredClone(next);staged.orders[0].productionStages=[structuredClone(stage)];
  assert.equal(prepareProductionStages(next,staged,false,['m']),null,'an approved quick line of a mixed project is not excluded');
  // The inactive quick line is still not a service of a stage.
  const wrong=structuredClone(next);wrong.orders[0].productionStages=[{...structuredClone(stage),id:'q2s',serviceId:'line:q2'}];
  assert.match(prepareProductionStages(next,wrong,false,['m'])!,/Укажите услугу/);
  // Round 4: the serviceProgress filter uses the same rule — a done quick-line stage keeps
  // its progress through both validators; the inactive quick line is still filtered out.
  const scheduled=structuredClone(staged);scheduled.orders[0].status='installation_scheduled';
  const finished=structuredClone(scheduled);finished.orders[0].productionStages[0].status='done';
  finished.orders[0].serviceProgress={...(finished.orders[0].serviceProgress||{}),'line:q2':{status:'done',doneAt:'2026-12-08T22:00:00Z'}};
  assert.equal(prepareProductionStages(scheduled,finished,false,['m']),null);
  assert.equal(finished.orders[0].serviceProgress['line:q1'].status,'done','the stage marks the quick line done');
  assert.equal(prepareServiceSolutions(scheduled,finished,false,['m']),null);
  assert.equal(finished.orders[0].serviceProgress['line:q1']?.status,'done','progress of the accepted quick line is kept');
  assert.equal(finished.orders[0].serviceProgress['line:q2'],undefined,'an inactive quick line is not a service: its progress is dropped');
  // The client card uses the same rule.
  const html=readFileSync('private/legacy/rolanpro-crm-cloud.html','utf8');
  assert.match(html,/\(o\.extraServices \|\| \[\]\)\.filter\(line => !line\.quickProjectLine \|\| projectQuickLineIsActive\(o, line\)\)/);
});
test('#3 server: only the volume the manager saw is approved, once', ()=>{
  const before=accepted();before.orders[0].measurements.rooms[0].windows[0].width=3500;
  assert.equal(serviceScopeApproved(before.orders[0],'offering:film'),false,'a resize after acceptance waits for the client');
  // The volume changed again while the approval was being written: nothing is approved.
  const stale=structuredClone(before),seen=serviceGroupScope(stale.orders[0],'offering:film');
  stale.orders[0].measurements.rooms[0].windows[0].height=3600;
  stale.orders[0].serviceScopeApprovals.push(request(stale.orders[0],'offering:film',seen));
  // Review #10: the browser is told why, for this project and service («объём изменился»).
  const refusals:Row[]=[];
  assert.equal(prepareServiceScopeApprovals(before,stale,false,['m'],'m',refusals as any),null);
  assert.deepEqual(refusals,[{id:stale.orders[0].id,serviceId:'offering:film',reason:'scope_changed'}]);
  assert.equal(serviceScopeApproved(stale.orders[0],'offering:film'),false);
  assert.equal(stale.orders[0].serviceScopeApprovals.some((a:Row)=>a.requestApproval),false,'the request is not stored');
  assert.equal((stale.orders[0].timeline||[]).length,0);
  // A request without the expected volume (an old tab) is not an approval either. Review #10
  // round 3: only that request is refused, per project (stale_tab); the save is not failed.
  const blind=structuredClone(before);blind.orders[0].serviceScopeApprovals.push(request(blind.orders[0],'offering:film'));
  const blindRefusals:Row[]=[];
  assert.equal(prepareServiceScopeApprovals(before,blind,false,['m'],'m',blindRefusals as any),null);
  assert.deepEqual(blindRefusals,[{id:blind.orders[0].id,serviceId:'offering:film',reason:'stale_tab'}]);
  assert.match(SCOPE_APPROVAL_STALE_TAB,/Обновите вкладку/);
  assert.equal(serviceScopeApproved(blind.orders[0],'offering:film'),false);
  assert.equal(blind.orders[0].serviceScopeApprovals.some((a:Row)=>a.requestApproval),false,'the request is not stored');
  // Another manager cannot approve.
  const foreign=structuredClone(before);foreign.orders[0].serviceScopeApprovals.push(request(foreign.orders[0],'offering:film',serviceGroupScope(foreign.orders[0],'offering:film')));
  assert.match(prepareServiceScopeApprovals(before,foreign,false,['other'],'other')!,/ответственный менеджер/);
  // The responsible manager approves the volume they saw; a repeat adds no second record.
  const ok=structuredClone(before);ok.orders[0].serviceScopeApprovals.push(request(ok.orders[0],'offering:film',serviceGroupScope(ok.orders[0],'offering:film')));
  assert.equal(prepareServiceScopeApprovals(before,ok,false,['m'],'m'),null);
  assert.equal(serviceScopeApproved(ok.orders[0],'offering:film'),true);
  assert.equal(ok.orders[0].serviceScopeApprovals.filter((a:Row)=>a.serviceId==='offering:film').length,1);
  assert.equal(ok.orders[0].serviceScopeApprovals[0].source,'client_change_order');
  const repeat=structuredClone(ok);repeat.orders[0].serviceScopeApprovals.push(request(repeat.orders[0],'offering:film',serviceGroupScope(repeat.orders[0],'offering:film')));
  assert.equal(prepareServiceScopeApprovals(ok,repeat,false,['m'],'m'),null);
  assert.equal(repeat.orders[0].serviceScopeApprovals.filter((a:Row)=>a.serviceId==='offering:film').length,1);
  assert.equal(repeat.orders[0].timeline.filter((e:Row)=>e.key==='service_change_approved').length,1);
});
test('#4 server: accepting or confirming the same sizes needs no approval; a real change keeps one service', ()=>{
  const base=accepted(),order=base.orders[0];
  // The surveyor accepts the task: no size change, nothing to approve.
  const acceptedTask=structuredClone(base);acceptedTask.orders[0].measurementAcceptedAt='2026-12-06T18:00:00Z';
  acceptedTask.orders[0].timeline=[{at:'2026-12-06T18:00:00Z',key:'measurement_accepted',by:'z'}];
  assert.equal(prepareServiceScopeApprovals(base,acceptedTask,false,['m'],'m'),null);
  assert.equal(serviceScopeApproved(acceptedTask.orders[0],'offering:film'),true);
  // The surveyor confirms the same sizes as actual ones.
  const same=structuredClone(base),w=same.orders[0].measurements.rooms[0].windows[0];w.actualWidth=w.width;w.actualHeight=w.height;w.actualQty=w.qty;
  assert.equal(prepareServiceScopeApprovals(base,same,false,['m'],'m'),null);
  assert.equal(serviceScopeApproved(same.orders[0],'offering:film'),true);
  // Real actual sizes: the same one service, waiting for the client.
  const changed=structuredClone(same);changed.orders[0].measurements.rooms[0].windows[0].actualWidth=3300;
  assert.equal(prepareServiceScopeApprovals(same,changed,false,['m'],'m'),null);
  assert.deepEqual(serviceGroupIds(changed.orders[0]),['offering:film'],'one service row, not a second one');
  assert.equal(serviceScopeApproved(changed.orders[0],'offering:film'),false);
  // Quick line → windows of the same offering: a new key that is not approved by itself.
  const quick=fixture('proposal_sent');quick.orders[0].measurements={rooms:[]};quick.orders[0].extraServices=[{id:'q',offeringId:'film',quickProjectLine:true,qty:100,unit:'sqft',price:1400}];
  const quickAcc=structuredClone(quick);quickAcc.orders[0].status='proposal_accepted';
  assert.equal(prepareServiceScopeApprovals(quick,quickAcc,false,['m'],'m'),null);
  const windows=structuredClone(quickAcc);windows.orders[0].extraServices=[];windows.orders[0].measurements=structuredClone(order.measurements);
  assert.equal(prepareServiceScopeApprovals(quickAcc,windows,false,['m'],'m'),null);
  assert.deepEqual(serviceGroupIds(windows.orders[0]),['offering:film'],'the windows replace the quick line: one service');
  assert.equal(serviceScopeApproved(windows.orders[0],'offering:film'),false,'no automatic carry-over of the old approval');
  // A really new service stays a separate service.
  const added=structuredClone(base);added.orders[0].extraServices.push({id:'extra',type:'other',unit:'fixed',qty:1,price:200});
  assert.equal(prepareServiceScopeApprovals(base,added,false,['m'],'m'),null);
  assert.deepEqual(serviceGroupIds(added.orders[0]).sort(),['line:extra','offering:film']);
  assert.equal(serviceScopeApproved(added.orders[0],'offering:film'),true);
  assert.equal(serviceScopeApproved(added.orders[0],'line:extra'),false);
});

type ScopeServer = 'accept' | 'refuse' | 'offline' | 'resize' | 'server-changed';
function scopeWorld(server: ScopeServer = 'accept', role = 'owner') {
  const win1:Row={id:'w1',width:100,height:100,price:750},win2:Row={id:'w2',width:50,height:50,price:400};
  const order:Row={id:'o',number:'R-261206-004',status:'proposal_accepted',managerId:'m',timeline:[],rooms:[win1,win2]};
  const groups=()=>[{id:'offering:film',name:'Black Silver',windows:[win1],lines:[]},{id:'offering:tint',name:'Tint',windows:[win2],lines:[]}];
  const scope=(g:Row)=>JSON.stringify(g.windows.map((w:Row)=>[w.id,w.width,w.height]));
  order.serviceScopeApprovals=groups().map(g=>({serviceId:g.id,scope:scope(g),source:'accepted_proposal'}));
  const calls:string[]=[],alerts:string[]=[];
  const html=composeProductionHtml(readFileSync('private/legacy/rolanpro-crm-cloud.html','utf8'), readFileSync('private/legacy/production-stages.js','utf8'));
  const source=(name:string)=>{const start=html.indexOf(`function ${name}(`);assert.ok(start>=0,name);const head=html.lastIndexOf('\n',start)+1;return html.slice(head,html.indexOf('\n}',start)+2);};
  const ctx:Row={db:{orders:[order]},state:{currentUserId:'m'},order,win1,win2,calls,alerts,
    getOrder:(id:string)=>ctx.db.orders.find((o:Row)=>o.id===id),currentUser:()=>({id:'m',role}),
    projectCardCanPlan:()=>true,projectCardInProduction:(o:Row)=>o.status==='proposal_accepted',
    projectServiceGroups:()=>groups(),projectServiceScope:(_o:Row,g:Row)=>scope(g),
    projectLines:()=>groups().map(g=>({key:g.id,name:g.name,kind:'windows',price:g.windows.reduce((s:number,w:Row)=>s+w.price,0)})),
    orderUserCanSeeMoney:()=>true,orderUserCanSeeInternalEconomics:()=>true,
    projectEstimateApprovalSnapshot:(o:Row)=>({total:ctx.orderRevenue(o)}),projectEstimatePriceFingerprint:()=>'fp',
    openProjectProductionWorkspace:()=>calls.push('production'),fmtMoney:(n:number)=>`$${n}`,fmtMoneyCents:(n:number)=>`$${n}`,academyEsc:String,jsQuote:String,
    prompt:()=>ctx.answer,answer:'06.12, клиент согласовал по SMS',alert:(m:string)=>alerts.push(m),save:()=>calls.push('save'),render:()=>{},cloudStatus:()=>{},
    projectTotalIsManual:()=>false,
    projectServiceGroupAmount:(_o:Row,g:Row)=>g.windows.reduce((s:number,w:Row)=>s+w.price,0),windowRetailPrice:()=>0,
    cloudPersistConfirmed:async()=>{
      calls.push('persist');
      if(server==='offline')return false;
      if(server==='resize')win1.height=120; // another browser changed the size meanwhile
      // Review #10: the server's own copy changed; it answers «scope_changed» for this service
      // (cloudPersist stores service_approval_refusals), and the device has not merged it yet.
      if(server==='server-changed'){ctx.state._scopeApprovalRefusals={'o|offering:film':'scope_changed'};order.serviceScopeApprovals=order.serviceScopeApprovals.filter((a:Row)=>a.requestApproval!==true);return true;}
      order.serviceScopeApprovals=(order.serviceScopeApprovals||[]).flatMap((a:Row)=>{
        if(a.requestApproval!==true)return [a];
        const g=groups().find(x=>x.id===a.serviceId);
        if(server==='refuse'||!g||a.expectedScope!==scope(g))return [];
        return [{serviceId:a.serviceId,scope:scope(g),source:'client_change_order',note:a.note}];
      }).filter((a:Row,i:number,all:Row[])=>!all.slice(i+1).some(b=>b.serviceId===a.serviceId&&b.source==='client_change_order'&&a.source!=='client_change_order'));
      return true;
    },
  };
  vm.createContext(ctx);
  vm.runInContext(['projectScopeApproved','projectScopeStaleBySibling','projectScopeApprovalsGateMoney','projectApproveScope','projectScopeApprovalResult','projectScopePendingLines','projectPendingTotalNoteHtml','projectScopePendingHtml','projectReapproveEstimate','projectReapproveEstimateFromProduction','projectTotalEditHtml','projectConfirmEstimateAfterScopeApproval','projectScopeRemovedServices','projectLatestScopeApproval','projectFrozenApprovedAmount','projectFreezeApprovedAmount','projectScopeServiceAmount','projectScopeNewTotal','projectServiceIdentity','projectLegacyRemovedAmount','projectScopeReplacement','projectFrozenOverride','projectSignedFrozenAmount','projectRefreezeConfirmedAmounts','projectEstimateIsApproved'].map(source).join('\n'),ctx);
  ctx.orderRevenue=(o:Row)=>ctx.projectLines(o).filter((l:Row)=>!ctx.projectScopeApprovalsGateMoney(o)||ctx.projectScopeApproved(o,l.key)).reduce((s:number,l:Row)=>s+l.price,0);
  return ctx;
}
test('#3 client: a changed volume is shown by its lines, kept out of revenue, and «Подтвердить расчёт» does not write $0', async ()=>{
  const ctx=scopeWorld('accept');
  ctx.win1.width=120; // the manager changed the window after «КП принято»
  assert.equal(ctx.orderRevenue(ctx.order),400,'only the approved service counts in the financial total');
  assert.match(ctx.projectPendingTotalNoteHtml(ctx.order),/Утверждено \$400 · новый расчёт \$1150 ждёт подтверждения клиента/);
  assert.match(ctx.projectScopePendingHtml(ctx.order,'offering:film'),/data-scope-pending="offering:film"[^>]*>Изменённый объём ждёт подтверждения клиента/);
  ctx.projectReapproveEstimateFromProduction('o');
  assert.equal(ctx.order.projectEstimateSnapshot,undefined,'no snapshot while the volume waits');
  assert.equal(ctx.order.projectEstimateFingerprint,undefined);
  assert.equal(ctx.order.timeline.length,0,'no «Расчёт подтверждён … $0» in the history');
  assert.match(ctx.alerts[0],/Сначала запишите подтверждение клиента для изменённых услуг: Black Silver/);
  // The server approves the volume the manager saw.
  assert.equal(await ctx.projectApproveScope('o','offering:film'),true);
  assert.equal(ctx.projectScopeApproved(ctx.order,'offering:film'),true);
  assert.equal(ctx.order.serviceScopeApprovals.filter((a:Row)=>a.serviceId==='offering:film').length,1);
  assert.equal(ctx.orderRevenue(ctx.order),1150,'the new total enters orderRevenue');
  assert.equal(ctx.projectPendingTotalNoteHtml(ctx.order),'');
  // P0, 2026-12-06 (C): the client's confirmation confirms the calculation at the same total.
  assert.ok(ctx.order.projectEstimateApprovedAt,'no separate «Подтвердить расчёт» after the client confirmed');
  assert.equal(ctx.order.projectEstimateSnapshot.total,1150);
  assert.match(ctx.order.timeline.at(-1).note,/Расчёт подтверждён вместе с подтверждением клиента: \$1150/);
  ctx.projectReapproveEstimateFromProduction('o');
  assert.equal(ctx.order.projectEstimateSnapshot.total,1150);
  assert.match(ctx.order.timeline.at(-1).note,/Расчёт подтверждён при подготовке производства: \$1150/);
});
test('#3 client: cancel, a bad note, a refusal, a concurrent resize or no connection approve nothing', async ()=>{
  const cancel=scopeWorld();cancel.win1.width=120;cancel.answer=null;
  assert.equal(await cancel.projectApproveScope('o','offering:film'),false);
  assert.equal(cancel.calls.length,0,'cancelled: nothing written');
  assert.equal(cancel.order.serviceScopeApprovals.some((a:Row)=>a.requestApproval),false);
  for(const note of ['ok','x'.repeat(501)]){
    const bad=scopeWorld();bad.win1.width=120;bad.answer=note;
    assert.equal(await bad.projectApproveScope('o','offering:film'),false);
    assert.match(bad.alerts[0],/от 3 до 500 символов/);
    assert.equal(bad.calls.length,0);
  }
  const expected:Record<string,RegExp>={refuse:/Сервер не принял подтверждение/,resize:/Объём услуги изменился/,'server-changed':/Объём услуги изменился/,offline:/нет ответа сервера/};
  for(const mode of ['refuse','resize','server-changed','offline'] as ScopeServer[]){
    const ctx=scopeWorld(mode);ctx.win1.width=120;
    assert.equal(await ctx.projectApproveScope('o','offering:film'),false,mode);
    assert.equal(ctx.projectScopeApproved(ctx.order,'offering:film'),false,mode);
    assert.equal(ctx.order.serviceScopeApprovals.some((a:Row)=>a.requestApproval),false,`${mode}: no request left behind`);
    assert.equal(ctx.orderRevenue(ctx.order),400,mode);
    assert.match(ctx.projectScopePendingHtml(ctx.order,'offering:film'),expected[mode],mode);
  }
});
test('C:the calculation is not confirmed with the client while another service waits or the total differs', async ()=>{
  const ctx=scopeWorld();
  ctx.win1.width=120; ctx.win2.width=70; // both services changed
  assert.equal(await ctx.projectApproveScope('o','offering:film'),true);
  assert.equal(ctx.order.projectEstimateApprovedAt,undefined,'Tint still waits: no approval of the calculation');
  assert.equal(await ctx.projectApproveScope('o','offering:tint'),true);
  assert.ok(ctx.order.projectEstimateApprovedAt,'the last confirmation approves it');
  assert.equal(ctx.order.projectEstimateSnapshot.total,1150);
  // A financial total that is not the services' own sum (e.g. a manual total) is left to the button.
  const manual=scopeWorld();manual.win1.width=120;
  const real=manual.orderRevenue;manual.orderRevenue=(o:Row)=>real(o)-50;
  assert.equal(await manual.projectApproveScope('o','offering:film'),true);
  assert.equal(manual.order.projectEstimateApprovedAt,undefined);
});
// UI stage 1 (a4, 2026-12-06): «Записать подтверждение» never stays silent.
test('UI stage 1: no rights, a second tap while sending and an approved volume all say what happened', async ()=>{
  const denied=scopeWorld();denied.win1.width=120;denied.projectCardCanPlan=()=>false;
  assert.equal(await denied.projectApproveScope('o','offering:film'),false);
  assert.match(denied.alerts[0],/владелец или ответственный менеджер/);
  assert.equal(denied.calls.length,0,'nothing written');
  const busy=scopeWorld();busy.win1.width=120;const statuses:string[]=[];busy.cloudStatus=(m:string)=>statuses.push(m);
  const persist=busy.cloudPersistConfirmed;let release:()=>void=()=>{};
  busy.cloudPersistConfirmed=()=>new Promise(resolve=>{release=()=>resolve(persist());});
  const first=busy.projectApproveScope('o','offering:film');
  assert.equal(await busy.projectApproveScope('o','offering:film'),false);
  assert.ok(statuses.includes('Подтверждение уже отправляется — дождитесь ответа сервера'));
  release();
  assert.equal(await first,true);
  assert.equal(busy.calls.filter((c:string)=>c==='persist').length,1,'one request');
  const approved=scopeWorld();
  assert.equal(await approved.projectApproveScope('o','offering:film'),true);
  assert.match(approved.projectScopePendingHtml(approved.order,'offering:film'),/data-scope-approval-result="ok"[^>]*>Объём уже подтверждён/);
  const missing=scopeWorld();
  assert.equal(await missing.projectApproveScope('nope','offering:film'),false);
  assert.match(missing.alerts[0],/Проект не найден/);
});
test('#3/#4 client: mixed approved and waiting services; a new key gets the neutral text', ()=>{
  const ctx=scopeWorld();
  ctx.win2.width=70;
  assert.equal(ctx.orderRevenue(ctx.order),750);
  assert.deepEqual(ctx.projectScopePendingLines(ctx.order).map((l:Row)=>l.key),['offering:tint']);
  assert.match(ctx.projectPendingTotalNoteHtml(ctx.order),/Утверждено \$750 · новый расчёт \$1150 ждёт подтверждения клиента/);
  ctx.order.serviceScopeApprovals=ctx.order.serviceScopeApprovals.filter((a:Row)=>a.serviceId!=='offering:tint');
  assert.match(ctx.projectScopePendingHtml(ctx.order,'offering:tint'),/>Объём услуги ждёт подтверждения клиента/);
  assert.match(ctx.projectScopePendingHtml(ctx.order,'offering:tint'),/projectApproveScope\('o','offering:tint','',400,1150\)/,'the same approval handler, with the amount and total shown');
  // The warning is inside the service's own row (same line.key), not a separate service row.
  const card=readFileSync('private/legacy/production-stages.js','utf8');
  assert.match(card,/\$\{!selected && production && !projectScopeApproved\(o,line\.key\) \? projectScopePendingHtml\(o,line\.key\) : ''\}/);
  assert.match(card,/if\(!approved&&projectCardInProduction\(o\)\)return projectScopePendingHtml\(o,key\);/);
  assert.doesNotMatch(card,/Дополнительная услуга ожидает подтверждения клиента/);
  const html=readFileSync('private/legacy/rolanpro-crm-cloud.html','utf8');
  assert.match(html,/projectProposalAccepted\(o\) && !scopePending\.length \? ` <button type="button" class="btn-primary text-xs" onclick="projectReapproveEstimateFromProduction/);
});
// P0 review #10, round 3: an old tab's approval request never fails the save of other edits.
test('#10 server: a stale-tab request is refused for its project only; unrelated edits are saved', ()=>{
  const before=accepted();before.orders[0].measurements.rooms[0].windows[0].width=3500;
  const other=structuredClone(before.orders[0]);other.id='o2';other.managerId='someone-else';before.orders.push(other);
  const next=structuredClone(before);
  next.orders[0].serviceScopeApprovals.push(request(next.orders[0],'offering:film'));
  next.orders[0].notes='клиент просит счёт';
  next.orders[1].notes='несвязанная правка';
  // A non-responsible manager's old tab: the stale request is dropped, not «ответственный менеджер».
  next.orders[1].serviceScopeApprovals.push(request(next.orders[1],'offering:film'));
  const refusals:Row[]=[];
  assert.equal(prepareServiceScopeApprovals(before,next,false,['m'],'m',refusals as any),null);
  assert.deepEqual(refusals,[
    {id:before.orders[0].id,serviceId:'offering:film',reason:'stale_tab'},
    {id:'o2',serviceId:'offering:film',reason:'stale_tab'},
  ]);
  assert.equal(next.orders[0].notes,'клиент просит счёт');
  assert.equal(next.orders[1].notes,'несвязанная правка');
  for(const order of next.orders){
    assert.equal(order.serviceScopeApprovals.some((a:Row)=>a.requestApproval),false,'the stale request is not stored');
    assert.equal(serviceScopeApproved(order,'offering:film'),false);
  }
  const route=readFileSync('app/api/v1/legacy-crm/state/route.ts','utf8');
  assert.match(route,/service_approval_refusals\);\s*if \(rule\(scopeError\)\)/);
  const js=readFileSync('private/legacy/production-stages.js','utf8');
  assert.match(js,/refusal === 'stale_tab'\s*\?\s*'Подтверждение клиента отправлено со старой вкладки CRM\. Обновите вкладку/);
});
// P0 review #10: the save keeps the server's per-project «объём изменился» answer for the row.
test('#10 client: cloudPersist stores the server refusal for that project and service', ()=>{
  const js=readFileSync('private/legacy/production-stages.js','utf8');
  assert.match(js,/for \(const refusal of result\.data\.service_approval_refusals \|\| \[\]\) \{\s*state\._scopeApprovalRefusals \|\|= \{\};\s*state\._scopeApprovalRefusals\[`\$\{refusal\.id\}\|\$\{refusal\.serviceId\}`\] = refusal\.reason;/);
  assert.match(js,/const changed = refusal === 'scope_changed' \|\|/);
});

// Round 7 (Codex review 6, blocker 2): the server approves the volume only. The calculation is
// confirmed with the client's confirmation only at the amount and total the client was told.
test('round 7: a price changed after the display is not auto-confirmed; the shown amount is frozen', async ()=>{
  const ctx=scopeWorld();
  ctx.win1.width=120; // 40 sq ft for $750 shown to the client (the new project total $1150)
  const persist=ctx.cloudPersistConfirmed;
  ctx.cloudPersistConfirmed=async()=>{const ok=await persist();ctx.win1.price=850;return ok;}; // the price changed meanwhile
  assert.equal(await ctx.projectApproveScope('o','offering:film','',750,1150),true,'the volume is approved');
  assert.equal(ctx.order.projectEstimateApprovedAt,undefined,'not confirmed at $1250 the client was never told');
  assert.equal(ctx.order.timeline.some((t:Row)=>/вместе с подтверждением клиента/.test(t.note||'')),false);
  assert.equal(ctx.order.serviceApprovedAmounts['offering:film'].amount,750,'the amount the client agreed to');
  assert.equal(ctx.order.serviceApprovedAmounts['offering:film'].scope,ctx.projectServiceScope(ctx.order,ctx.projectServiceGroups()[0]));
  assert.ok(ctx.calls.includes('save'),'the frozen amount is saved');
});
// Merge P0 + UI stage 1: the amount the client confirms (and that is frozen) is named to the cent.
test('merge: «Записать подтверждение» names the confirmed amount to the cent', async ()=>{
  const ctx=scopeWorld();
  ctx.fmtMoney=(n:number)=>`$${Math.round(n)}`;ctx.fmtMoneyCents=(n:number)=>`$${n.toFixed(2)}`;
  ctx.win1.width=120;ctx.win1.price=749.67;
  let asked='';ctx.prompt=(q:string)=>{asked=q;return null;};
  assert.equal(await ctx.projectApproveScope('o','offering:film'),false);
  assert.match(asked,/за \$749\.67 \(итог проекта \$1149\.67\)/);
  assert.equal(await ctx.projectApproveScope('o','offering:film','',750,1150),false);
  assert.match(ctx.projectScopePendingHtml(ctx.order,'offering:film'),/Расчёт изменился: теперь \$749\.67 за услугу, новый итог \$1149\.67/);
});
test('round 7: the amount shown on the row must still be the calculation when «Записать подтверждение» is clicked', async ()=>{
  const ctx=scopeWorld();
  ctx.win1.width=120;
  const button=ctx.projectScopePendingHtml(ctx.order,'offering:film');
  assert.match(button,/projectApproveScope\('o','offering:film','',750,1150\)/);
  ctx.win1.price=850; // changed after the row was drawn
  assert.equal(await ctx.projectApproveScope('o','offering:film','',750,1150),false);
  assert.equal(ctx.calls.includes('persist'),false,'nothing sent');
  assert.match(ctx.projectScopePendingHtml(ctx.order,'offering:film'),/Расчёт изменился: теперь \$850 за услугу, новый итог \$1250/);
  // Unchanged amount and total: approved and confirmed at once.
  assert.equal(await ctx.projectApproveScope('o','offering:film','',850,1250),true);
  assert.ok(ctx.order.projectEstimateApprovedAt);
  assert.match(ctx.order.timeline.at(-1).note,/Расчёт подтверждён вместе с подтверждением клиента: \$1250/);
  assert.equal(ctx.order.serviceApprovedAmounts['offering:film'].amount,850);
});
test('round 7: the prompt names the amount the client confirms', async ()=>{
  const ctx=scopeWorld();
  const asked:string[]=[];ctx.prompt=(m:string)=>{asked.push(m);return ctx.answer;};
  ctx.win1.width=120;
  await ctx.projectApproveScope('o','offering:film');
  assert.match(asked[0],/новый объём «Black Silver» за \$750 \(итог проекта \$1150\)/);
});

// P0 round 7: an approved service removed from the project since (its last window deleted) is
// confirmed by the client like any other change — the server approves its empty volume «[]».
test('round 7 server: the removal of an approved service is confirmed with the empty volume', ()=>{
  const before=accepted();
  const next=structuredClone(before);next.orders[0].measurements.rooms[0].windows=[];
  assert.equal(prepareServiceScopeApprovals(before,next,false,['m'],'m'),null);
  const removing=structuredClone(next);
  removing.orders[0].serviceScopeApprovals.push(request(removing.orders[0],'offering:film','[]'));
  assert.equal(prepareServiceScopeApprovals(next,removing,false,['m'],'m'),null);
  const latest=removing.orders[0].serviceScopeApprovals.filter((a:Row)=>a.serviceId==='offering:film').at(-1);
  assert.equal(latest.scope,'[]');
  assert.equal(latest.source,'client_change_order');
  assert.equal(removing.orders[0].serviceScopeApprovals.some((a:Row)=>a.requestApproval),false);
  // A service the project never had is still refused.
  const unknown=structuredClone(next);
  unknown.orders[0].serviceScopeApprovals.push(request(unknown.orders[0],'offering:ghost','[]'));
  assert.match(String(prepareServiceScopeApprovals(next,unknown,false,['m'],'m')),/Запишите подтверждение клиента/);
  // Someone else's project: only its responsible manager or the owner records it.
  const foreign=structuredClone(next);
  foreign.orders[0].serviceScopeApprovals.push(request(foreign.orders[0],'offering:film','[]'));
  assert.match(String(prepareServiceScopeApprovals(next,foreign,false,['x'],'x')),/ответственный менеджер/);
});

test('the field worker merge and stage settling do not record the same installation twice', () => {
  const payload = plan();
  const o = payload.orders[0];
  o.status = 'installation_done';
  o.productionStages.forEach((stage: Row) => { stage.status = 'done'; });
  const at = '2026-10-12T19:00:00Z';
  o.serviceProgress = {'offering:film': {status: 'done', doneAt: at}};
  o.timeline = [{at, key: 'installation_done', by: 'i1', source: 'services'}];
  settleProductionProject({status: 'installation_in_progress'}, o, payload, 'i1-id', {canAlreadySettle: true});
  assert.equal(o.servicesClosedNotice, 'pending');
  assert.equal(o.timeline.length, 1);
  assert.equal(o.timeline[0].by, 'i1');
});

// Owner, 2026-12-17: «Зуфар — он и замерщик, и монтажник». An extra installer role saves on the server too.
test('an owner who also works as installer can be put on a stage and a service', () => {
  const before = fixture(), next = structuredClone(before);
  before.users.push({ id: 'z', role: 'owner', extraRoles: ['installer'] });
  next.users.push({ id: 'z', role: 'owner', extraRoles: ['installer'] });
  const crew = stages();
  crew[0].installerIds = ['z', 'i1'];
  crew[0].responsibleId = 'z';
  next.orders[0].productionStages = crew;
  assert.equal(prepareProductionStages(before, next, false, ['m']), null);
  assert.equal(prepareServiceSolutions(before, next, false), null);
  assert.ok(next.orders[0].serviceSchedules[0].installerIds.includes('z'));
  const plain = structuredClone(before), plainNext = structuredClone(before);
  plain.users.push({ id: 'n', role: 'owner' }); plainNext.users.push({ id: 'n', role: 'owner' });
  const crew2 = stages(); crew2[0].installerIds = ['n', 'i1'];
  plainNext.orders[0].productionStages = crew2;
  assert.match(prepareProductionStages(plain, plainNext, false, ['m'])!, /действующих специалистов/, 'an owner without the extra role is still refused');
});

test('one service budget survives employee overrides, zero quantities, custom complexity and manual crew pay', () => {
  const data = plan(), o = data.orders[0], win = o.measurements.rooms[0].windows[0];
  data.users[1].payConfig.ratePerSqft = 99;
  data.users[2].payConfig.ratesByCategory = { protective: 71 };
  o.complexity = 'lift';
  data.settings.complexityCoefs.lift = 1.5;
  delete win.offeringInstallerRate;
  data.settings.serviceOfferings[0].installerRatePerSqft = 2.5;
  const budget = () => serviceLaborBudget(data, o, 'offering:film');
  assert.equal(budget(), 375);
  const request = structuredClone(o);
  request.kpDeferredWindowIds = [win.id];
  assert.equal(serviceLaborBudget(data,request,'offering:film'),375);
  o.kpDeferredWindowIds = [win.id];
  assert.equal(serviceLaborBudget(data,request,'offering:film'),0);
  delete o.kpDeferredWindowIds;
  assert.deepEqual(stagePayroll(data,o,o.productionStages[0]).map(p => p.amount), [112.5,112.5]);
  win.qty = 0;
  assert.equal(budget(), 0);
  win.qty = 1;
  win.actualQty = 0;
  assert.equal(budget(), 0);
  delete win.actualQty;
  win.offeringInstallerRate = 0;
  assert.equal(budget(), 0);
  o.windowsInstallerPayManual = { 'offering:film': 301 };
  assert.equal(budget(), 301);
  assert.deepEqual(stagePayroll(data,o,o.productionStages[0]).map(p => p.amount), [90.3,90.3]);
});
