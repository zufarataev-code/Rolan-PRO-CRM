import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { applyBankPayout, aliasKey, bankEvidenceFingerprint, canRememberAlias, isEligible, recordedPayrollMatches, payrollMatch, previewToken, type BankPayTransaction } from "./payroll-settlement";
import { composeEngineSource, runCrmEngine } from "@/features/crm-shell/engine";
import { periodProfit } from "@/features/crm-shell/profit";
const src=composeEngineSource();
const owner={role:"owner" as const,legacyUserIds:["u_o1"],timeZone:"America/Los_Angeles"};
const seed=runCrmEngine<Record<string,any>>(null,owner,{model:"overview"},new vm.Script(src+"\ncrmShellRun=function(){seedDemo();migrateSchema();return JSON.stringify(db)}"));
const base:BankPayTransaction={id:"tx1",accountId:"account1",accountIdentity:"bank1|8527|checking",name:"Zelle to confirmed recipient",merchant:null,date:"2026-12-31",amount:100,currency:"USD",pending:false,removed:false,category:"TRANSFER",confirmedCategory:false};
const input={employeeId:"u_i1",from:"2026-12-28",to:"2026-12-30"};
function fixture(){
  const data=structuredClone(seed);
  data.users.find((u:any)=>u.id==="u_i1").payConfig={type:"fixed_per_job",fixedPerJob:100,payrollStartsOn:"2026-12-28"};
  data.orders=[{...data.orders[0],id:"order1",installerIds:["u_i1"],createdAt:"2026-12-28T20:00:00Z",installationDoneAt:"2026-12-30T20:00:00Z",actSignedAt:null,paidAt:null,installationAt:null,payouts:[],installerAdjustments:[],serviceStages:[],stages:[],_importSource:null}];
  data.payrollPayments=[];data.payrollWeekMarks=[];data.payrollBonuses=[];data.finance={accounts:[],transactions:[]};
  return data;
}
test("pending/removed/refund/non-USD and confirmed non-payroll are ineligible",()=>{
  for(const variant of [{pending:true},{removed:true},{amount:-100},{currency:null},{currency:"EUR"},{confirmedCategory:true}]) assert.equal(isEligible({...base,...variant}),false);
  assert.equal(isEligible(base),true);
});
test("exact bank account and descriptor alias never infer from amount or partial name",()=>{
  assert.equal(canRememberAlias({...base,name:"Zelle payment 123456"}),false);
  assert.equal(canRememberAlias(base),true);
  assert.notEqual(aliasKey(base),aliasKey({...base,accountId:"account2"}));
  assert.notEqual(aliasKey(base),aliasKey({...base,name:base.name+" extra"}));
  assert.throws(()=>payrollMatch(fixture(),base,[{key:aliasKey(base),employeeId:"other",verifiedBy:"owner",verifiedAt:"y"}],input,owner.legacyUserIds),/другого сотрудника/);
});
test("existing batch link preserves all accruals and amount, same transaction or duplicate connection rejected",()=>{
  const data=fixture();
  data.payrollPayments=[{id:"old",userId:"u_i1",amount:100,paidAt:"2026-12-31T20:00:00Z",periodStart:"2026-12-28T08:00:00Z",periodEnd:"2026-12-31T07:59:59Z",allocations:[{amount:100}]}];
  const plan=payrollMatch(data,base,[],{...input,existingBatchId:"old"},owner.legacyUserIds);
  assert.equal(plan.mode,"link");
  const next=applyBankPayout(data,base,plan,"owner","2026-12-31T21:00:00Z");
  assert.equal(next.payrollPayments.length,1);assert.equal(next.payrollPayments[0].amount,100);assert.deepEqual(next.orders,data.orders);assert.deepEqual(next.finance,data.finance);
  assert.equal(next.payrollPayments[0].bankTransactionId,base.id);
  assert.throws(()=>payrollMatch(next,base,[],input,owner.legacyUserIds),/уже связана/i);
  assert.equal(bankEvidenceFingerprint(base),bankEvidenceFingerprint({...base,id:"other",accountId:"duplicate"}));
  assert.throws(()=>payrollMatch(next,{...base,id:"other",accountId:"duplicate"},[],input,owner.legacyUserIds),/Похожая/);
});
test("exact canonical full payroll accrual is previewed then settled without changing cost or rate",()=>{
  const data=fixture();
  const plan=payrollMatch(data,base,[],input,owner.legacyUserIds);
  assert.equal(plan.mode,"create");
  assert.equal(plan.cents,10000);
  assert.equal(previewToken(1,base,plan),previewToken(1,base,payrollMatch(data,base,[],input,owner.legacyUserIds)));
  const next=applyBankPayout(data,base,plan,"owner","2026-12-31T21:00:00Z");
  assert.equal(next.payrollPayments.length,1);
  assert.equal(next.orders[0].payouts.length,1);
  assert.equal(next.orders[0].payouts[0].amount,100);
  assert.deepEqual(next.users,data.users);
  // Direct engine allocation for same period is now blocked (paid).
  assert.throws(()=>payrollMatch(next,{...base,id:"tx2",name:"Zelle other"},[],input,owner.legacyUserIds),/ручная выплата/);
  assert.equal(data.orders[0].payouts.length,0);
  assert.deepEqual(next.finance,data.finance);
  assert.equal(periodProfit({revenue:500,costs:{film:20,installers:100,managers:0,salaries:0,other:0},bank:{connected:true,spent:[{code:"INSTALLER_PAY",total:100,label:"",count:1}]},spentInCrm:[]}).left,380);
});
test("partial payment, no obligation, manual journal and later mark are blocked",()=>{
  const held=payrollMatch(fixture(),{...base,amount:50},[],input,owner.legacyUserIds);assert.equal(held.mode,"hold");assert.throws(()=>applyBankPayout(fixture(),base,held,"owner","now"),/Нет однозначного/);
  const data=fixture();data.finance.transactions=[{type:"expense",category:"payroll",date:"2026-12-31",amount:100}];
  assert.throws(()=>payrollMatch(data,base,[],input,owner.legacyUserIds),/ручная выплата/);
  const marked=fixture();marked.payrollWeekMarks=[{id:"w",userId:"u_i1",weekStart:"2026-12-28",amount:100}];
  assert.equal(payrollMatch(marked,base,[],input,owner.legacyUserIds).mode,"hold");
});

