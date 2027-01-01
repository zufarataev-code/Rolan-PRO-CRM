import assert from 'node:assert/strict';
import test from 'node:test';
import {planProjectActualCost} from './crm-project-actual-cost';

const owner={actorUserId:'agent',scope:null,source:'chatgpt'};
const t=new Date('2026-12-31T20:00:00Z');
const args={mode:'preview',project:'o1',category:'gas',label:'Road reimbursement',amount:113.57,evidence_ref:'owner-statement:123',incurred_on:'2026-12-11'};
const state=()=>({users:[{id:'owner',role:'owner'}],orders:[{id:'o1',number:'R-1',status:'completed',extraExpenses:[],extraServices:[{id:'power'}],paid:1000,payments:[{id:'old-payment',amount:1000,date:'2026-12-11'}],installerIds:['i1','i2'],projectEstimateSnapshot:{revenue:1000},projectEstimateApprovedAt:'2026-12-01',inventoryMovements:['existing'],timeline:[]},{id:'o2',number:'R-2',extraExpenses:[]}],archivedOrders:[],finance:{transactions:[]},payrollPayments:[{id:'old-payroll'}],inventory:[{id:'old-roll'}]});
const preview=(payload:any,a:any=args,revision=12)=>{const r=planProjectActualCost(payload,revision,a,owner,t); assert.ok(r.ok,r.ok?'':r.message); return r;};
const apply=(payload:any,a:any=args,revision=12,token?:string)=>planProjectActualCost(payload,revision,{...a,mode:'apply',confirm:true,review_token:token??preview(payload,a,revision).review_token},owner,t);

test('preview is read-only, apply stores the same direct actual row used in one project card and no other accounting record',()=>{
 const original=state(), before=structuredClone(original); const p=preview(original); assert.equal(p.changed,false);assert.deepEqual(original,before);
 const r=apply(original);assert.ok(r.ok&&r.changed&&r.payload);const next=r.payload as any;const expense=next.orders[0].extraExpenses[0];
 assert.equal(expense.amount,113.57);assert.equal(expense.actualAmount,113.57);assert.equal(expense.plannedAmount,0);assert.equal(expense.actual,true);assert.equal(expense.actualCostOnly,true);assert.equal(expense.projectDirect,true);assert.equal(expense.incurredOn,'2026-12-11');assert.equal(expense.paidAt,undefined);assert.equal(expense.accountId,undefined);
 assert.deepEqual(next.orders[0].payments,before.orders[0].payments);assert.equal(next.orders[0].paid,1000);assert.equal(next.orders[0].status,'completed');assert.deepEqual(next.orders[0].projectEstimateSnapshot,before.orders[0].projectEstimateSnapshot);assert.deepEqual(next.orders[0].inventoryMovements,before.orders[0].inventoryMovements);assert.deepEqual(next.orders[0].installerIds,before.orders[0].installerIds);assert.deepEqual(next.finance,before.finance);assert.deepEqual(next.payrollPayments,before.payrollPayments);assert.deepEqual(next.inventory,before.inventory);assert.deepEqual(next.orders[1],before.orders[1]);
 const repeat=planProjectActualCost(next,13,{...args,mode:'apply',confirm:true,review_token:p.review_token},owner,t);assert.ok(repeat.ok&&repeat.duplicate&&!repeat.changed);assert.equal(repeat.expense.id,expense.id);
 const collision=planProjectActualCost(next,13,{...args,project:'o2'},owner,t);assert.ok(!collision.ok&&collision.code==='duplicate_evidence');
 const conflict=planProjectActualCost(next,13,{...args,amount:110},owner,t);assert.ok(!conflict.ok&&conflict.code==='duplicate_evidence');
});
test('stale revision, missing confirmation and any changed reviewed fields are blocked',()=>{
 const s=state(), p=preview(s);for(const [revision,a] of [[13,{...args,mode:'apply',confirm:true,review_token:p.review_token}],[12,{...args,mode:'apply',confirm:false,review_token:p.review_token}],[12,{...args,amount:101,mode:'apply',confirm:true,review_token:p.review_token}]] as const){const v=planProjectActualCost(s,revision,a,owner,t);assert.ok(!v.ok&&v.code==='review_required');}
});
test('existing direct cost / operation and global archive reference stop duplicate or correction',()=>{
 const s=state() as any;s.orders[0].extraExpenses=[{id:'manual',type:'gas',label:'Travel',amount:113.57,actual:true}];let r=planProjectActualCost(s,12,args,owner,t);assert.ok(!r.ok&&r.code==='possible_existing_cost');s.orders[0].extraExpenses=[];s.finance.transactions=[{id:'manual-cash',type:'expense',orderId:'o1',amount:113.57}];r=planProjectActualCost(s,12,args,owner,t);assert.ok(!r.ok&&r.code==='possible_existing_operation');s.finance.transactions=[];s.archivedOrders=[{id:'archived',number:'R-3',extraExpenses:[{id:'arch-x',agentEvidenceRef:args.evidence_ref}]}];r=planProjectActualCost(s,12,args,owner,t);assert.ok(!r.ok&&r.code==='duplicate_evidence');
});
test('wrong role, historical draft, ambiguous number, invalid service and payroll/stock/cash args held',()=>{
 const s=state();assert.ok(!planProjectActualCost(s,12,args,{...owner,scope:['m']},t).ok);assert.ok(!planProjectActualCost(s,12,args,{...owner,source:'unknown'},t).ok);
 for(const a of [{...args,category:'labor'},{...args,category:'material'},{...args,employee_id:'i1'},{...args,paid_at:'2026-12-11'},{...args,account_id:'bank'},{...args,inventory_id:'old-roll'},{...args,service_id:'line:unknown'},{...args,amount:10.001},{...args,incurred_on:'2026-02-29'}])assert.ok(!planProjectActualCost(s,12,a,owner,t).ok);
 const s2=state() as any;s2.orders[0].quickEntryDraft=true;assert.ok(!planProjectActualCost(s2,12,args,owner,t).ok);s2.orders[0].quickEntryDraft=false;s2.orders[1].number='R-1';assert.ok(!planProjectActualCost(s2,12,{...args,project:'R-1'},owner,t).ok);
});
test('explicit own labor is internal actual cost linked to existing service, never a second payout',()=>{
 const s=state(), a={...args,category:'owner_work',service_id:'line:power',amount:412.34,label:'Owner wiring work',evidence_ref:'owner-statement:456'};const r=apply(s,a);assert.ok(r.ok&&r.changed&&r.payload);assert.equal(r.expense.type,'labor');assert.equal(r.expense.ownerWork,true);assert.equal(r.expense.serviceId,'line:power');assert.equal(r.expense.paidAt,undefined);assert.deepEqual((r.payload as any).payrollPayments,s.payrollPayments);
});

