import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { historicalCompletionPlan, historicalCompletionToken, applyHistoricalCompletion } from "./historical-completion";
const fixture=()=>({
 orders:[{id:"imported",number:"old",_imported:true,_importSource:"wiz",status:"measurement_done",paid:2217.28,paidAt:"2026-11-16T20:00:00Z",payments:[],
   installationAt:null,installationDoneAt:null,actSignedAt:"2026-11-09T15:41:34Z",extraExpenses:[{id:"expense",amount:100,actual:false}],payouts:[{id:"prior",amount:100,paid:true}],
   timeline:[{key:"earlier",at:"2026-11-09T15:00:00Z"}],measurements:{rooms:[]},travelCompensation:{a:19,b:19}}],
 archivedOrders:[],finance:{transactions:[{id:"existing"}]},payrollPayments:[{id:"batch"}],stock:[{id:"roll",qty:33}],purchaseRequests:[{id:"purchase"}],notifications:[{id:"note"}],
});
const input={projectId:"imported",mainDay:"2026-11-13",finalDay:"",note:"Owner confirmed primary install; later complimentary pane date not known"};
const money={revenue:2217.28,paid:2217.28}, today="2026-12-31";
test("unknown later complimentary pane date is HOLD; cannot set status, dates or invent timestamp",()=>{
 const data=fixture(), original=JSON.stringify(data);
 const plan=historicalCompletionPlan(data,input,money,today);
 assert.equal(plan.mode,"hold"); assert.equal(plan.receiptDay,"2026-11-16");
 assert.throws(()=>applyHistoricalCompletion(data,plan,"owner","2027-01-01T00:00:00Z"),/не подтверждено/);
 assert.equal(JSON.stringify(data),original);
});
test("confirmed final day closes existing import only; no new receipt, actual expense, stock, payout, appointment, or client message",()=>{
 const data=fixture(), original=JSON.stringify(data);
 // Synthetic final date for testing only, not an assertion of actual work.
 const plan=historicalCompletionPlan(data,{...input,finalDay:"2026-11-14"},money,today);
 assert.equal(plan.mode,"ready");
 const next=applyHistoricalCompletion(data,plan,"owner","2027-01-01T00:00:00Z");
 const after=next.orders[0], before=data.orders[0];
 assert.equal(after.status,"completed");assert.equal(after.installationDoneAt,"2026-11-14T20:00:00.000Z");
 assert.equal(after.historicalCompletionEvidence.precision,"civil_day");assert.equal(after.historicalCompletionEvidence.mainDay,"2026-11-13");
 assert.equal(after.installationAt,null,"no appointment or fabricated arrival time");
 for(const key of ["paid","paidAt","payments","actSignedAt","extraExpenses","payouts","measurements","travelCompensation"] as const) assert.deepEqual(after[key],before[key],key);
 for(const key of ["finance","stock","payrollPayments","purchaseRequests","notifications","archivedOrders"] as const) assert.deepEqual(next[key],data[key],key);
 assert.equal(after.timeline.length,2);assert.equal(after.timeline[1].key,"historical_completion_recorded");
 assert.equal(JSON.stringify(data),original);
 assert.throws(()=>historicalCompletionPlan(next,{...input,finalDay:"2026-11-14"},money,today),/уже закрыт/);
});
test("only fully reconciled imported existing projects with real receipt date may enter preview",()=>{
 const data=fixture(), request={...input,finalDay:"2026-11-14"};
 assert.throws(()=>historicalCompletionPlan({...data,orders:[{...data.orders[0],_importSource:"other"}]},request,money,today),/TintWiz/);
 assert.throws(()=>historicalCompletionPlan({...data,orders:[{...data.orders[0],quickEntryDraft:true}]},request,money,today),/TintWiz/);
 assert.throws(()=>historicalCompletionPlan({...data,orders:[{...data.orders[0],paidAt:null}]},request,money,today),/дня оплаты/);
 assert.throws(()=>historicalCompletionPlan(data,request,{revenue:2220,paid:2217.28},today),/Сумма/);
 assert.throws(()=>historicalCompletionPlan(data,{...request,finalDay:"2026-11-12"},money,today),/окончания/);
 const p=historicalCompletionPlan(data,request,money,today);
 assert.notEqual(historicalCompletionToken(1,p),historicalCompletionToken(2,p));
 assert.notEqual(historicalCompletionToken(1,p),historicalCompletionToken(1,historicalCompletionPlan(data,{...request,finalDay:"2026-11-15"},money,today)));
});
test("owner-only controlled CAS path, not entry point that posts old warehouse or payment operations",()=>{
 const stages=readFileSync("private/legacy/production-stages.js","utf8");
 const html=readFileSync("private/legacy/rolanpro-crm-cloud.html","utf8");
 const route=readFileSync("app/api/v1/legacy-crm/historical-completion/route.ts","utf8");
 assert.match(route,/requireRequestSession\(request,\[ROLE_CODES.OWNER\]\)/);
 assert.match(route,/historySameOrigin\(request\)/);
 assert.match(route,/workspace_id:"primary",revision:workspace.revision/);
 assert.match(route,/body.confirmation!=="CONFIRM_PAST_COMPLETION_NO_NEW_POSTINGS"/);
 assert.doesNotMatch(route,/historyIssueFilm|closeQuickProjectAsCompletedWith|sendMessage|finance.*\.create/);
 assert.match(stages,/if \(historyExistingImportedWiz\(o\)\) return historyOpenImportedCloseReview\(oid\)/);
 assert.match(stages,/data-hist-imported-close/);
 assert.match(stages,/if \(typeof historyExistingImportedWiz === 'function' && historyExistingImportedWiz\(o\)\) return null/);
 assert.match(html,/if \(typeof historyExistingImportedWiz === 'function' && historyExistingImportedWiz\(o\)\) return alert/);
});
