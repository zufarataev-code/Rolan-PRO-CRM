import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { planHistoricalStripeDeposit,verifyStripeDepositCharge,verifyCheckoutDepositProposal } from "./crm-historical-stripe-deposit";

const now = new Date("2027-01-01T19:00:00Z");
const owner = {actorUserId:"synthetic-service-owner",scope:null,source:"chatgpt",roles:["AI_SERVICE"]};
const provider = {
  id:"ch_syntheticDeposit001", payment_intent:"pi_syntheticDeposit001", amount:100000,amount_captured:100000,
  livemode:true,paid:true,captured:true,status:"succeeded",disputed:false,refunded:false,amount_refunded:0,currency:"usd",
  billing_details:{email:"TEST-CUSTOMER@example.test"},receipt_email:"test-customer@example.test",
  created:Date.parse("2027-01-01T01:10:20Z")/1000,metadata:{},
  balance_transaction:{id:"txn_syntheticDeposit001",fee:2920,net:97080,amount:100000,currency:"usd",source:"ch_syntheticDeposit001",created:Date.parse("2027-01-01T01:10:21Z")/1000},
};
const receipt = verifyStripeDepositCharge(provider)!;
const args = {mode:"preview",project:"o-test",tintwiz_project_id:"123456",tintwiz_share_id:"123457",tintwiz_proposal_id:"123458",source_proposal_status:"approved",source_payment_kind:"deposit",
  source_approved_total:2500,charge_id:provider.id,expected_amount:1000,source_paid_at:"2026-12-31T17:10:20-08:00"};
const state = ():any => ({
  users:[{id:"u-owner",role:"owner"}],clients:[{id:"c-test",email:"test-customer@example.test",phone:"0005550100"},{id:"c-other",email:"another@example.test",phone:"0005550101"}],
  orders:[{id:"o-test",number:"TEST-001",clientId:"c-test",status:"measurement_scheduled",paymentTerms:"deposit_before_work",paid:0,payments:[],depositReceived:false,
    projectEstimateSnapshot:{revenue:2499.74},kpOnline:{proposalId:"internal-pending-proposal",depositId:"internal-pending-deposit",depositStatus:"pending",amount:1249.87},stripe:{paid:false},
    serviceType:"protective_film",extraServices:["synthetic-existing"],installationAt:null,installerIds:[],extraExpenses:[{id:"cost-1",amount:12}],timeline:[]}],
  archivedOrders:[],finance:{transactions:[]},payrollPayments:[{id:"payroll-1"}],inventory:[{id:"roll-1"}],proposalObjects:[{id:"internal-pending-proposal",status:"draft"}],
});
const plan=(s:any,a:any=args,input:any=owner,r=receipt)=>planHistoricalStripeDeposit(s,12,a,input,r,now);
const preview=(s:any,a:any=args)=>{const x=plan(s,a);assert.ok(x.ok,x.ok?"":x.message);return x;};
const apply=(s:any,a:any=args)=>plan(s,{...a,mode:"apply",confirm:true,review_token:preview(s,a).review_token});
const code=(s:any,a:any=args,input:any=owner,r=receipt)=>(plan(s,a,input,r) as {code?:string}).code;

