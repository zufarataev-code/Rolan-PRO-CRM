import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {composeEngineSource,runCrmEngine} from './engine';
import {protectManagerPay} from '../legacy-crm/manager-pay-protection';

const source=composeEngineSource();
const owner={legacyUserIds:['u_o1'],role:'owner' as const,timeZone:'America/Los_Angeles'};
const seed:any=runCrmEngine(null,owner,{model:'overview'},new vm.Script(source+'\ncrmShellRun=function(){seedDemo();migrateSchema();return JSON.stringify(db)};'));
function fixture(){
 const payload=structuredClone(seed); payload.orders=[];
 const create=(id:string)=>({id,name:id,role:'installer',active:true,createdAt:'2026-12-01T08:00:00Z',payConfig:{type:'per_sqft',payrollStartsOn:'2026-12-14',payrollStatementStartsOn:'2026-12-21'}});
 payload.users=[payload.users.find((u:any)=>u.id==='u_o1'),create('installer-a'),create('installer-b')];
 payload.payrollBonuses=[{id:'a-old',userId:'installer-a',amount:1848,date:'2026-12-20',note:'prior work'},{id:'a-last',userId:'installer-a',amount:1305,date:'2026-12-27'},{id:'a-current',userId:'installer-a',amount:397,date:'2026-12-30'},{id:'b-secret',userId:'installer-b',amount:9876.54,date:'2026-12-30',note:'PRIVATE OTHER EMPLOYEE'}];
 payload.payrollPayments=[{id:'prior-payment',userId:'installer-a',amount:1600,paidAt:'2026-12-25T18:00:00Z',periodStart:'2026-12-14',periodEnd:'2026-12-20',allocations:[{amount:1600,date:'2026-12-20'}]}];payload.payrollWeekMarks=[];return payload;
}
const req=(date:string,end:string)=>({model:'installerStatement' as const,week:date,from:`${date}T08:00:00Z`,to:`${end}T07:59:59.999Z`});
const asInstaller={legacyUserIds:['installer-a'],role:'installer' as const,timeZone:'America/Los_Angeles'};
test('confirmed carry matches canonical owner payroll without adding a second accrual',()=>{
 const p=fixture(),before=JSON.stringify(p),request=req('2026-12-28','2027-01-04');
 const r:any=runCrmEngine(p,asInstaller,request);
 const o:any=runCrmEngine(p,owner,{model:'overview'},new vm.Script(source+`\ncrmShellRun=function(input){db=JSON.parse(input).payload;migrateSchema();state.currentUserId='u_o1';const start=new Date('2026-12-28T08:00:00Z'),end=new Date('2027-01-04T07:59:59.999Z');return JSON.stringify(payrollPeriodDue('installer-a',start,end,calcUserPayoutForPeriod('installer-a',start,end).total));};`));
 assert.equal(r.pay.carry,1553); assert.equal(r.pay.accrued,397);assert.equal(r.pay.paid,0);assert.equal(r.pay.balance,1950);assert.equal(r.pay.balance,o.total);assert.equal(r.pay.carry,o.carry);
 assert.equal(JSON.stringify(p),before);assert.doesNotMatch(JSON.stringify(r),/9876\.54|PRIVATE OTHER EMPLOYEE|installer-b/);
 const older:any=runCrmEngine(p,asInstaller,req('2026-12-21','2026-12-28'));assert.equal(older.pay.accrued,1305);assert.equal(older.pay.carry,248);assert.equal(older.pay.balance,1553);
 const hidden:any=runCrmEngine(p,asInstaller,req('2026-12-14','2026-12-21'));assert.equal(hidden.pay.hidden,true);assert.equal(hidden.pay.accrued,0);assert.equal(hidden.pay.paid,0);assert.equal(hidden.pay.carry,0);
});
test('unconfirmed carry stays hidden, and only owner can change statement visibility',()=>{
 const p=fixture();delete p.users[1].payConfig.payrollStatementStartsOn;
 const r:any=runCrmEngine(p,asInstaller,req('2026-12-28','2027-01-04'));assert.equal(r.pay.carry,0);assert.equal(r.pay.accrued,397);
 const next=structuredClone(p);next.users[1].payConfig.payrollStatementStartsOn='2026-12-21';protectManagerPay(p,next,false,['installer-a']);assert.equal(next.users[1].payConfig.payrollStatementStartsOn,undefined);
 const allowed=structuredClone(p);allowed.users[1].payConfig.payrollStatementStartsOn='2026-12-21';protectManagerPay(p,allowed,true);assert.equal(allowed.users[1].payConfig.payrollStatementStartsOn,'2026-12-21');
});
