import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { composeEngineSource, runCrmEngine } from '../crm-shell/engine';
import { createFieldWorkspace } from './field-workspace';
import { serviceSolutionsForViewer } from './service-solutions';
import { ROLE_CODES } from '@/lib/auth/constants';

const source = composeEngineSource();
const owner = { legacyUserIds:['u_o1'], role:'owner' as const, timeZone:'America/Los_Angeles' };
const seeded:any=runCrmEngine(null,owner,{model:'overview'},new vm.Script(source+'\ncrmShellRun=function(){seedDemo();migrateSchema();return JSON.stringify(db)};'));
function sample() {
  const data=structuredClone(seeded);
  const film={id:'sample-f',category:'solar',brand:'Sample',model:'Reflective',wastePct:10,costPerSqft:1};
  data.settings.catalog=[film];
  data.settings.serviceOfferings=[{id:'solar-s',direction:'solar',name:'Silver',unit:'sqft',filmIds:['sample-f'],installerRatePerSqft:2.5,pricePerSqft:10}];
  data.settings.installerRates._defaults.solar=4.25;
  data.settings.installerRates.serviceTypes={SOLAR_FILM:4.25};
  data.settings.installerRates.types['Sample Reflective']=4.25;
  data.settings.installerPayRules={minimumPerVisit:200,travelFreeMiles:30,travelPerHour:20};
  data.settings.seniorInstallerBonusEnabled=false;
  data.settings.complexityCoefs.standard=1;
  const crew=[{id:'sample-i1',name:'Installer A',role:'installer',active:true,payConfig:{type:'per_sqft'}},{id:'sample-i2',name:'Installer B',role:'installer',active:true,payConfig:{type:'per_sqft'}}];
  data.users=[data.users.find((u:any)=>u.id==='u_o1'),...crew];
  const dims=[[22,90,2],[32,92,16],[31,50,4],[26,76,2]];
  const windows=dims.map(([width,height,qty],i)=>({id:'sample-w'+i,width:width*25.4,height:height*25.4,actualWidth:width*25.4,actualHeight:height*25.4,qty,actualQty:qty,catalogId:'sample-f',measureScope:'solar_film',filmType:'Sample Reflective',pricePerSqft:11.76}));
  data.orders=[{id:'sample-o',number:'TEST-ONLY',clientId:data.clients[0]?.id,serviceType:'solar_film',status:'completed',quickProjectImportedCompleted:true,historyMode:true,complexity:'standard',installerIds:crew.map(x=>x.id),measurements:{rooms:[{id:'sample-r',windows}]},extraServices:[],extraExpenses:[],installationAt:'2026-12-21T17:00:00Z',installationDoneAt:'2026-12-21T23:00:00Z',actSignedAt:'2026-12-21T23:00:00Z',travel:{miles:9,minutes:15},paid:5000,payments:[],timeline:[]}];
  return data;
}
const read=new vm.Script(source+`
crmShellRun=function(input){
  const {payload,viewer}=JSON.parse(input); db=payload; migrateSchema(); state.currentUserId=viewer.legacyUserIds[0]; state.lang='ru';
  const o=db.orders.find(x=>x.id==='sample-o');
  const line=projectLines(o)[0];
  const pay=orderInstallerPayoutBreakdown(o);
  return JSON.stringify({qty:line.qty,linePay:line.installerPay,pay:pay.byInstaller.map(x=>({userId:x.userId,amount:x.amount})),whole:pay.total,own:orderInstallerPayoutForUser(o,viewer.legacyUserIds[0]),canonical:orderPSS(o).installers,history:viewer.role==='owner'?historyEconomics(o).staff:null,weekly:calcUserPayoutForPeriod('sample-i1',new Date('2026-12-21T08:00:00Z'),new Date('2026-12-28T07:59:59Z'),[o]).breakdown.filter(x=>x.orderId===o.id).reduce((n,x)=>n+Number(x.amount||0),0)});
};`);
test('stitched actual CRM calculation has one crew budget for historic project on the owner and own installer screens',()=>{
  const data=sample();
  const result:any=runCrmEngine(data,owner,{model:'overview'},read);
  assert.equal(result.qty,425.11);
  assert.equal(Math.round(result.linePay*100)/100,1062.78);
  assert.equal(result.whole,1062.78);
  assert.deepEqual(result.pay.map((x:any)=>x.amount),[531.39,531.39]);
  assert.equal(result.canonical,1062.78);
  assert.equal(result.history,1062.78);
  assert.equal(Math.round(result.weekly*100)/100,531.39);
  const visible=serviceSolutionsForViewer(createFieldWorkspace(data,[ROLE_CODES.INSTALLER],['sample-i1']),false,['sample-i1'],['sample-i1']);
  const installer={legacyUserIds:['sample-i1'],role:'installer' as const,timeZone:'America/Los_Angeles'};
  const own:any=runCrmEngine(visible,installer,{model:'overview'},read);
  assert.equal(own.own,531.39,'own earnings match owner project');
  assert.equal(Math.round(own.weekly*100)/100,531.39);
});