test("strict live, fully captured Stripe charge and provider payer email; refund, partial, wrong balance, canonical checkout held",()=>{
  assert.ok(receipt);assert.deepEqual(receipt.payerEmails,["test-customer@example.test"]);
  for(const p of [{...provider,amount_captured:99999},{...provider,livemode:false},{...provider,disputed:true},{...provider,amount_refunded:1},{...provider,refunded:true},{...provider,captured:false},{...provider,billing_details:{},receipt_email:null},{...provider,metadata:{proposal_id:"internal-draft"}},{...provider,balance_transaction:{...provider.balance_transaction,net:1}}]) assert.equal(verifyStripeDepositCharge(p),null);
  assert.deepEqual(verifyStripeDepositCharge({...provider,billing_details:{},receipt_email:"test-customer@example.test"})?.payerEmails,["test-customer@example.test"]);
});
test("owner and exact source verification: invoice is prohibited; only accepted partial source; gross and offset date; payer mismatch held",()=>{
  const s=state();
  assert.equal(code(s,args,{...owner,roles:["MANAGER"]}),"forbidden");
  assert.equal(code(s,args,{...owner,roles:["OWNER"]}),"forbidden");
  assert.equal(code(s,args,{...owner,scope:["manager"]}),"forbidden");
  assert.equal(code(s,args,{...owner,source:"other"}),"forbidden");
  for(const a of [{...args,tintwiz_invoice_id:"1111"},{...args,tintwiz_proposal_id:""},{...args,source_proposal_status:"sent"},{...args,source_payment_kind:"final"},{...args,source_approved_total:1000},{...args,expected_amount:1000.01},{...args,source_paid_at:"2027-01-02T17:10:00-08:00"},{...args,source_paid_at:"2026-12-31"},{...args,source_approved_total:2500.001}]) assert.equal(code(s,a),"source_mismatch");
  assert.equal(code(s,args,owner,{...receipt,payerEmails:["unrelated@example.test"]}),"payer_mismatch");
  assert.equal(code(s,args,owner,{...receipt,payerEmails:["test-customer@example.test","another@example.test"]}),"payer_mismatch");
  s.clients[0].email="";assert.equal(code(s),"missing_client");
});
test("preview is read only; matching owner apply preserves price and all lifecycle fields, records explicit source deposit with hold, exact replay no-op",()=>{
  const s=state(),before=structuredClone(s),p=preview(s);assert.deepEqual(s,before);
  assert.equal(p.changed,false);assert.equal(p.payment.date,"2026-12-31");
  assert.equal(p.external_evidence.approvedTotal,2500);assert.equal(p.external_evidence.remainingAfterDeposit,1500);
  assert.equal(p.external_evidence.canonicalEstimateTotal,2499.74);assert.equal(p.external_evidence.priceReviewRequired,true);assert.equal(p.external_evidence.operationalHold,true);
  for(const a of [{...args,mode:"apply",confirm:false,review_token:p.review_token},{...args,mode:"apply",confirm:true,review_token:"stale"}]) assert.equal(code(s,a),"review_required");
  assert.equal((planHistoricalStripeDeposit(s,13,{...args,mode:"apply",confirm:true,review_token:p.review_token},owner,receipt,now) as any).code,"review_required");
  const x=apply(s);assert.ok(x.ok&&x.changed&&x.payload);const next=x.payload as any,o=next.orders[0];
  assert.equal(o.paid,1000);assert.equal(o.payments.length,1);assert.equal(o.payments[0].kind,"deposit");assert.match(o.payments[0].note,/deposit/i);
  assert.equal(o.payments[0].providerChargeId,receipt.charge);assert.equal(o.payments[0].providerPaymentIntentId,receipt.intent);
  assert.equal(o.payments[0].providerBalanceId,receipt.balance);assert.equal(o.payments[0].providerFee,29.2);assert.equal(o.payments[0].providerNet,970.8);
  assert.equal(o.payments[0].tintwizProposalId,args.tintwiz_proposal_id);assert.equal(o.payments[0].tintwizInvoiceId,undefined);
  for(const key of ["status","depositReceived","depositReceivedAt","paidAt","proposalAcceptedAt","kpOnline","stripe","projectEstimateSnapshot","installationAt","installerIds","extraServices","extraExpenses"]) assert.deepEqual(o[key],before.orders[0][key],key);
  for(const key of ["finance","inventory","payrollPayments","proposalObjects"]) assert.deepEqual(next[key],before[key],key);
  const replay=planHistoricalStripeDeposit(next,13,{...args,mode:"apply",confirm:true,review_token:p.review_token},owner,receipt,now);assert.ok(replay.ok&&replay.duplicate&&!replay.changed);
  assert.equal(code(next,{...args,source_approved_total:2501}),"duplicate_receipt");
});
test("global provider, source identity, duplicate finance, existing canonical approval and other historical receipt held",()=>{
  const s=state();
  s.archivedOrders=[{id:"malformed",payments:["hidden"]}];assert.equal(code(s),"invalid_workspace");
  s.archivedOrders=[{id:"arch",payments:[{note:receipt.intent}]}];assert.equal(code(s),"duplicate_receipt");
  s.archivedOrders=[{id:"arch",_wizCode:args.tintwiz_share_id}];assert.equal(code(s),"source_project_collision");s.archivedOrders=[];
  s.orders.push({id:"malformed",payments:{note:receipt.charge}});assert.equal(code(s),"invalid_workspace");s.orders.pop();
  s.orders.push({id:"other",clientId:"c-other",payments:[{tintwizProposalId:args.tintwiz_proposal_id}]});assert.equal(code(s),"duplicate_receipt");s.orders.pop();
  s.orders[0]._tintWizHistory={internalCode:"wrong"};assert.equal(code(s),"source_mismatch");delete s.orders[0]._tintWizHistory;
  s.orders[0].paid=1000;assert.equal(code(s),"existing_payment");s.orders[0].paid=0;
  s.orders[0].proposalAcceptedAt="2026-12-01";assert.equal(code(s),"operational_review_required");delete s.orders[0].proposalAcceptedAt;
  s.orders[0].kpOnline.signedAt="2026-12-01";assert.equal(code(s),"operational_review_required");delete s.orders[0].kpOnline.signedAt;
  s.orders[0].paymentTerms="after_completion";assert.equal(code(s),"operational_review_required");s.orders[0].paymentTerms="deposit_before_work";
  s.finance.transactions=[{id:"ambiguous",type:"income",amount:1000,date:"2026-12-31"}];assert.equal(code(s),"possible_existing_operation");
  s.finance.transactions=[{id:"x",type:"income",note:receipt.charge},{id:"y",type:"income",note:receipt.intent}];assert.equal(code(s),"duplicate_operation");
});
function sourceFunction(src:string,name:string) {
  const start=src.indexOf("function "+name+"(");assert.ok(start>=0,name);let depth=0,end=0;
  for(let i=src.indexOf("{",start);i<src.length;i++){if(src[i]==="{")depth++;if(src[i]==="}"&&--depth===0){end=i+1;break;}}
  return src.slice(start,end);
}
function financeRows(next:any) {
  const src=readFileSync("private/legacy/rolanpro-crm-cloud.html","utf8");
  const manual=next.finance.transactions;
  return new Function("db","financeManualRows","financeLinkedAmount","ensureWarehouseReceipts","getUser",sourceFunction(src,"financeSystemRows")+"; return financeSystemRows();")(
    {...next,inventory:[],payrollPayments:[]},()=>manual,(r:any[],p:any)=>r.filter(p).reduce((sum:number,x:any)=>sum+x.amount,0),()=>[],()=>null
  ).filter((r:any)=>r.category==="client_payment");
}
test("real finance projection counts LA-dated deposit once; exact pre-existing finance row attached, not reissued",()=>{
  const s=state();
  const x=apply(s);assert.ok(x.ok&&x.payload);const one=financeRows(x.payload);assert.equal(one.length,1);assert.equal(one[0].amount,1000);assert.equal(one[0].date,"2026-12-31");
  s.finance.transactions=[{id:"existing-exact",type:"income",category:"client_payment",note:receipt.charge,amount:1000,date:"2026-12-31",accountId:"existing-clearing"}];
  const linked=apply(s);assert.ok(linked.ok&&linked.payload);const n=linked.payload as any;
  assert.equal(n.finance.transactions.length,1);assert.equal(n.finance.transactions[0].orderId,"o-test");assert.equal(n.orders[0].payments[0].existingFinanceOperationId,"existing-exact");assert.equal(financeRows(n).length,0);
});
test("actual owner cohort uses December receipt and warns about external contract without replacing canonical price or enabling production",()=>{
  const x=apply(state());assert.ok(x.ok&&x.payload);const o=(x.payload as any).orders[0];
  const html=readFileSync("private/legacy/rolanpro-crm-cloud.html","utf8");
  const model=readFileSync("private/legacy/crm-shell-models.js","utf8");
  const operational=new Function(sourceFunction(html,"orderPaymentReadyForProduction")+"; const PROJECT_PROPOSAL_ACCEPTED_STATUSES=['proposal_accepted','installation_scheduled']; "+sourceFunction(html,"projectProposalAccepted")+"; return [orderPaymentReadyForProduction(arguments[0]),projectProposalAccepted(arguments[0])];")(o);
  assert.deepEqual(operational,[false,false]);
  const projection=new Function("order","start","end",[
    sourceFunction(html,"financeDate"),sourceFunction(model,"crmShellDayKey"),sourceFunction(model,"crmShellCents"),sourceFunction(model,"crmShellEvidenceDate"),sourceFunction(model,"crmShellFirstDeposit"),
    sourceFunction(model,"crmShellExternalSaleEvidence"),sourceFunction(model,"crmShellSalesLifecycle"),
    "const orderPaidTotal=o=>(o.payments||[]).reduce((s,p)=>s+p.amount,0); const financialOrders=orders=>orders; const orderRevenue=o=>o.projectEstimateSnapshot.revenue; const orderDebt=o=>orderRevenue(o)-o.paid; const getClient=()=>({name:'Synthetic'});",
    "return crmShellSalesLifecycle({role:'owner'},[order],start,end);"
  ].join("\n"));
  const dec=projection(o,new Date(2026,11,1),new Date(2027,0,1)); assert.equal(dec.sold.count,1);assert.equal(dec.sold.deposits,1000);assert.equal(dec.sold.value,2499.74);
  assert.equal(dec.sold.remaining,1499.74);assert.equal(dec.sold.rows[0].depositDay,"2026-12-31");assert.equal(dec.notStarted.count,1);assert.equal(dec.review.count,1);assert.match(dec.review.rows[0].reason,/TintWiz \$2500\.00; остаток \$1500\.00/);assert.match(dec.review.rows[0].reason,/не сверены/);
  const jan=projection(o,new Date(2027,0,1),new Date(2027,1,1));assert.equal(jan.sold.count,0);assert.equal(jan.review.count,0);assert.equal(jan.carryoverNotStarted.count,1);assert.equal(jan.carryoverNotStarted.deposits,1000);assert.equal(jan.carryoverNotStarted.remaining,1499.74);assert.match(jan.carryoverNotStarted.rows[0].reason,/TintWiz \$2500\.00; остаток \$1500\.00/);
});