import {planExistingProjectActualCost} from './crm-project-actual-cost';
const correction={mode:'preview',project:'o1',expense_id:'rent1',expected_type:'rental',expected_amount:600,expected_actual_amount:350,expected_actual:true,amount:600,evidence_ref:'owner-statement:nathan-rent'};
const correctionState=()=>{const s=state() as any;s.orders[0].extraExpenses=[
 {id:'rent1',type:'rental',label:'Аренда тура',amount:600,actualAmount:350,plannedAmount:150,actual:true,projectDirect:true,createdAt:'2026-11-29'},
 {id:'other1',type:'other',label:'Обед бригады',amount:100,projectDirect:true},
 {id:'material1',type:'material_purchase',label:'Блок питания',amount:100,projectDirect:true}];return s;};
test('correcting exact historical existing row repairs Nathan stale actual amount, same ID, no new expense or accounting or signed scope write',()=>{
 const s=correctionState(),before=structuredClone(s);const p=planExistingProjectActualCost(s,12,correction,owner,t);assert.ok(p.ok&&!p.changed&&p.review_token);assert.deepEqual(s,before);
 const applyArgs={...correction,mode:'apply',confirm:true,review_token:p.review_token};const r=planExistingProjectActualCost(s,12,applyArgs,owner,t);assert.ok(r.ok&&r.changed&&r.payload);
 const next=r.payload as any, e=next.orders[0].extraExpenses[0];assert.equal(e.id,'rent1');assert.equal(e.amount,600);assert.equal(e.actualAmount,600);assert.equal(e.actual,true);assert.equal(e.plannedAmount,150);assert.equal(e.createdAt,'2026-11-29');assert.equal(next.orders[0].extraExpenses.length,3);assert.deepEqual(next.orders[0].extraExpenses.slice(1),before.orders[0].extraExpenses.slice(1));
 const {extraExpenses,timeline,updatedAt,projectEstimateUpdatedAt,...other}=next.orders[0];const {extraExpenses:_e,timeline:_t,...oldOther}=before.orders[0];assert.deepEqual(other,oldOther);assert.deepEqual(next.finance,before.finance);assert.deepEqual(next.payrollPayments,before.payrollPayments);assert.deepEqual(next.inventory,before.inventory);assert.deepEqual(next.orders[1],before.orders[1]);
 const retry=planExistingProjectActualCost(next,13,applyArgs,owner,t);assert.ok(retry.ok&&!retry.changed&&retry.duplicate);
 const reuse=planProjectActualCost(next,13,{...args,evidence_ref:correction.evidence_ref},owner,t);assert.ok(!reuse.ok&&reuse.code==='duplicate_evidence');
 const conflict=planExistingProjectActualCost(next,13,{...applyArgs,amount:650},owner,t);assert.ok(!conflict.ok&&conflict.code==='duplicate_evidence');
});
test('lunch and existing material facts promoted without creating a second expense or inventory movement',()=>{
 const s=correctionState();for(const [id,type] of [['other1','other'],['material1','material_purchase']]){
 const a={...correction,expense_id:id,expected_type:type,expected_amount:100,expected_actual_amount:null,expected_actual:null,amount:100,evidence_ref:'owner-evidence:'+id};const p=planExistingProjectActualCost(s,12,a,owner,t);assert.ok(p.ok&&p.review_token);const applied=planExistingProjectActualCost(s,12,{...a,mode:'apply',confirm:true,review_token:p.review_token},owner,t);assert.ok(applied.ok&&applied.changed&&applied.payload);assert.equal(applied.expense.id,id);assert.equal(applied.expense.actualAmount,100);assert.equal(applied.expense.actualCostOnly,true);assert.equal((applied.payload as any).orders[0].extraExpenses.length,3);assert.deepEqual((applied.payload as any).inventory,s.inventory);}
});
test('stale actual amount, revision, wrong role, missing confirmation, links and wages are refused',()=>{
 const s=correctionState(),p=planExistingProjectActualCost(s,12,correction,owner,t);assert.ok(p.ok&&p.review_token);
 for(const [a,revision,actor] of [[{...correction,expected_actual_amount:300},12,owner],[{...correction,mode:'apply',confirm:true,review_token:p.review_token},13,owner],[{...correction,mode:'apply',confirm:false,review_token:p.review_token},12,owner],[correction,12,{...owner,scope:['manager'] as string[]}],[{...correction,payment_id:'p'},12,owner],[{...correction,expected_actual_amount:undefined},12,owner],[{...correction,expense_id:'missing'},12,owner]] as const){assert.ok(!planExistingProjectActualCost(s,revision,a,actor,t).ok);}
 s.orders[0].extraExpenses[0].paidAt='2026-11-29';assert.ok(!planExistingProjectActualCost(s,12,correction,owner,t).ok);delete s.orders[0].extraExpenses[0].paidAt;
 s.finance.transactions=[{id:'cash',orderId:'o1',expenseId:'rent1',amount:600,type:'expense'}];assert.ok(!planExistingProjectActualCost(s,12,correction,owner,t).ok);s.finance.transactions=[];
 s.orders[0].extraExpenses[0].type='labor';assert.ok(!planExistingProjectActualCost(s,12,{...correction,expected_type:'labor'},owner,t).ok);
});

