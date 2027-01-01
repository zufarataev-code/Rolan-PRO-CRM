import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { validateProjectDirectExpenses } from '@/features/legacy-crm/project-direct-expenses';
import { legacyProjectsIncludingArchive } from '@/features/legacy-crm/project-archive';
import { buildOperationsRequestFingerprint as fingerprint } from './idempotency';
import { readWorkspace } from './legacy-workspace';
import { teamOf, plainText } from './crm-tasks';

type Row = Record<string, unknown>;
type Input = { actorUserId: string; scope: string[] | null; source: string };
const rows = (x: unknown): Row[] => Array.isArray(x) ? x.filter((v): v is Row => !!v && typeof v === 'object' && !Array.isArray(v)) : [];
const obj = (x: unknown): Row => x && typeof x === 'object' && !Array.isArray(x) ? x as Row : {};
const str = (x: unknown) => typeof x === 'string' ? x.trim() : '';
const cents = (x: unknown) => typeof x === 'number' && Number.isFinite(x) ? Math.round(x * 100) : null;
const categories: Record<string, string> = { equipment: 'equipment', rent: 'rent', delivery: 'delivery', consumables: 'consumables', gas: 'gas', customs: 'customs', other: 'other', owner_work: 'labor', subcontractor: 'subcontractor' };
const fail = (code: string, message: string) => ({ ok: false as const, code, message });
type Failure = ReturnType<typeof fail>;
type Preview = { ok: true; changed: boolean; project_id: string; expense: Row; review_token?: string; duplicate?: boolean; payload?: Row };

/** The same direct plan/fact expense record as the project card. No accounts, paidAt,
 * payroll, inventory or acceptance are written. The evidence reference has global
 * identity beyond the daily MCP receipt, and a changed workspace invalidates review. */