test("existing paid aggregate: exact two receipts, source identity with missing email, first deposit and unchanged total",()=>{
  const s=state();const o=s.orders[0];o._wizCode=args.tintwiz_project_id;s.clients[0].email="";
  o.status="completed";o.paid=2500;o.depositReceived=true;o.paidAt="2027-01-01T08:10:20Z";o.depositReceivedAt=o.paidAt;
  const second={...receipt,charge:"ch_syntheticFinal001",intent:"pi_syntheticFinal001",balance:"txn_syntheticFinal001",amount:150000,fee:4400,net:145600,capturedAt:o.paidAt};
  const spec={...args,reconcile_existing:true,expected_existing_paid:2500,source_payer_email:"test-customer@example.test",tintwiz_invoice_id:"123459",settlement_charge_id:second.charge,settlement_amount:1500,settlement_paid_at:o.paidAt};
  const run=(a:any,source:any=s,revision=12)=>planHistoricalStripeDeposit(source,revision,a,owner,receipt,now,second);
  const before=structuredClone(s),p=run(spec);assert.ok(p.ok,p.ok?"":p.message);assert.deepEqual(s,before);
  assert.equal(p.payments?.length,2);assert.equal(p.payment.date,"2026-12-31");assert.equal(p.payments?.[1].date,"2027-01-01");
  const r=run({...spec,mode:"apply",confirm:true,review_token:p.review_token});assert.ok(r.ok&&r.changed&&r.payload);const next=r.payload as any;
  assert.equal(next.orders[0].paid,2500);assert.equal(next.orders[0].depositReceivedAt,receipt.capturedAt);
  const cash=financeRows(next);assert.equal(cash.length,2);assert.equal(cash.reduce((sum:number,p:any)=>sum+p.amount,0),2500);assert.deepEqual(cash.map((p:any)=>p.date).sort(),["2026-12-31","2027-01-01"]);
  const prod=readFileSync("private/legacy/production-stages.js","utf8");
  const accrual=new Function("o","u",sourceFunction(prod,"managerOrderAccrual")+"; const managerRealDate=x=>x||''; const managerProfitTermsList=()=>[{since:'2027-01'}]; const managerMonthKey=x=>String(x).slice(0,7); const managerWeekPaidDate=()=>''; return managerOrderAccrual(o,u);");
  assert.deepEqual(accrual(next.orders[0],{id:"manager"}),{date:"2026-12-31",terms:null});
  next.orders[0].payouts=[{userId:"manager",paid:true,type:"commission",accruedAt:"2027-01-01"}];
  assert.deepEqual(accrual(next.orders[0],{id:"manager"}),{date:"2027-01-01",terms:null});
  delete next.orders[0].payouts;
  for(const k of ["status","paidAt","depositReceived","extraExpenses","installationAt","installerIds","projectEstimateSnapshot","kpOnline"])assert.deepEqual(next.orders[0][k],before.orders[0][k]);
  for(const k of ["finance","inventory","payrollPayments","clients"])assert.deepEqual(next[k],before[k]);
  const repeated=run({...spec,mode:"apply",confirm:true,review_token:p.review_token},next,13);assert.ok(repeated.ok&&repeated.duplicate&&!repeated.changed);
  for(const a of [{...spec,expected_existing_paid:2499},{...spec,source_payer_email:"other@example.test"},{...spec,settlement_amount:1499},{...spec,settlement_paid_at:"2027-01-02T08:10:20Z"},{...spec,mode:"apply",confirm:true,review_token:"bad"}])assert.equal(run(a).ok,false);
  const collision=structuredClone(s);collision.orders.push({id:"other",payments:[{providerChargeId:second.charge}]});assert.equal(run(spec,collision).ok,false);
  const linked=structuredClone(s);linked.finance.transactions=[{id:"income",type:"income",orderId:o.id,amount:1000}];assert.equal(run(spec,linked).ok,false);
});
test("already-paid partial with exact existing paid date is split into a verified deposit without adding income",()=>{
  const s=state();s.orders[0].paid=1000;s.orders[0].paidAt=receipt.capturedAt;
  const a={...args,reconcile_existing:true,expected_existing_paid:1000};
  const r=apply(s,a);assert.ok(r.ok&&r.changed&&r.payload);
  assert.equal((r.payload as any).orders[0].paid,1000);assert.equal((r.payload as any).orders[0].payments.length,1);
});


