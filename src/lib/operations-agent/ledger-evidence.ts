import { legacyProjectsIncludingArchive } from "@/features/legacy-crm/project-archive";

type Row = Record<string, unknown>;
const rows = (v: unknown): Row[] => Array.isArray(v) ? v.filter((x): x is Row => !!x && typeof x === "object" && !Array.isArray(x)) : [];
const record = (v: unknown): Row => v && typeof v === "object" && !Array.isArray(v) ? v as Row : {};
const str = (v: unknown) => typeof v === "string" ? v.trim() : "";
const fmt = new Intl.DateTimeFormat("en-CA", { year:"numeric", month:"2-digit", day:"2-digit", timeZone:"America/Los_Angeles" });
function day(v: unknown): string {
  const s = str(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) { const d=new Date(s+"T00:00:00Z"); return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10)===s?s:""; }
  // A timestamp without timezone is not enough to assign a Pacific work day.
  if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) return "";
  const d = new Date(s); if (!Number.isFinite(d.getTime())) return "";
  const p = fmt.formatToParts(d);
  return [p.find(x=>x.type==="year")?.value,p.find(x=>x.type==="month")?.value,p.find(x=>x.type==="day")?.value].join("-");
}
const month = (v: unknown) => /^\d{4}-(0[1-9]|1[0-2])$/.test(str(v)) ? str(v) : "";
const inMonth = (m:string, ...values:unknown[]) => values.some(v=>day(v).slice(0,7)===m);
const overlaps = (m:string,a:unknown,b:unknown) => !!day(a)&&!!day(b)&&day(a).slice(0,7)<=m&&day(b).slice(0,7)>=m;
const weekIntersects = (m:string, value:unknown) => {
  const start=day(value); if(!start)return false;
  const end=new Date(start+"T00:00:00Z");end.setUTCDate(end.getUTCDate()+6);
  return start.slice(0,7)<=m&&end.toISOString().slice(0,7)>=m;
};
const select = (r: Row, keys: string[]):Row => Object.fromEntries(keys.filter(k=>typeof r[k]==="string"||typeof r[k]==="number"||typeof r[k]==="boolean"||r[k]===null).map(k=>[k,r[k]]));
function page(items:Row[],args:Row) {
  const limit = Math.min(100,Math.max(1,Math.trunc(Number(args.limit)||20)));
  const offset = Math.max(0,Math.trunc(Number(args.offset)||0));
  return {total:items.length,items:items.slice(offset,offset+limit)};
}
const allocFields = ["orderId","stageId","accrualId","kind","amount","date","periodStart","periodEnd"];
const batchFields = ["id","userId","amount","paidAt","sentAt","postedAt","periodStart","periodEnd","createdAt","source","bankTransactionId","bankAccountId","bankPostedDate","bankSentDate","bankEvidenceFingerprint","externalPayrollRefHash","financeRowId","settlementId","receiptHash"];
const payoutFields = ["id","userId","amount","paid","paidAt","accruedAt","stageId","accrualId","type","paymentBatchId"];
const weekFields = ["id","userId","weekStart","amount","markedAt","undoneAt"];
const adjustmentFields = ["id","userId","amount","date","weekStart","alreadyPaid","archived","archivedAt","createdAt"];
export function mayReadLedger(scope: readonly string[] | null | undefined, roles:readonly string[]) {
  return scope == null && roles.includes("AI_SERVICE");
}
export function payrollEvidence(payload:Row,args:Row) {
  const userId=str(args.user_id), m=month(args.month), kind=str(args.kind);
  if(!userId||!rows(payload.users).some(r=>r.id===userId)||!m) return {ok:false as const,message:"Exact CRM user_id and valid month (YYYY-MM) are required."};
  let items:Row[]=[];
  if(kind==="batches") items=rows(payload.payrollPayments).filter(r=>r.userId===userId)
    .filter(r=>inMonth(m,r.paidAt,r.sentAt,r.postedAt,r.bankSentDate,r.bankPostedDate)||overlaps(m,r.periodStart,r.periodEnd)||rows(r.allocations).some(a=>inMonth(m,a.date)||overlaps(m,a.periodStart,a.periodEnd)))
    .map(r=>({...select(r,batchFields),kind:"batch",allocations:rows(r.allocations).map(a=>select(a,allocFields))}));
  else if(kind==="week_marks") items=rows(payload.payrollWeekMarks).filter(r=>r.userId===userId&&(weekIntersects(m,r.weekStart)||inMonth(m,r.markedAt,r.undoneAt))).map(r=>({...select(r,weekFields),kind:"week_mark"}));
  else if(kind==="bonuses") items=rows(payload.payrollBonuses).filter(r=>r.userId===userId&&(inMonth(m,r.date)||weekIntersects(m,r.weekStart))).map(r=>({...select(r,adjustmentFields),kind:"bonus"}));
  else if(kind==="finance_links") {
    const batches=new Set(rows(payload.payrollPayments).filter(r=>r.userId===userId).map(r=>str(r.id)).filter(Boolean));
    items=rows(record(payload.finance).transactions)
      .filter(r=>(r.userId===userId||batches.has(str(r.payrollPaymentId)))&&inMonth(m,r.date,r.paidAt))
      .map(r=>({...select(r,["id","userId","type","category","amount","date","paidAt","bankTransactionId","payrollPaymentId"]),kind:"finance_link"}));
  } else if(kind==="project_payouts"||kind==="project_adjustments") {
    const isPayout=kind==="project_payouts";
    items=legacyProjectsIncludingArchive(payload).flatMap(o=>rows(isPayout?o.payouts:o.installerAdjustments)
      .filter(r=>r.userId===userId&&inMonth(m,r.accruedAt,r.paidAt,r.date))
      .map(r=>({...select(r,isPayout?payoutFields:adjustmentFields),kind:isPayout?"project_payout":"project_adjustment",project_id:str(o.id),project_number:str(o.number)})));
  } else return {ok:false as const,message:"Choose batches, week_marks, bonuses, project_payouts, project_adjustments or finance_links."};
  return {ok:true as const,...page(items,args),warning:"Stored evidence, not a computed earned salary or independent bank settlement. Batch allocations and mirrored project payouts must not be added together. Week marks are not cash."};
}
const rollFields=["id","catalogId","rollCode","lotNumber","widthMm","originalLengthM","remainingLengthM","costTotal","costPerSqft","vendorId","dateReceived","status","location"];
const consumedFields=["orderId","lengthM","sqft","areaSqft","cost","at","manual","stageId","serviceId","catId","rollId","widthMm","materialCost"];
const movementFields=["id","at","kind","itemId","itemName","direction","qty","unit","vendorId","purchaseRequestId","orderId","materialCost"];
const receiptFields=["id","createdAt","kind","inventoryId","itemId","itemName","qty","unit","unitCost","total","vendorId","date","reference","source"];
export function stockEvidence(payload:Row,args:Row) {
  const kind=str(args.kind),query=str(args.query).toLowerCase(),project=str(args.project_id),monthArg=str(args.month),m=month(monthArg);
  if(monthArg&&!m) return {ok:false as const,message:"Invalid month (YYYY-MM)."};
  const catalog=new Map(rows(record(payload.settings).catalog).map(r=>[str(r.id),r]));
  const inventory=rows(payload.inventory);
  const filmLabel=(r:Row)=>{const c=catalog.get(str(r.catalogId))??{};return [c.brand,c.fullName||c.model,c.shortName].map(str).filter(Boolean).join(" ");};
  const matching=inventory.filter(r=>!query||[r.id,r.rollCode,r.lotNumber,filmLabel(r)].some(v=>str(v).toLowerCase().includes(query)));
  const ids=new Set(matching.map(r=>str(r.id)));
  let items:Row[];
  if(kind==="rolls") items=matching.filter(r=>(!m||inMonth(m,r.dateReceived)||rows(r._consumed).some(c=>inMonth(m,c.at)))&&(!project||rows(r._consumed).some(c=>c.orderId===project)))
    .map(r=>({...select(r,rollFields),film:filmLabel(r),kind:"roll",consumed:rows(r._consumed).filter(c=>(!project||c.orderId===project)&&(!m||inMonth(m,c.at))).map(c=>select(c,consumedFields))}));
  else if(kind==="supplies") {
    if(m||project) return {ok:false as const,message:"Supply quantity is the current book balance; select movements for dated or project evidence."};
    items=rows(payload.supplies).filter(r=>!query||[r.id,r.name,r.sku].some(v=>str(v).toLowerCase().includes(query))).map(r=>({...select(r,["id","name","sku","unit","qty","minQty","maxQty","costPerUnit","vendorId","category","location"]),kind:"supply"}));
  } else if(kind==="movements") items=rows(payload.inventoryMovements).filter(r=>(!query||ids.has(str(r.itemId))||str(r.itemName).toLowerCase().includes(query))&&(!project||r.orderId===project)&&(!m||inMonth(m,r.at))).map(r=>({...select(r,movementFields),kind:"movement",stock_kind:r.kind}));
  else if(kind==="receipts") {
    if(project) return {ok:false as const,message:"Receipts are not project attribution. Use movements for project links."};
    items=rows(payload.warehouseReceipts).filter(r=>(!query||ids.has(str(r.inventoryId||r.itemId))||str(r.itemName).toLowerCase().includes(query)||str(r.reference).toLowerCase().includes(query))&&(!m||inMonth(m,r.date,r.createdAt))).map(r=>({...select(r,receiptFields),kind:"receipt",stock_kind:r.kind}));
  } else return {ok:false as const,message:"Choose rolls, supplies, movements or receipts."};
  return {ok:true as const,...page(items,args),warning:"CRM book quantities and stored movements, not a verified physical stock count. Roll depletion, movement and purchase receipt are separate views of evidence, never additive."};
}