test("Dec 25 sent, Dec 28 posted, Dec 14–20 earned: existing $1600 batch & expense link exactly once",()=>{
 const data=fixture(), t={...base,date:"2026-12-28",amount:1600};
 data.payrollPayments=[{id:"old",userId:"u_i1",amount:1600,paidAt:"2026-12-25T19:06:00Z",periodStart:"2026-12-14T08:00:00Z",periodEnd:"2026-12-21T07:59:59Z",allocations:[{amount:1600}]}];
 data.finance.transactions=[{id:"fin",type:"expense",category:"payroll",date:"2026-12-28",amount:1600,bankTransactionId:t.id}];
 let options={employeeId:"u_i1",from:"2026-12-14",to:"2026-12-20",existingBatchId:"old",sentDate:"2026-12-25",externalRef:"test-receipt-1",existingFinanceId:"fin"};
 assert.throws(()=>payrollMatch(data,t,[],{...options,externalRef:""},owner.legacyUserIds),/номер подтверждения/);
 assert.throws(()=>payrollMatch(data,t,[],{...options,existingFinanceId:undefined},owner.legacyUserIds),/выберите точную/i);
 const plan=payrollMatch(data,t,[],options,owner.legacyUserIds);
 assert.equal(plan.mode,"link");
 const next=applyBankPayout(data,t,plan,"owner","2026-12-31T20:00:00Z");
 assert.equal(next.payrollPayments.length,1);assert.equal(next.payrollPayments[0].paidAt,data.payrollPayments[0].paidAt);
 assert.equal(next.payrollPayments[0].bankSentDate,"2026-12-25");assert.equal(next.payrollPayments[0].bankPostedDate,"2026-12-28");
 assert.equal(next.finance.transactions.length,1);assert.equal(next.finance.transactions[0].payrollPaymentId,"old");
 const posted={...t,category:"INSTALLER_PAY",confirmedCategory:true};
 assert.equal(recordedPayrollMatches(next.payrollPayments[0],posted,options),true);
 assert.equal(recordedPayrollMatches(next.payrollPayments[0],posted,{...options,from:"2026-12-13"}),false);
 const financeProjection=new vm.Script(src+"\ncrmShellRun=function(input){db=JSON.parse(input).payload; return JSON.stringify(financeAllRows().filter(r=>r.payrollPaymentId==='old'))}");
 const cashRows=runCrmEngine<any[]>(next,owner,{model:"overview"},financeProjection);
 assert.equal(cashRows.length,1);assert.equal(cashRows[0].amount,1600);assert.equal(cashRows[0].id,"fin");
 assert.deepEqual(next.orders,data.orders);assert.equal(data.finance.transactions[0].payrollPaymentId,undefined);
 assert.throws(()=>payrollMatch(next,{...t,id:"another",name:"Zelle other"},[],options,owner.legacyUserIds),/номер подтверждения/);
});
test("Nov 27 sent, Nov 30 posted, Nov 16–22 earned remain separate: historical before payroll boundary is hold",()=>{
 const data=fixture(),t={...base,date:"2026-11-30",amount:1100};
 const options={employeeId:"u_i1",from:"2026-11-16",to:"2026-11-22",sentDate:"2026-11-27",externalRef:"test-receipt-2"};
 const plan=payrollMatch(data,t,[],options,owner.legacyUserIds);assert.equal(plan.mode,"hold");
 assert.equal(plan.sentDate,"2026-11-27"); assert.equal(plan.from,"2026-11-16");
 assert.throws(()=>applyBankPayout(data,t,plan,"owner","now"),/Нет однозначного/);assert.equal(data.payrollPayments.length,0);
});
test("monthly manager advance and installer overpayment are preview hold, no cash or credit mutation",()=>{
 const data=fixture(),manager=data.users.find((u:any)=>u.role==="manager");
 const managerPlan=payrollMatch(data,base,[],{employeeId:manager.id,from:"2026-12-01",to:"2026-12-31",purpose:"advance"},owner.legacyUserIds);
 assert.equal(managerPlan.mode,"hold");assert.throws(()=>applyBankPayout(data,base,managerPlan,"owner","now"),/Аванс/);
 const over=payrollMatch(data,{...base,amount:150},[],input,owner.legacyUserIds);
 assert.equal(over.mode,"hold");assert.throws(()=>applyBankPayout(data,base,over,"owner","now"),/Нет однозначного/);
 assert.equal(data.payrollPayments.length,0);assert.equal(data.finance.transactions.length,0);
});
