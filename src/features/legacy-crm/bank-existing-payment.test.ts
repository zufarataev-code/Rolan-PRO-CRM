import assert from "node:assert/strict";
import test from "node:test";
import {bankExistingPaymentValidation} from "./bank-existing-payment";
const id="fe6aa135-5b7b-4e87-a962-14f742640090";
const original={id:"p",amount:5005,date:"2026-12-23",method:"zelle",note:"Оплата из старой CRM"};
const before={orders:[{id:"a",number:"R-1",paid:5005,status:"completed",payments:[original]}]};
const after={orders:[{...before.orders[0],payments:[{...original,amount:2505},{...original,id:"p2",amount:2500,date:"2026-12-01",bankTransactionId:id,reconciliationSourcePaymentId:"p"}]}]};
test("server allows exact owner reconciliation evidence without increasing a completed payment",()=>{
 const r=bankExistingPaymentValidation(before,after,true);assert.equal(r.error,null);assert.deepEqual(r.evidence,[{transactionId:id,amount:2500,day:"2026-12-01"}]);
 assert.ok(bankExistingPaymentValidation(before,after,false).error);
});
test("server rejects added receipts that increase project total, duplicate bank ID or changed status",()=>{
 let x=structuredClone(after);x.orders[0].payments[0].amount=5005;assert.ok(bankExistingPaymentValidation(before,x,true).error);
 let y={orders:[...after.orders,{...after.orders[0],id:"b"}]};assert.ok(bankExistingPaymentValidation(before,y,true).error);
 let z=structuredClone(after);z.orders[0].status="new";assert.ok(bankExistingPaymentValidation(before,z,true).error);
});
test("unrelated existing historical duplicates are not newly rejected",()=>{
 const x={orders:[...after.orders,{...after.orders[0],id:"b"}]};assert.equal(bankExistingPaymentValidation(x,x,true).error,null);
});
