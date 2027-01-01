import test from "node:test";
import assert from "node:assert/strict";
import { ROLE_CODES } from "@/lib/auth/constants";
import { createFieldWorkspace } from "./field-workspace";
import { serviceSolutionsForViewer } from "./service-solutions";
import { protectHistoricalExternalDeposit } from "./historical-external-deposit";

const proof={source:"tintwiz",kind:"approved_external_proposal",status:"approved",operationalHold:true,providerChargeId:"ch_synthetic",approvedTotal:250,depositAmount:100};
const payment={id:"pay_agent_synthetic",kind:"deposit",amount:100,date:"2026-12-31",method:"card",tintwizProposalId:"1111",providerChargeId:"ch_synthetic",providerBalanceId:"txn_synthetic",providerFee:3,providerNet:97,note:"TintWiz approved proposal 1111 · historical Stripe deposit",confirmed:true};
const sample=():any=>({users:[{id:"owner",role:"owner"},{id:"field",role:"measurer"},{id:"manager",role:"manager"}],clients:[{id:"c"}],orders:[
  {id:"o",clientId:"c",managerId:"manager",measurerId:"field",status:"measurement_scheduled",paid:100,payments:[payment],historicalExternalDepositEvidence:proof,timeline:[{key:"measurement_scheduled"},{key:"ai_gateway_historical_deposit",note:"Аванс $100 подтверждён"}]},
  {id:"other",paid:20,payments:[{id:"ordinary",date:"2026-12-01",amount:20,note:"ordinary"}]},
],archivedOrders:[]});

test("field workspace sees neither external proof, payment nor historical deposit timeline amount",()=>{
  const field=createFieldWorkspace(sample(),[ROLE_CODES.CONSULTANT],["field"]);
  const o=(field.orders as any[])[0];
  assert.equal(o.id,"o");
  assert.equal(o.historicalExternalDepositEvidence,undefined);
  assert.equal(o.payments,undefined);
  assert.deepEqual(o.timeline,[{key:"measurement_scheduled"}]);
});
test("office non-owner output retains existing gross payment fields but hides processor IDs and external approved evidence including archived cards",()=>{
  const s=sample();s.archivedOrders=[{...structuredClone(s.orders[0]),id:"archive"}];
  const view=serviceSolutionsForViewer(s,false,[],["manager"]) as any;
  for(const o of [view.orders[0],view.archivedOrders[0]]) {
    assert.equal(o.historicalExternalDepositEvidence,undefined);
    assert.equal(o.payments[0].amount,100);assert.equal(o.payments[0].date,"2026-12-31");assert.equal(o.payments[0].kind,"deposit");
    assert.equal(o.payments[0].providerChargeId,undefined);assert.equal(o.payments[0].providerFee,undefined);assert.equal(o.payments[0].providerNet,undefined);
    assert.equal(o.payments[0].tintwizProposalId,undefined);assert.equal(o.payments[0].note,"Исторический аванс");
  }
  assert.deepEqual(view.orders[1],s.orders[1]);assert.equal(s.orders[0].payments[0].providerChargeId,"ch_synthetic");
  assert.deepEqual(serviceSolutionsForViewer(s,true),s);
});
test("ordinary manager save preserves exact hidden gateway evidence and accepts unrelated payment; owner deletion cannot erase verified receipt",()=>{
  const s=sample(),next=serviceSolutionsForViewer(s,false) as any;
  next.orders[0].payments.push({id:"later",amount:20,date:"2027-01-03",note:"ordinary"});
  protectHistoricalExternalDeposit(s,next);
  assert.deepEqual(next.orders[0].historicalExternalDepositEvidence,proof);
  assert.deepEqual(next.orders[0].payments.find((p:any)=>p.id===payment.id),payment);
  assert.equal(next.orders[0].paid,120);assert.deepEqual(next.orders[1],s.orders[1]);
  const deleted=structuredClone(s);deleted.orders[0].payments=[];delete deleted.orders[0].historicalExternalDepositEvidence;deleted.orders[0].paid=0;
  protectHistoricalExternalDeposit(s,deleted);
  assert.deepEqual(deleted.orders[0].payments,[payment]);assert.equal(deleted.orders[0].paid,100);
  const forged=structuredClone(s);forged.orders[1].historicalExternalDepositEvidence=proof;forged.orders[1].payments.push(payment);forged.orders[1].paid=120;
  protectHistoricalExternalDeposit(s,forged);assert.deepEqual(forged.orders[1],s.orders[1]);
});