test("live paid Checkout identifies one exact source proposal and gross, not a guessed amount",()=>{
  const id="cs_live_synthetic123", intent={id:receipt.intent,livemode:true,status:"succeeded",currency:"usd",amount_received:receipt.amount,payment_details:{order_reference:id}};
  const session={id,livemode:true,mode:"payment",status:"complete",payment_status:"paid",payment_intent:receipt.intent,currency:"usd",amount_total:receipt.amount,
    line_items:{has_more:false,data:[{description:"Rolan PRO - Deposit for Proposal 123458",quantity:1,amount_total:receipt.amount,currency:"usd"}]}};
  assert.equal(verifyCheckoutDepositProposal(intent,session,receipt),"123458");
  for(const wrong of [{...session,id:"cs_live_wrong"},{...session,payment_intent:"pi_wrong"},{...session,payment_status:"unpaid"},{...session,livemode:false},{...session,amount_total:99999},
    {...session,line_items:{...session.line_items,has_more:true}},{...session,line_items:{...session.line_items,data:[{...session.line_items.data[0],description:"Deposit for another project"}]}},
    {...session,line_items:{...session.line_items,data:[{...session.line_items.data[0],amount_total:99999}]}}])assert.equal(verifyCheckoutDepositProposal(intent,wrong,receipt),null);
  assert.equal(verifyCheckoutDepositProposal({...intent,amount_received:1},session,receipt),null);
});

