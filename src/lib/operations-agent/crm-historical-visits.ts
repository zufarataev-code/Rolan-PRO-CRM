import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ROLE_CODES } from "@/lib/auth/constants";
import { buildOperationsRequestFingerprint as fingerprint } from "./idempotency";
import { validateProjectDirectExpenses } from "@/features/legacy-crm/project-direct-expenses";
import { readWorkspace } from "./legacy-workspace";
import { teamOf, findPerson } from "./crm-tasks";
import { planTintWizAppointmentHistory, applyTintWizAppointmentHistory, tintWizAppointmentPreviewToken } from "@/features/legacy-crm/tintwiz-appointment-history";
type Row=Record<string,unknown>;
type Input={actorUserId:string;scope:string[]|null;source:string;roles:readonly string[]};
const str=(x:unknown)=>typeof x==="string"?x.trim():"";
const rows=(x:unknown):Row[]=>Array.isArray(x)?x.filter((v):v is Row=>!!v&&typeof v==="object"&&!Array.isArray(v)):[];
const fail=(code:string,message:string)=>({ok:false as const,code,message});
type Result=ReturnType<typeof fail>|{ok:true;changed:boolean;project_id:string;visits:Row[];review_token?:string;duplicate?:boolean;payload?:Row};
const date=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const laDay=(d:Date)=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).format(d);

/** Owner confirms factual past visits, including already-paid crew costs. This is a
 * historical project record, not an appointment, payroll accrual, expense or notification. */
export function planHistoricalVisits(payload:Row,revision:number,args:Row,input:Input,now=new Date()):Result{
  if(input.scope!==null||!input.roles.includes(ROLE_CODES.AI_SERVICE)||!["chatgpt","claude"].includes(input.source))return fail("forbidden","Owner-issued write connector required.");
  const project=str(args.project),mode=str(args.mode),provided=rows(args.visits);
  if(!["preview","apply"].includes(mode)||!project||!Array.isArray(args.visits)||!provided.length||provided.length>50||provided.length!==args.visits.length)return fail("invalid_payload","Exact existing project and up to 50 dated historical visits required.");
  const active=rows(payload.orders),archived=rows(payload.archivedOrders);const matches=active.filter(o=>str(o.id)===project);
  if(matches.length!==1||archived.some(o=>str(o.id)===project))return fail("ambiguous_project","Choose unique existing non-archived project.");
  const order=matches[0],team=teamOf(payload),owner=team.find(p=>p.role==="owner");
  if(!owner||order.quickEntryDraft===true)return fail("invalid_project","Owner and existing posted project required.");
  const old=rows(order.historicalWorkVisits),known=active.concat(archived).flatMap(o=>rows(o.historicalWorkVisits).map(v=>({o,v})));
  const expenses=rows(order.extraExpenses);
  const normalized:Row[]=[];
  const changes=new Map<string,Row>();
  for(const v of provided){
    const day=str(v.date),kind=str(v.kind),reference=str(v.evidence_ref);
    const crew=Array.isArray(v.people)?v.people.map(x=>findPerson(team,str(x)).person):[];
    const expenseIds=Array.isArray(v.expense_ids)?v.expense_ids.map(str):[];
    if(!date(day)||day>laDay(now)||!["consultation","measure","electric","film","install","complaint"].includes(kind)||!/^[A-Za-z0-9][A-Za-z0-9:_.\/-]{7,159}$/.test(reference)||crew.some(p=>!p)||new Set(crew.map(p=>p?.id)).size!==crew.length||new Set(expenseIds).size!==expenseIds.length||expenseIds.some(id=>expenses.filter(e=>str(e.id)===id&&e.projectDirect===true).length!==1))return fail("invalid_visit","Use real past date, supported work type, exact people/expense IDs and stable source evidence.");
    // No costs or payroll lines are created; existing expense references only.
    const selected=expenses.filter(e=>expenseIds.includes(str(e.id)));
    if(selected.length&&(v.confirm_existing_costs_paid_outside_crm!==true||!["electric","film","install","complaint"].includes(kind)))return fail("cost_review_required","Explicitly confirm existing work costs were paid outside CRM; no salary is generated.");
    for(const e of selected){
      const id=str(e.id);
      if(changes.has(id)||e.stageDerived===true||e.ownerWork===true||!["electric","other","labor","subcontractor"].includes(str(e.type))||typeof e.amount!=="number"||e.amount<=0||e.paid===true||e.paymentId||e.accountId||e.financeTransactionId||e.bankTransactionId||e.inventoryMovementId||e.payrollPaymentId||e.actual===true&&e.actualCostOnly!==true||e.incurredOn&&e.incurredOn!==day||rows((payload.finance as Row)?.transactions).some(t=>str(t.orderId)===project&&(str(t.expenseId)===id||str(t.extraExpenseId)===id||str(t.projectExpenseId)===id||str(t.type)==="expense"&&Math.abs(Number(t.amount))===e.amount)))return fail("linked_cost","Existing expense is linked, ambiguous or not an eligible historical labor cost; review separately.");
      changes.set(id,{...e,actual:true,actualAmount:e.amount,actualCostOnly:true,incurredOn:day,historicalPaidOutsideCrm:true});
    }
    const visit={id:"hv_"+fingerprint("historical_visit",{reference}).slice(0,30),date:day,kind,evidenceRef:reference,personIds:crew.map(p=>p!.id),expenseIds,existingCostTotal:selected.reduce((sum,e)=>sum+Number(e.amount),0)};
    const conflict=known.filter(({v})=>v.evidenceRef===reference||v.id===visit.id);
    if(conflict.length&&!(conflict.length===1&&conflict[0].o===order&&fingerprint("visit",conflict[0].v)===fingerprint("visit",visit)))return fail("duplicate_evidence","Source already belongs to another visit.");
    if(old.some(x=>x.id!==visit.id&&x.date===day&&x.kind===kind))return fail("possible_duplicate","Existing historical visit on same day and type. Reconcile it rather than creating another one.");
    normalized.push(visit);
  }
  if(new Set(normalized.map(v=>v.id)).size!==normalized.length||new Set(normalized.map(v=>v.date+":"+v.kind)).size!==normalized.length)return fail("duplicate_visit","Duplicate visit in request.");
  const additions=normalized.filter(v=>!old.some(x=>x.id===v.id));
  if(!additions.length)return {ok:true,changed:false,duplicate:true,project_id:project,visits:normalized};
  const token=fingerprint("historical_visit_review",{project,normalized,old,expenses:expenses.filter(e=>changes.has(str(e.id))),actor:input.actorUserId,source:input.source,revision});
  if(mode==="preview")return {ok:true,changed:false,project_id:project,visits:normalized,review_token:token};
  if(args.confirm!==true||str(args.review_token)!==token)return fail("review_required","Fresh exact preview and owner confirmation required.");
  const next={...order,extraExpenses:expenses.map(e=>changes.get(str(e.id))??e),historicalWorkVisits:[...old,...additions],updatedAt:now.toISOString(),timeline:[...rows(order.timeline),...additions.map(v=>({at:v.date,key:"ai_gateway_historical_visit",by:owner.id,note:"Исторический выезд: "+v.kind}))]};
  const nextPayload={...payload,orders:active.map(o=>o===order?next:o)};
  const error=validateProjectDirectExpenses(payload,nextPayload,true,[]);if(error)return fail("invalid_expense",error);
  return {ok:true,changed:true,project_id:project,visits:normalized,payload:nextPayload};
}
export async function recordCrmHistoricalVisits(args:Row,input:Input):Promise<Result>{
  const workspace=await readWorkspace();if(!workspace)return fail("workspace_not_initialized","CRM workspace unavailable.");
  const plan=planHistoricalVisits(workspace.payload,workspace.revision,args,input);
  if(!plan.ok||!plan.changed)return plan;
  const write=await prisma.legacyWorkspace.updateMany({where:{workspace_id:"primary",revision:workspace.revision},data:{payload:plan.payload as Prisma.InputJsonValue,revision:{increment:1},updated_by:input.actorUserId}});
  if(write.count!==1)return fail("revision_conflict","CRM changed after preview; recheck.");
  return {ok:true,changed:true,project_id:plan.project_id,visits:plan.visits};
}