test('legacy unallocated cash projection does not change when repairing actual amounts or promoting cost-only rows',()=>{
 const s=correctionState();const p=planExistingProjectActualCost(s,12,correction,owner,t);assert.ok(p.ok&&p.review_token);
 const r=planExistingProjectActualCost(s,12,{...correction,mode:'apply',confirm:true,review_token:p.review_token},owner,t);assert.ok(r.ok&&r.changed&&r.payload);assert.equal(r.expense.actualCostOnly,undefined);
 assert.ok(!planExistingProjectActualCost(s,12,{...correction,amount:601},owner,t).ok);
 const a={...correction,expense_id:'other1',expected_type:'other',expected_amount:100,expected_actual_amount:null,expected_actual:null,amount:100,evidence_ref:'owner-evidence:lunch'};
 const p2=planExistingProjectActualCost(s,12,a,owner,t);assert.ok(p2.ok&&p2.review_token);const r2=planExistingProjectActualCost(s,12,{...a,mode:'apply',confirm:true,review_token:p2.review_token},owner,t);assert.ok(r2.ok&&r2.changed&&r2.payload);
 const cash=(state:any)=>state.orders[0].extraExpenses.filter((e:any)=>(e.actual===true&&e.actualCostOnly!==true)||e.paid===true||e.paidAt).reduce((sum:number,e:any)=>sum+e.amount,0);
 assert.equal(cash(r.payload),cash(s));assert.equal(cash(r2.payload),cash(s));
});

test('new actual cost is P&L fact only and leaves existing cash projection unchanged',()=>{
 const s=correctionState(),r=apply(s,{...args,amount:113.57});assert.ok(r.ok&&r.changed&&r.payload);assert.equal(r.expense.actualCostOnly,true);
 const cash=(state:any)=>state.orders[0].extraExpenses.filter((e:any)=>(e.actual===true&&e.actualCostOnly!==true)||e.paid===true||e.paidAt).reduce((sum:number,e:any)=>sum+e.amount,0);
 const costs=(state:any)=>state.orders[0].extraExpenses.reduce((sum:number,e:any)=>sum+e.amount,0);
 assert.equal(cash(r.payload),cash(s));assert.equal(Math.round((costs(r.payload)-costs(s))*100),11357);
});
