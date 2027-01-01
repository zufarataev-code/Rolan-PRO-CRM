import { createHash } from "node:crypto";

type Row = Record<string, any>;
type Input = { projectId: string; mainDay: string; finalDay: string; note: string };
const rows = (v: unknown): Row[] => Array.isArray(v) ? v.filter(x=>x && typeof x==="object" && !Array.isArray(x)) : [];
const cents = (v: unknown)=>Math.round(Number(v)*100);
const day = (value: unknown)=>{
  if(typeof value!=="string" || !value.trim()) return "";
  if(/^\d{4}-\d\d-\d\d$/.test(value)) return value;
  const d=new Date(value);
  return Number.isFinite(d.getTime()) ? new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).format(d):"";
};
const validDay=(value: string)=>{
  if(!/^20\d\d-\d\d-\d\d$/.test(value)) return false;
  const t=Date.parse(value+"T12:00:00Z");
  return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===value;
};
export const isExistingImportedWiz = (o: Row|undefined)=>!!o && o._imported===true && o._importSource==="wiz" &&
  o.quickEntryDraft!==true && !o.deletedAt && !o.archivedAt && !o.archived;
const newStatusAllowed = new Set(["new","consultation_scheduled","measurement_scheduled","measurement_done","proposal_sent","proposal_accepted","installation_scheduled","installation_accepted","installation_en_route","installation_in_progress","installation_done","act_signed","payment_received"]);
/** Only a civil day is confirmed. The older workspace groups by ISO date; the
 * noon-ish UTC anchor preserves that LA day but is NOT evidence of a visit time. */
function dayAnchor(value:string, previous:unknown) {
  return day(previous)===value ? String(previous) : value+"T20:00:00.000Z";
}
export function historicalCompletionPlan(payload: Row, input: Input, money:{revenue:unknown;paid:unknown}, today:string) {
  const matches=rows(payload.orders).filter(o=>o.id===input.projectId);
  const order=matches[0];
  if(matches.length!==1 || !isExistingImportedWiz(order) || rows(payload.archivedOrders).some(o=>o.id===input.projectId)) throw new Error("Только существующий однозначный проект, ранее перенесённый из TintWiz.");
  if(!newStatusAllowed.has(order.status)||order.historicalCompletionEvidence) throw new Error("Проект уже закрыт либо его статус требует отдельной сверки.");
  if(!validDay(input.mainDay)||input.mainDay>today) throw new Error("Укажите фактический день основного монтажа.");
  if(input.finalDay && (!validDay(input.finalDay)||input.finalDay<input.mainDay||input.finalDay>today)) throw new Error("День окончания должен быть фактическим, не раньше монтажа и не в будущем.");
  const note=input.note.trim();
  if(!note||note.length>1200) throw new Error("Кратко укажите основание подтверждения владельцем (до 1200 знаков).");
  const revenue=cents(money.revenue),paid=cents(money.paid),storedPaid=cents(order.paid);
  if(!(revenue>0)||paid!==revenue||storedPaid!==paid) throw new Error("Сумма существующей подтверждённой оплаты не совпадает с итогом проекта. Не создавать новую оплату; сначала сверить.");
  const payments=rows(order.payments);
  if(order.payments!==undefined&&(!Array.isArray(order.payments)||payments.length!==order.payments.length)) throw new Error("Неоднозначная история оплаты.");
  if(payments.length){
    if(payments.some(p=>!(cents(p.amount)>0)||!validDay(day(p.date||p.paidAt))) || payments.reduce((sum,p)=>sum+cents(p.amount),0)!==paid) throw new Error("Платёжные записи не совпадают с исторической суммой. Сначала сверить.");
  } else if(!validDay(day(order.paidAt))) throw new Error("У исторической суммы нет подтверждённого дня оплаты.");
  const before={status:order.status,installationAt:order.installationAt??null,installationDoneAt:order.installationDoneAt??null,projectStartedAt:order.projectStartedAt??null,projectEndedAt:order.projectEndedAt??null};
  const common={projectId:order.id,number:order.number||"",mainDay:input.mainDay,finalDay:input.finalDay,note,revenueCents:revenue,paidCents:paid,
    receiptDay:day(order.paidAt),paymentCount:payments.length,before,actDay:day(order.actSignedAt)};
  if(!input.finalDay) return {...common,mode:"hold" as const,reason:"Не подтверждён последний визит/окончательный день. Проект и даты пока не меняются."};
  return {...common,mode:"ready" as const,after:{status:"completed",projectStartedAt:dayAnchor(input.mainDay,order.projectStartedAt),
    installationDoneAt:dayAnchor(input.finalDay,order.installationDoneAt),projectEndedAt:dayAnchor(input.finalDay,order.projectEndedAt)}};
}
export type HistoricalCompletionPlan=ReturnType<typeof historicalCompletionPlan>;
export function historicalCompletionToken(revision:number,plan:HistoricalCompletionPlan) {
  return createHash("sha256").update(JSON.stringify({revision,plan})).digest("hex");
}
export function applyHistoricalCompletion(payload:Row,plan:HistoricalCompletionPlan,actor:string,now:string){
  if(plan.mode!=="ready") throw new Error("Окончание не подтверждено.");
  const next=structuredClone(payload);
  const target=rows(next.orders).find(o=>o.id===plan.projectId);
  if(!isExistingImportedWiz(target)||target!.historicalCompletionEvidence||target!.status!==plan.before.status) throw new Error("Проект изменился.");
  const order=target!;
  // No action pipeline, no stock/finance/invoice/receipt re-post or stage/visit creation.
  Object.assign(order,plan.after);
  order.historicalCompletionEvidence={source:"owner_confirmed_imported_tintwiz",precision:"civil_day",mainDay:plan.mainDay,finalDay:plan.finalDay,
    note:plan.note,previous:plan.before,recordedAt:now,recordedBy:actor};
  order.timeline=[...(Array.isArray(order.timeline)?order.timeline:[]),{at:now,key:"historical_completion_recorded",by:actor,
    note:"Владелец подтвердил историческое окончание (дни, без повторной оплаты/списания)."}];
  return next;
}