/** Existing #1124 owner-reviewed import; expose the canonical planner through the owner key,
 * not a separate importer or new calendar. */
export async function reconcileCrmTintWizAppointments(args:Row,input:Input){
  if(input.scope!==null||!input.roles.includes(ROLE_CODES.AI_SERVICE)||!["chatgpt","claude"].includes(input.source))return fail("forbidden","Owner-issued connector required.");
  if(!["preview","apply"].includes(str(args.mode)))return fail("invalid_payload","Preview or apply required.");
  const workspace=await readWorkspace();if(!workspace)return fail("workspace_not_initialized","CRM workspace unavailable.");
  const owner=teamOf(workspace.payload).find(p=>p.role==="owner");if(!owner)return fail("owner_not_found","No active owner.");
  const plan=planTintWizAppointmentHistory(workspace.payload,args.entries,new Date());
  if(!plan.changes)return fail(plan.error,"Existing TintWiz appointment history planner rejected the input; inspect exact source and current card.");
  const review_token=fingerprint("owner_tintwiz_appointments_review",{token:tintWizAppointmentPreviewToken(workspace.revision,plan),actor:input.actorUserId,source:input.source});
  if(args.mode==="preview")return {ok:true as const,changed:0,changes:plan.changes,review_token};
  if(args.confirm!==true||str(args.review_token)!==review_token)return fail("review_required","Fresh exact preview and owner confirmation required.");
  const changed=plan.changes.filter(c=>!c.unchanged).length;
  if(!changed)return {ok:true as const,changed:0,changes:plan.changes};
  const next=applyTintWizAppointmentHistory(workspace.payload,plan.changes,new Date().toISOString(),owner.id);
  const write=await prisma.legacyWorkspace.updateMany({where:{workspace_id:"primary",revision:workspace.revision},data:{payload:next as Prisma.InputJsonValue,revision:{increment:1},updated_by:input.actorUserId}});
  if(write.count!==1)return fail("revision_conflict","CRM changed after preview; recheck.");
  return {ok:true as const,changed,changes:plan.changes};
}