test("owner-reviewed source binding is isolated to already paid, exact archive phone and site, verified Checkout proposal; no contact overwrite or duplicate cash",()=>{
  const s=state(), o=s.orders[0];o.paid=1000;o.paidAt=receipt.capturedAt;o.address="100 Synthetic Avenue, Test City, CA 90000";s.clients[0].email="no@no.com";
  const spec={...args,reconcile_existing:true,expected_existing_paid:1000,review_archived_source:true,source_contact_code:"123459",source_archive_ref:"archive:synthetic-row-1",source_contact_phone:"+10005550100",source_site_address:o.address,source_contact_email_absent:true,source_payer_email:"test-customer@example.test"};
  const verified={...receipt,checkoutProposalId:args.tintwiz_proposal_id};const run=(a:any=spec,st:any=s,provider:typeof receipt=verified,rev=12)=>planHistoricalStripeDeposit(st,rev,a,owner,provider,now);
  const before=structuredClone(s),p=run();assert.ok(p.ok,p.ok?"":p.message);assert.deepEqual(s,before);
  assert.equal((p.external_evidence.reviewedArchivedSource as any).providerCheckoutProposalId,args.tintwiz_proposal_id);
  const a={...spec,mode:"apply",confirm:true,review_token:p.review_token};const x=run(a);assert.ok(x.ok&&x.changed&&x.payload);const next=x.payload as any;
  assert.deepEqual(next.clients,before.clients);assert.equal(next.orders[0].paid,1000);assert.equal(next.orders[0].payments.length,1);assert.equal(financeRows(next).reduce((acc:number,r:any)=>acc+r.amount,0),1000);
  for(const k of ["status","depositReceived","installationAt","kpOnline","extraExpenses","projectEstimateSnapshot"])assert.deepEqual(next.orders[0][k],before.orders[0][k]);
  for(const k of ["finance","inventory","payrollPayments"])assert.deepEqual(next[k],before[k]);
  const repeat=run(a,next,verified,13);assert.ok(repeat.ok&&repeat.duplicate&&!repeat.changed);
  for(const bad of [{...spec,source_contact_code:""},{...spec,source_contact_phone:"0005550102"},{...spec,source_site_address:"101 Synthetic Avenue"},{...spec,source_contact_email_absent:false},{...spec,source_payer_email:"different@example.test"},{...spec,source_archive_ref:""},{...spec,tintwiz_proposal_id:"999999"},{...a,review_token:"stale"}])assert.equal(run(bad).ok,false);
  assert.equal(run(spec,s,{...verified,checkoutProposalId:undefined}).ok,false);
  assert.equal(run(spec,s,{...verified,payerEmails:["test-customer@example.test","other@example.test"]}).ok,false);
  const conflicting=structuredClone(s);conflicting.clients[0].email="real-address@example.test";assert.equal(run(spec,conflicting).ok,false);
  conflicting.clients[0].email="";assert.equal(run(spec,conflicting).ok,true);
  conflicting.orders.push({id:"competing",clientId:o.clientId,address:o.address,paid:1000});assert.equal(run(spec,conflicting).ok,false);
  conflicting.orders.pop();conflicting.orders.push({id:"other",clientId:"c-other",_wizCode:args.tintwiz_share_id,paid:0});assert.equal(run(spec,conflicting).ok,false);
  assert.equal(run({...spec,review_archived_source:false}).ok,false);
  assert.equal(run({...spec,reconcile_existing:false}).ok,false);
  conflicting.orders.pop();conflicting.orders.push({id:"competing-proposal",clientId:"c-other",payments:[{tintwizProposalId:args.tintwiz_proposal_id}]});assert.equal(run(spec,conflicting).ok,false);
});