export function planProjectActualCost(payload: Row, revision: number, args: Row, input: Input, now = new Date()): Failure | Preview {
  if (input.scope !== null || !['chatgpt','claude'].includes(input.source)) return fail('forbidden','Only an owner-issued CRM connector can record internal actual costs.');
  const mode = str(args.mode), wanted = str(args.project), ref = str(args.evidence_ref), category = str(args.category), label = plainText(str(args.label));
  const amount = cents(args.amount), serviceId = str(args.service_id), incurredOn = str(args.incurred_on);
  if (!['preview','apply'].includes(mode) || !wanted || wanted.length > 80 || !/^[A-Za-z0-9][A-Za-z0-9:_.\/-]{7,159}$/.test(ref)
      || !Object.hasOwn(categories,category) || !label || label.length > 160 || amount === null || amount <= 0 || amount > 100000000
      || Math.abs(Number(args.amount)*100 - amount) > 1e-6) return fail('invalid_payload','Exact project, positive amount (cents), internal expense category, label and stable evidence_ref are required.');
  if (incurredOn && (!/^\d{4}-\d{2}-\d{2}$/.test(incurredOn) || !Number.isFinite(Date.parse(incurredOn+'T00:00:00Z')) || new Date(incurredOn+'T00:00:00Z').toISOString().slice(0,10) !== incurredOn || incurredOn > new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(now))) return fail('invalid_payload','incurred_on must be a real calendar date.');
  if (args.paid_at !== undefined || args.account_id !== undefined || args.employee_id !== undefined || args.payment_id !== undefined || args.inventory_id !== undefined) return fail('invalid_payload','This records project cost only; use the reviewed payroll, receipt or warehouse workflow for money or inventory.');
  const orders = rows(payload.orders), archive = rows(payload.archivedOrders);
  const matches = orders.filter(o=>str(o.id)===wanted || str(o.number).toLowerCase()===wanted.toLowerCase());
  if (matches.length !== 1 || archive.some(o=>str(o.id)===str(matches[0]?.id) || str(o.number).toLowerCase()===wanted.toLowerCase())) return fail('ambiguous_project','Choose the unique existing, non-archived project id.');
  const found=matches[0], id=str(found.id);
  if (found.quickEntryDraft === true && found.quickProjectImportedCompleted !== true) return fail('historical_draft','First reconcile this historical draft in its reviewed import workflow.');
  const normalized={project_id:id,evidence_ref:ref,type:categories[category],label,amount:amount/100,service_id:serviceId,incurred_on:incurredOn};
  const stableId='agent_cost_'+fingerprint('project_actual_cost',{ref}).slice(0,32);
  const existing=legacyProjectsIncludingArchive(payload).flatMap(o=>rows(o.extraExpenses).filter(e=>str(e.agentEvidenceRef)===ref || str(e.id)===stableId || rows(e.agentActualCostCorrections).some(c=>str(c.evidenceRef)===ref)).map(e=>({o,e})));
  if(existing.length) {
    if(existing.length===1 && str(existing[0].o.id)===id && existing[0].e.agentFingerprint===fingerprint('cost_fields',normalized)) return {ok:true,changed:false,project_id:id,expense:existing[0].e,duplicate:true};
    return fail('duplicate_evidence','This evidence already belongs to another or conflicting expense; withdraw or reconcile manually.');
  }
  const prior=rows(found.extraExpenses);
  const suspicious=prior.find(e=>str(e.type)===normalized.type && (str(e.label).toLowerCase()===label.toLowerCase() || [e.amount,e.actualAmount,e.plannedAmount].some(v=>cents(v)===amount)));
  if(suspicious) return fail('possible_existing_cost',`An existing project expense (${str(suspicious.id)}) may already cover this cost. Reconcile it; no second row created.`);
  const manual=rows(obj(payload.finance).transactions).find(t=>str(t.orderId)===id && str(t.type)==='expense' && (cents(Math.abs(Number(t.amount)))===amount || str(t.note).includes(ref)));
  if(manual) return fail('possible_existing_operation','A linked finance operation may already represent this cost; reconcile it first.');
  const owner=teamOf(payload).find(p=>p.role==='owner');
  if(!owner) return fail('owner_not_found','No active owner in this CRM workspace.');
  const review_token=fingerprint('project_actual_cost_review',{revision,fields:normalized,actor:input.actorUserId,source:input.source});
  const expense: Row = {id:stableId,type:normalized.type,label,plannedAmount:0,actualAmount:amount/100,amount:amount/100,actual:true,actualCostOnly:true,projectDirect:true,createdAt:now.toISOString(),agentEvidenceRef:ref,agentFingerprint:fingerprint('cost_fields',normalized),...(serviceId?{serviceId}:{}),...(incurredOn?{incurredOn}:{}),...(category==='owner_work'?{ownerWork:true}:{})};
  const order: Row={...found,extraExpenses:[...prior,expense],updatedAt:now.toISOString(),projectEstimateUpdatedAt:now.toISOString(),timeline:[...rows(found.timeline),{at:now.toISOString(),by:owner.id,key:'ai_gateway_actual_cost',note:`Фактический расход ${label}: $${(amount/100).toFixed(2)} — подтверждён владельцем через CRM; без выплаты.`}]};
  const next={...payload,orders:orders.map(o=>o===found?order:o)};
  const error=validateProjectDirectExpenses(payload,next,true,[]);
  if(error) return fail('invalid_expense',error);
  if(mode==='preview') return {ok:true,changed:false,project_id:id,expense,review_token};
  if(args.confirm!==true || str(args.review_token)!==review_token) return fail('review_required','A fresh exact preview and explicit owner confirmation are required.');
  return {ok:true,changed:true,project_id:id,expense,review_token,payload:next};
}

export async function recordCrmProjectActualCost(args: Row, input: Input): Promise<Failure | Preview> {
  const workspace=await readWorkspace();
  if(!workspace) return fail('workspace_not_initialized','CRM workspace is not initialized.');
  const plan=planProjectActualCost(workspace.payload,workspace.revision,args,input);
  if(!plan.ok || !plan.changed) return plan;
  const write=await prisma.legacyWorkspace.updateMany({where:{workspace_id:'primary',revision:workspace.revision},data:{payload:plan.payload as Prisma.InputJsonValue,revision:{increment:1},updated_by:input.actorUserId}});
  if(write.count!==1) return fail('revision_conflict','The CRM changed after preview; review again.');
  return {ok:true,changed:true,project_id:plan.project_id,expense:plan.expense};
}

/** Correct one exact existing canonical direct cost; never create a second cost.
 * Expected values protect against owner edits before preview, revision protects apply.
 * Existing evidence, cash/stock/payroll, contract snapshot and service linkage remain immutable. */