test('existing owner-entered crew amount and two $50 cash adjustments survive recalculation exactly once',()=>{
  const data=sample();
  const order=data.orders[0];
  order.windowsInstallerPayManual={'direction:solar_film':1062.10};
  order.installerAdjustments=['sample-i1','sample-i2'].map((userId,i)=>({id:'sample-adj-'+i,userId,amount:50,date:'2026-12-21',reason:'Extra work',alreadyPaid:true}));
  const readCash=new vm.Script(source+`
  crmShellRun=function(input){ const {payload,viewer}=JSON.parse(input); db=payload; migrateSchema(); state.currentUserId=viewer.legacyUserIds[0];state.lang='ru';
    const o=db.orders.find(x=>x.id==='sample-o');
    // Synthetic data only: record the two previously paid cash adjustments and repeat the sync to verify idempotency.
    for (const item of o.installerAdjustments) {syncInstallerAdjustmentCash(o,item);syncInstallerAdjustmentCash(o,item);}
    const start=new Date('2026-12-21T08:00:00Z'),end=new Date('2026-12-28T07:59:59Z');
    const result=o.installerIds.map(id=>{
      const accruals=calcUserPayoutForPeriod(id,start,end).breakdown.filter(x=>x.orderId===o.id);
      return {base:orderInstallerPayoutForUser(o,id),adjustments:accruals.filter(x=>x.kind==='adjustment').map(x=>({amount:x.amount,paid:x.paid})),total:accruals.reduce((n,x)=>n+Number(x.amount||0),0),paid:payrollPaidForPeriod(id,start,end)};
    });
    return JSON.stringify({source: o.windowsInstallerPayManual['direction:solar_film'],adjustmentCount:o.installerAdjustments.length,batches:db.payrollPayments.filter(x=>x.source==='installer_adjustment').length,crew:orderInstallerPayoutBreakdown(o).total,history:historyEconomics(o).staff,result});
  };`);
  const r:any=runCrmEngine(data,owner,{model:'overview'},readCash);
  assert.equal(r.source,1062.10,'manual owner override stays as entered');
  assert.equal(r.adjustmentCount,2);assert.equal(r.batches,2);
  assert.equal(Math.round(r.crew*100)/100,1162.10);
  assert.equal(Math.round(r.history*100)/100,1162.10);
  for(const line of r.result){
    assert.equal(line.base,531.05);assert.deepEqual(line.adjustments,[{amount:50,paid:true}]);
    assert.equal(Math.round(line.total*100)/100,581.05);assert.equal(line.paid,50,'cash is charged to the project but not still due');
  }
});

