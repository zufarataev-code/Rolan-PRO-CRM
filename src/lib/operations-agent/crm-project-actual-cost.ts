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
  const existing=legacyProjectsIncludingArchive(payload).flatMap(o=>rows(o.extraExpenses).filter(e=>str(e.agentEvidenceRef)===ref || str(e.id)===stableId).map(e=>({o,e})));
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
  const expense: Row = {id:stableId,type:normalized.type,label,plannedAmount:0,actualAmount:amount/100,amount:amount/100,actual:true,projectDirect:true,createdAt:now.toISOString(),agentEvidenceRef:ref,agentFingerprint:fingerprint('cost_fields',normalized),...(serviceId?{serviceId}:{}),...(incurredOn?{incurredOn}:{}),...(category==='owner_work'?{ownerWork:true}:{})};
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