export function planExistingProjectActualCost(payload: Row, revision: number, args: Row, input: Input, now = new Date()): Failure | Preview {
  if (input.scope !== null || !['chatgpt','claude'].includes(input.source)) return fail('forbidden','Only an owner-issued CRM connector can correct internal actual costs.');
  const mode=str(args.mode), project=str(args.project), expenseId=str(args.expense_id), expectedType=str(args.expected_type), ref=str(args.evidence_ref);
  const amount=cents(args.amount), expectedAmount=cents(args.expected_amount);
  const expectedActualAmount=args.expected_actual_amount===null?null:cents(args.expected_actual_amount);
  const expectedActual=args.expected_actual===null?null:args.expected_actual;
  const validMoney=(v:unknown,c:number|null)=>typeof v==='number'&&c!==null&&c>=0&&c<=100000000&&Math.abs(v*100-c)<=1e-6;
  if(!['preview','apply'].includes(mode)||!project||project.length>80||!expenseId||expenseId.length>160||!expectedType||
     !/^[A-Za-z0-9][A-Za-z0-9:_.\/-]{7,159}$/.test(ref)||!validMoney(args.amount,amount)||amount===null||amount<=0||
     !validMoney(args.expected_amount,expectedAmount)||!(args.expected_actual_amount===null||validMoney(args.expected_actual_amount,expectedActualAmount))||
     !(expectedActual===null||typeof expectedActual==='boolean')) return fail('invalid_payload','Exact project and expense ID, existing type/amount/actual amount/actual flag, positive actual cost and stable evidence are required (null for absent fields).');
  if(Object.keys(args).some(k=>!['mode','project','expense_id','expected_type','expected_amount','expected_actual_amount','expected_actual','amount','evidence_ref','review_token','confirm','idempotency_key'].includes(k))) return fail('invalid_payload','Only actual cost fields may be corrected; use separate accounting workflows for cash, wages and inventory.');
  const orders=rows(payload.orders), archive=rows(payload.archivedOrders);
  const matches=orders.filter(o=>str(o.id)===project);
  if(matches.length!==1||archive.some(o=>str(o.id)===project))return fail('ambiguous_project','Use the exact existing non-archived project ID.');
  const found=matches[0], prior=rows(found.extraExpenses), target=prior.filter(e=>str(e.id)===expenseId);
  if(found.quickEntryDraft===true&&found.quickProjectImportedCompleted!==true)return fail('historical_draft','Reconcile historical draft first.');
  if(target.length!==1)return fail('expense_not_found','Use the exact existing expense ID; no cost will be created.');
  const old=target[0];
  if(old.projectDirect!==true||old.stageDerived===true||str(old.type)!==expectedType||!['equipment','tools','rent','rental','delivery','consumables','gas','customs','other','material_purchase'].includes(expectedType)||old.ownerWork===true||
     /(?:монтаж|зарплат|выплат|демонтаж|бригада|installer|payroll|wages)/i.test(str(old.label))&&expectedType==='other'&& !/(?:обед|кофе|lunch|coffee)/i.test(str(old.label)))
    return fail('unsupported_cost','Only an existing direct non-payroll expense may be corrected. No crew compensation or derived cost changes.');
  const normalized={project_id:project,expense_id:expenseId,expected_type:expectedType,expected_amount:expectedAmount!/100,expected_actual_amount:expectedActualAmount===null?null:expectedActualAmount/100,expected_actual:expectedActual,amount:amount!/100,evidence_ref:ref};
  const corrections=rows(old.agentActualCostCorrections);
  const global=legacyProjectsIncludingArchive(payload).flatMap(o=>rows(o.extraExpenses).flatMap(e=>[
    ...(str(e.agentEvidenceRef)===ref?[{o,e,c:null as Row|null}]:[]),
    ...rows(e.agentActualCostCorrections).filter(c=>str(c.evidenceRef)===ref).map(c=>({o,e,c}))
  ]));
  if(global.length){
    if(global.length===1&&str(global[0].o.id)===project&&str(global[0].e.id)===expenseId&&global[0].c?.fingerprint===fingerprint('existing_cost_fields',normalized)&&cents(old.amount)===amount&&cents(old.actualAmount)===amount&&old.actual===true)
      return {ok:true,changed:false,project_id:project,expense:old,duplicate:true};
    return fail('duplicate_evidence','Evidence already belongs to another or superseded cost correction.');
  }
  if(cents(old.amount)!==expectedAmount||(old.actualAmount==null?null:cents(old.actualAmount))!==expectedActualAmount||(old.actual??null)!==expectedActual)
    return fail('stale_expense','Existing expense changed; read it again and review the exact values.');
  if(old.paid===true||old.paidAt||old.paymentId||old.accountId||old.bankTransactionId||old.financeTransactionId||old.inventoryId||old.inventoryMovementId||old.payrollPaymentId||
     rows(obj(payload.finance).transactions).some(t=>str(t.orderId)===project&&(str(t.expenseId)===expenseId||str(t.extraExpenseId)===expenseId||str(t.projectExpenseId)===expenseId||
       (str(t.type)==='expense'&&[amount,expectedAmount,expectedActualAmount].includes(cents(Math.abs(Number(t.amount))))))))
    return fail('linked_accounting','A payment, finance or inventory link may exist. Reconcile that link first; no financial record is changed.');
  if(old.actual===true&&old.actualCostOnly!==true&&amount!==expectedAmount)return fail('legacy_cash_projection','Changing an existing actual amount would also change legacy unallocated cash; reconcile cash separately first.');
  if(prior.some(e=>e!==old&&str(e.type)===expectedType&&str(e.label).toLowerCase()===str(old.label).toLowerCase()&&[e.amount,e.actualAmount].some(v=>cents(v)===amount))) return fail('possible_existing_cost','Another existing expense may already cover the same cost; review before correcting.');
  const owner=teamOf(payload).find(p=>p.role==='owner');if(!owner)return fail('owner_not_found','No active owner in this CRM workspace.');
  const review_token=fingerprint('existing_project_cost_review',{revision,fields:normalized,old,actor:input.actorUserId,source:input.source});
  const expense:Row={...old,amount:amount!/100,actualAmount:amount!/100,actual:true,...(old.actual!==true||old.actualCostOnly===true?{actualCostOnly:true}:{}),agentActualCostCorrections:[...corrections,{evidenceRef:ref,fingerprint:fingerprint('existing_cost_fields',normalized),before:{amount:old.amount,actualAmount:old.actualAmount??null,actual:old.actual??null},after:{amount:amount!/100,actualAmount:amount!/100,actual:true},at:now.toISOString(),by:owner.id}]};
  const order:Row={...found,extraExpenses:prior.map(e=>e===old?expense:e),updatedAt:now.toISOString(),projectEstimateUpdatedAt:now.toISOString(),timeline:[...rows(found.timeline),{at:now.toISOString(),by:owner.id,key:'ai_gateway_actual_cost_corrected',note:'Фактический расход '+str(old.label)+': $'+(amount!/100).toFixed(2)+' — подтверждён владельцем, строка сохранена без выплаты.'}]};
  const next={...payload,orders:orders.map(o=>o===found?order:o)};
  const error=validateProjectDirectExpenses(payload,next,true,[]);if(error)return fail('invalid_expense',error);
  if(mode==='preview')return {ok:true,changed:false,project_id:project,expense,review_token};
  if(args.confirm!==true||str(args.review_token)!==review_token)return fail('review_required','A fresh exact preview and explicit owner confirmation are required.');
  return {ok:true,changed:true,project_id:project,expense,review_token,payload:next};
}
export async function correctCrmProjectActualCost(args: Row,input: Input): Promise<Failure|Preview>{
  const workspace=await readWorkspace();if(!workspace)return fail('workspace_not_initialized','CRM workspace is not initialized.');
  const plan=planExistingProjectActualCost(workspace.payload,workspace.revision,args,input);
  if(!plan.ok||!plan.changed)return plan;
  const write=await prisma.legacyWorkspace.updateMany({where:{workspace_id:'primary',revision:workspace.revision},data:{payload:plan.payload as Prisma.InputJsonValue,revision:{increment:1},updated_by:input.actorUserId}});
  if(write.count!==1)return fail('revision_conflict','The CRM changed after preview; review again.');
  return {ok:true,changed:true,project_id:plan.project_id,expense:plan.expense};
}