test('a later-week adjustment remains separate from the prior-week manual job and only unpaid extra stays due',()=>{
  const data=sample(), order=data.orders[0];
  order.windowsInstallerPayManual={'direction:solar_film':1062.10};
  order.installerAdjustments=[
    {id:'adj-cash-fixture',userId:'sample-i1',amount:50,date:'2026-12-30',reason:'Extra work',alreadyPaid:true},
    {id:'adj-open-fixture',userId:'sample-i2',amount:50,date:'2026-12-30',reason:'Extra work',alreadyPaid:false}
  ];
  const readWeek=new vm.Script(source+`
  crmShellRun=function(input){const {payload,viewer}=JSON.parse(input); db=payload; migrateSchema(); state.currentUserId=viewer.legacyUserIds[0];state.lang='ru';
    const o=db.orders.find(x=>x.id==='sample-o'); for (const item of o.installerAdjustments){syncInstallerAdjustmentCash(o,item);syncInstallerAdjustmentCash(o,item);}
    const oldStart=new Date('2026-12-21T08:00:00Z'),oldEnd=new Date('2026-12-28T07:59:59Z'),start=new Date('2026-12-28T08:00:00Z'),end=new Date('2027-01-04T07:59:59Z');
    const result=o.installerIds.map(id=>({old:calcUserPayoutForPeriod(id,oldStart,oldEnd).breakdown.filter(x=>x.orderId===o.id).reduce((sum,x)=>sum+x.amount,0),extras:calcUserPayoutForPeriod(id,start,end).breakdown.filter(x=>x.orderId===o.id).map(x=>({id:x.accrualId,amount:x.amount,paid:x.paid,kind:x.kind})),paid:payrollPaidForPeriod(id,start,end)}));
    return JSON.stringify({crew:orderInstallerPayoutBreakdown(o).total,batches:db.payrollPayments.filter(x=>x.source==='installer_adjustment').map(x=>x.allocations[0].accrualId),result});
  };`);
  const r:any=runCrmEngine(data,owner,{model:'overview'},readWeek);
  assert.equal(Math.round(r.crew*100)/100,1162.10);
  assert.deepEqual(r.batches,['adj-cash-fixture']);
  assert.equal(r.result[0].old,531.05);assert.equal(r.result[1].old,531.05);
  assert.deepEqual(r.result[0].extras,[{id:'adj-cash-fixture',amount:50,paid:true,kind:'adjustment'}]);
  assert.deepEqual(r.result[1].extras,[{id:'adj-open-fixture',amount:50,paid:false,kind:'adjustment'}]);
  assert.equal(r.result[0].paid,50);assert.equal(r.result[1].paid,0);
  for (const [id,adjustId] of [['sample-i1','adj-cash-fixture'],['sample-i2','adj-open-fixture']]){
    const view=serviceSolutionsForViewer(createFieldWorkspace(data,[ROLE_CODES.INSTALLER],[id]),false,[id],[id]);
    assert.deepEqual(view.orders[0].installerAdjustments.map((x:any)=>x.id),[adjustId]);
  }
});

test('a paid project adjustment cannot mark the partially paid base installation as settled',()=>{
  const data=sample(), order=data.orders[0];
  order.windowsInstallerPayManual={'direction:solar_film':1062.10};
  order.quickProjectImportedCompleted=false; order.historyMode=false;
  order.payouts=[{id:'base-partial',userId:'sample-i1',amount:481.05,paid:true,paidAt:'2026-12-23T12:00:00Z'}];
  order.installerAdjustments=[{id:'paid-extra',userId:'sample-i1',amount:50,date:'2026-12-21',reason:'Extra work',alreadyPaid:true}];
  const inspect=new vm.Script(source+`
  crmShellRun=function(input){const {payload,viewer}=JSON.parse(input);db=payload;migrateSchema();state.currentUserId=viewer.legacyUserIds[0];state.lang='ru';
    const o=db.orders.find(x=>x.id==='sample-o');syncInstallerAdjustmentCash(o,o.installerAdjustments[0]);
    const getRows=()=>calcUserPayoutForPeriod('sample-i1',new Date('2026-12-21T08:00:00Z'),new Date('2026-12-28T07:59:59Z')).breakdown.filter(x=>x.orderId===o.id).map(x=>({kind:x.kind,amount:x.amount,paid:x.paid===true}));
    const partial=getRows();o.payouts.push({id:'base-remainder',userId:'sample-i1',amount:50,paid:true});const complete=getRows();
    return JSON.stringify({partial,complete});
  };`);
  const r:any=runCrmEngine(data,owner,{model:'overview'},inspect);
  assert.deepEqual(r.partial,[{kind:'per_sqft',amount:531.05,paid:false},{kind:'adjustment',amount:50,paid:true}]);
  assert.deepEqual(r.complete,[{kind:'per_sqft',amount:531.05,paid:true},{kind:'adjustment',amount:50,paid:true}]);
});
