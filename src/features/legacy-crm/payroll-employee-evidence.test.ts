import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import {readFileSync} from "node:fs";
const stages=readFileSync("private/legacy/production-stages.js","utf8");
const html=readFileSync("private/legacy/rolanpro-crm-cloud.html","utf8");
const fn=(name:string,source=stages)=>{const start=source.indexOf("function "+name+"(");assert.ok(start>=0,name);return source.slice(start,source.indexOf("\n}\n",start)+3)};
const beginning=new Date("2026-12-14T08:00:00Z"),ending=new Date("2026-12-21T07:59:59.999Z");
const followingStart=new Date("2026-12-21T08:00:00Z"),followingEnd=new Date("2026-12-28T07:59:59.999Z");
const person="installer";
const rows=[
 {kind:"per_sqft",orderId:"aviv",stageId:null,accrualId:"offering:smart",date:"2026-12-16T18:00:00Z",amount:215.24305522141566,paid:false},
 {kind:"bonus",orderId:null,stageId:null,accrualId:"bonus:one",date:"2026-12-20T20:00:00Z",amount:67.5,paid:false},
 {kind:"per_sqft",orderId:"kate",stageId:null,accrualId:null,date:"2026-12-18T20:00:00Z",amount:471,paid:true},
];
function setup(){
 const batch={id:"batch",userId:person,amount:1600,paidAt:"2026-12-25T19:06:00Z",periodStart:beginning.toISOString(),periodEnd:ending.toISOString(),allocations:[
 {orderId:"aviv",stageId:null,accrualId:"offering:smart",kind:"per_sqft",date:rows[0].date,amount:215.24},
 {orderId:null,stageId:null,accrualId:"bonus:one",kind:"bonus",date:rows[1].date,amount:34.61},
 {orderId:"kate",stageId:null,accrualId:null,kind:"per_sqft",date:rows[2].date,amount:471},
 {orderId:"another",stageId:null,accrualId:"offering:smart",kind:"per_sqft",date:rows[0].date,amount:879.15},
 ]};
 const orders=[{id:"aviv",payouts:[{userId:person,paid:true,paymentBatchId:"batch",accrualId:"offering:smart",type:"per_sqft",amount:215.24}]},
 {id:"kate",payouts:[{userId:person,paid:true,paymentBatchId:"batch",accrualId:null,type:"per_sqft",amount:471}]},
 {id:"another",payouts:[]},{id:"unrelated",payouts:[]}];
 const db={payrollPayments:[batch],orders};
 const context:any=vm.createContext({db, financeDate:(v:string)=>new Date(v),getUser:()=>({role:"installer"}),fmtMoney:(v:number)=>"$"+v.toFixed(2),
 payrollActiveWeekMark:()=>null,payrollPeriodBounds:()=>({startYmd:"2026-12-14"})});
 vm.runInContext([fn("payrollPeriodAllocatedAmount",html),fn("payrollPaidForPeriod",html),fn("payrollEmployeePaymentEvidence"),fn("payrollEmployeeAccrualEvidence"),fn("payrollEmployeeAccrualLabel")].join("\n"),context);
 return {db,context};
}
test("Dec 25 $1600 transfer belongs to Dec14–20 and is one record, not a second payment",()=>{
 const {db,context:c}=setup(), before=JSON.stringify(db);
 assert.equal(c.payrollPaidForPeriod(person,beginning,ending),1600);
 const earned=c.payrollEmployeePaymentEvidence(person,beginning,ending,1600);
 assert.equal(earned.rows.length,1);assert.equal(earned.rows[0].allocatedAmount,1600);assert.equal(earned.cash,0);
 assert.equal(earned.rows[0].paidAt,"2026-12-25T19:06:00Z");assert.equal(earned.legacyAllocated,0);
 const cash=c.payrollEmployeePaymentEvidence(person,followingStart,followingEnd,0);
 assert.equal(cash.rows.length,1);assert.equal(cash.rows[0].allocatedAmount,0);assert.equal(cash.rows[0].cashAmount,1600);
 const both=c.payrollEmployeePaymentEvidence(person,beginning,followingEnd,1600);
 assert.equal(both.rows.length,1);assert.equal(both.allocated,1600);assert.equal(both.cash,1600);
 assert.equal(JSON.stringify(db),before);
});
test("215.243055... accrual is fully paid by exact allocation 215.24; mirror counted once",()=>{
 const {context:c}=setup();const e=c.payrollEmployeeAccrualEvidence(person,rows[0],rows);
 assert.equal(e.paid,true);assert.equal(e.paidAmount,215.24);assert.equal(e.remaining,0);
 assert.equal(c.payrollEmployeeAccrualLabel({...rows[0],paymentEvidence:e}),"выплачено");
 const other=c.payrollEmployeeAccrualEvidence(person,{...rows[0],orderId:"unrelated"},[]);
 assert.equal(other.paid,false);assert.equal(other.paidAmount,0,"another project using same rate is not payment");
});
test("partially paid bonus preserves exact paid amount and residual, and is not presented as unpaid",()=>{
 const {context:c}=setup();const e=c.payrollEmployeeAccrualEvidence(person,rows[1],rows);
 assert.equal(e.paid,false);assert.equal(e.partial,true);assert.equal(e.paidAmount,34.61);assert.equal(e.remaining,32.89);
 assert.match(c.payrollEmployeeAccrualLabel({...rows[1],paymentEvidence:e}),/34.61.*32.89/);
 const k=c.payrollEmployeeAccrualEvidence(person,rows[2],rows);
 assert.equal(k.paid,true);assert.equal(k.paidAmount,471,"legacy null key is still exact by project; mirrored payment not duplicated");
});
test("same order and reused identity is not invented line allocation, period mark independent",()=>{
 const {context:c}=setup();const e=c.payrollEmployeeAccrualEvidence(person,rows[0],[rows[0],{...rows[0],date:"2026-12-17T18:00:00Z"}]);
 assert.equal(e.unresolved,true);assert.equal(e.paid,false);
 c.payrollActiveWeekMark=()=>({amount:1000});
 const marked=c.payrollEmployeeAccrualEvidence(person,{...rows[0],orderId:"unrelated"},[]);
 assert.equal(marked.paid,false);assert.equal(marked.marked,true);
 assert.match(c.payrollEmployeeAccrualLabel({...rows[0],paymentEvidence:marked}),/неделя отмечена/);
});
test("owner card and print history use the same read-only evidence captions, not a cash-date-only footer",()=>{
 const card=fn("openEmployeeCard"), pdf=fn("employeeCardPdf"), stats=fn("employeeWorkStats");
 assert.match(stats,/payrollEmployeePaymentEvidence\(user.id,start,end,applied\)/);
 assert.match(stats,/payrollEmployeeAccrualEvidence/);
 for(const text of [card,pdf]){assert.match(text,/За выбранные работы/);assert.match(text,/выбранные даты/);assert.match(text,/payrollEmployeeAccrualLabel/);assert.doesNotMatch(text,/В этом периоде выплат не было/);}
});
