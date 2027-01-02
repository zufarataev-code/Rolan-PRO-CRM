import test from "node:test";
import assert from "node:assert/strict";
import { mayReadLedger, payrollEvidence, stockEvidence } from "./ledger-evidence";
import { isOperationsAgentWriteAction,isOperationsAgentAction } from "./policy";
test("ledger access is read-only and owner-issued wide service only",()=>{
  assert.equal(mayReadLedger(null,["AI_SERVICE"]),true);
  assert.equal(mayReadLedger(["manager"],["AI_SERVICE"]),false);
  assert.equal(mayReadLedger(null,["MANAGER"]),false);
  for(const key of ["get_crm_payroll_evidence","get_crm_stock_evidence"]){
    assert.ok(isOperationsAgentAction(key));assert.equal(isOperationsAgentWriteAction(key),false);
  }
});
test("payroll keeps cash date, work dates and mirrored project payout distinct, no employee data leaked",()=>{
  const payload={users:[{id:"u1",password:"not exposed"},{id:"u2"}],payrollPayments:[{id:"b1",userId:"u1",paidAt:"2031-01-01T07:00:00Z",periodStart:"2030-12-21",periodEnd:"2030-12-27",amount:1234.56,allocations:[{orderId:"p",amount:1234.56,date:"2030-12-23",secret:"never"}]},{id:"b2",userId:"u2",paidAt:"2030-12-25",amount:1234.56}],orders:[{id:"p",number:"P",payouts:[{id:"mirror",userId:"u1",amount:1234.56,paid:true,paidAt:"2031-01-01T07:00:00Z",accruedAt:"2030-12-23",paymentBatchId:"b1"}]}]};
  const before=JSON.stringify(payload);
  const base={user_id:"u1",month:"2030-12"};
  const batch=payrollEvidence(payload,{...base,kind:"batches"});
  assert.ok(batch.ok);assert.equal(batch.total,1);assert.equal(batch.items[0].paidAt,"2031-01-01T07:00:00Z");assert.equal(batch.items[0].periodStart,"2030-12-21");assert.equal(JSON.stringify(batch).includes("secret"),false);
  const mirror=payrollEvidence(payload,{...base,kind:"project_payouts"});
  assert.ok(mirror.ok);assert.equal(mirror.items[0].paymentBatchId,"b1");assert.match(mirror.warning,/must not be added/);
  assert.equal(JSON.stringify(payload),before);
  assert.equal(payrollEvidence(payload,{...base,user_id:"other",kind:"batches"}).ok,false);
});
test("work month selects late paid batch and missing source is not converted to cash",()=>{
  const payload={users:[{id:"u"}],payrollPayments:[{id:"late",userId:"u",paidAt:"2031-01-15",amount:100,periodStart:"2030-11-25",periodEnd:"2030-12-02"},{id:"unrelated",userId:"u",paidAt:"2031-01-15",amount:50}],payrollWeekMarks:[{id:"mark",userId:"u",weekStart:"2030-12-21",amount:100}]};
  const batch=payrollEvidence(payload,{user_id:"u",month:"2030-12",kind:"batches"});
  assert.ok(batch.ok);assert.equal(batch.total,1);assert.equal(batch.items[0].id,"late");
  const mark=payrollEvidence(payload,{user_id:"u",month:"2030-12",kind:"week_marks"});
  assert.ok(mark.ok);assert.equal(mark.items[0].kind,"week_mark");assert.match(mark.warning,/not cash/);
});
test("stock exact roll and project preserve stored quantities and keep movement separate",()=>{
  const payload={settings:{catalog:[{id:"c",brand:"Brand",model:"Privacy",shortName:"DEMO25"}]},inventory:[{id:"roll",catalogId:"c",rollCode:"CODE",widthMm:1524,originalLengthM:30,remainingLengthM:5,_consumed:[{orderId:"p",lengthM:20,at:"2030-12-21T08:00:00Z"},{orderId:"q",lengthM:5,at:"2030-11-20T08:00:00Z"}]}],inventoryMovements:[{id:"m",kind:"film",itemId:"roll",direction:"issue",qty:20,unit:"m",orderId:"p",at:"2030-12-21T08:00:00Z"}],warehouseReceipts:[{id:"r",kind:"film",inventoryId:"roll",reference:"INV",total:100,date:"2030-11-01"}]};
  const before=JSON.stringify(payload);
  const roll=stockEvidence(payload,{kind:"rolls",query:"DEMO25",project_id:"p"});
  assert.ok(roll.ok);assert.equal(roll.items[0].remainingLengthM,5);assert.deepEqual(roll.items[0].consumed,[{orderId:"p",lengthM:20,at:"2030-12-21T08:00:00Z"}]);
  const move=stockEvidence(payload,{kind:"movements",query:"CODE",month:"2030-12",project_id:"p"});
  assert.ok(move.ok);assert.equal(move.items[0].qty,20);assert.equal(move.items[0].stock_kind,"film");
  const receipt=stockEvidence(payload,{kind:"receipts",query:"INV"});
  assert.ok(receipt.ok);assert.equal(receipt.items[0].total,100);
  assert.equal(stockEvidence(payload,{kind:"receipts",project_id:"p"}).ok,false);
  assert.equal(JSON.stringify(payload),before);
});
test("finance linkage uses only exact employee or payroll batch, never matching amount alone",()=>{
  const payload={users:[{id:"u"}],payrollPayments:[{id:"b",userId:"u",bankSentDate:"2030-12-25",bankPostedDate:"2030-12-28",amount:876.54}],finance:{transactions:[{id:"linked",date:"2030-12-28",amount:876.54,payrollPaymentId:"b",bankTransactionId:"tx"},{id:"unmatched",date:"2030-12-28",amount:876.54,bankTransactionId:"other"}]}};
  const result=payrollEvidence(payload,{user_id:"u",month:"2030-12",kind:"finance_links"});
  assert.ok(result.ok);assert.equal(result.total,1);assert.equal(result.items[0].bankTransactionId,"tx");
  const batch=payrollEvidence(payload,{user_id:"u",month:"2030-12",kind:"batches"});
  assert.ok(batch.ok);assert.equal(batch.items[0].bankSentDate,"2030-12-25");assert.equal(batch.items[0].bankPostedDate,"2030-12-28");
});
test("cross-month week marks preserve week beginning in December and ending in January",()=>{
  const p={users:[{id:"u"}],payrollWeekMarks:[{id:"week",userId:"u",weekStart:"2030-12-30",amount:987.65}]};
  const result=payrollEvidence(p,{user_id:"u",month:"2031-01",kind:"week_marks"});
  assert.ok(result.ok);assert.equal(result.total,1);
});
test("consumables remain separate current book quantities with original units",()=>{
  const p={supplies:[{id:"s",name:"Silicone",sku:"S",unit:"pcs",qty:4,costPerUnit:5,note:"not exposed"}]};
  const result=stockEvidence(p,{kind:"supplies",query:"silicone"});
  assert.ok(result.ok);assert.equal(result.items[0].qty,4);assert.equal(result.items[0].unit,"pcs");assert.equal("note" in result.items[0],false);
  assert.equal(stockEvidence(p,{kind:"supplies",month:"2030-12"}).ok,false);
});
