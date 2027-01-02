import { createHash } from "node:crypto";
import { runCrmEngine } from "@/features/crm-shell/engine";

type Row = Record<string, any>;
const rows = (v: unknown): Row[] => Array.isArray(v) ? v.filter(x => x && typeof x === "object") : [];
const cents = (a: unknown) => Math.round(Number(a) * 100);
const day = (v: unknown) => {
  const s=String(v??"");
  if (!s.includes("T")) return s.slice(0,10);
  const d=new Date(s);
  return Number.isFinite(d.getTime()) ? new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).format(d):"";
};
const plain = (v: unknown) => String(v ?? "").trim().toLowerCase().replace(/\s+/g," ");
export const aliasKey = (tx: BankPayTransaction) => JSON.stringify([tx.accountId, plain(tx.name), plain(tx.merchant)]);
export type BankPayTransaction = { id: string; accountId: string; accountIdentity?: string; name: string; merchant: string | null; date: string; amount: number; currency: string | null; pending: boolean; removed: boolean; category: string | null; confirmedCategory: boolean };
/** Generic rail names and numeric references are not recipient evidence. */
export function canRememberAlias(tx: BankPayTransaction) {
  const words=plain(tx.name).replace(/\b(?:zelle|ach|payment|payments|payroll|transfer|online|mobile|from|to|debit|credit|transaction|ref|confirmation|id|outgoing)\b/g," ").replace(/[^a-zа-яё]+/gi," ").trim();
  return words.split(/\s+/).some(w=>w.length>=3);
}
export type PayrollAlias = { key: string; employeeId: string; verifiedBy: string; verifiedAt: string };
export const isEligible = (tx: BankPayTransaction) => !tx.pending && !tx.removed && tx.currency === "USD" && cents(tx.amount)>0 && !!plain(tx.name) &&
  (["PAYROLL","INSTALLER_PAY"].includes(tx.category ?? "") || (!tx.confirmedCategory && /\bzelle\b|\bach\b|\bpayroll\b/i.test(tx.name)));
export function bankEvidenceFingerprint(tx: BankPayTransaction) {return createHash("sha256").update(JSON.stringify([tx.accountIdentity||tx.accountId,plain(tx.name),plain(tx.merchant),tx.date,cents(tx.amount),tx.currency])).digest("hex");}
export function existingBankLink(payload: Row, id: string) {
  return rows(payload.payrollPayments).find(p=>p.bankTransactionId === id);
}
function validDay(value: string) {
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(value)) return false;
  const time= Date.parse(value+"T00:00:00Z");
  return Number.isFinite(time) && new Date(time).toISOString().slice(0,10)===value;
}
export function payrollMatch(payload: Row, tx: BankPayTransaction, aliases: PayrollAlias[], input: { employeeId: string; from: string; to: string; existingBatchId?: string }, ownerIds: string[]) {
  const employee = rows(payload.users).find(u=>u.id===input.employeeId && u.role==="installer" && u.active!==false);
  if (!employee || !isEligible(tx)) throw new Error("Только проведённый USD-перевод монтажнику с проверенным назначением.");
  const already = existingBankLink(payload, tx.id);
  if (already) throw new Error("Эта операция уже связана с выплатой.");
  if (rows(payload.payrollPayments).some(p=> p.bankEvidenceFingerprint === bankEvidenceFingerprint(tx))) throw new Error("Похожая банковская операция уже связана. Проверьте повторное подключение банка.");
  const alias = aliases.find(a=>a.key===aliasKey(tx));
  if (alias && alias.employeeId!==employee.id) throw new Error("Это точное банковское описание уже подтверждено для другого сотрудника.");
  if (!validDay(input.from)||!validDay(input.to)||input.from>input.to||input.to>tx.date || (Date.parse(input.to)-Date.parse(input.from))/86400000>31) throw new Error("Укажите период начисления до даты операции, не более 32 дней.");
  const batches = rows(payload.payrollPayments);
  if (rows(payload.finance?.transactions).some(r=>r.bankTransactionId===tx.id && (!input.existingBatchId||r.payrollPaymentId!==input.existingBatchId)) || rows(payload.orders).some(o=>rows(o.payments).some(p=>p.bankTransactionId===tx.id))) throw new Error("Операция уже связана с другой записью денег.");
  // Explicit existing batch link, no new accounting amount. Date and amount only validate
  // the owner's selected existing ID; they never identify an employee or auto-post.
  if (input.existingBatchId) {
    const batch=batches.find(b=>b.id===input.existingBatchId && b.userId===employee.id);
    if(!batch || batch.bankTransactionId || cents(batch.amount)!==cents(tx.amount) || day(batch.paidAt)!==tx.date || day(batch.periodStart)!==input.from || day(batch.periodEnd)!==input.to) throw new Error("Выбранная запись выплаты не совпадает с операцией и периодом.");
    return { mode:"link" as const, batchId:batch.id, employeeId:employee.id, employeeName:employee.name, cents:cents(tx.amount), from:input.from,to:input.to, aliasKnown:!!alias };
  }
  // Refuse any plausible manual settlement, not only the exact same amount. An owner can
  // explicitly link an existing batch; unsupported/older records need manual reconciliation.
  if (batches.some(b=>b.userId===employee.id && ((day(b.periodStart)<=input.to && day(b.periodEnd)>=input.from) || day(b.paidAt)===tx.date)) ||
      rows(payload.orders).some(o=>rows(o.payouts).some(p=>p.userId===employee.id && p.paid && !p.paymentBatchId && (!p.accruedAt || (day(p.accruedAt)>=input.from && day(p.accruedAt)<=input.to)))) ||
      rows(payload.finance?.transactions).some(r=>r.type==="expense" && (r.bankTransactionId===tx.id || (r.category==="payroll" && !r.payrollPaymentId && (!r.date || (day(r.date)>=input.from && day(r.date)<=tx.date))))))
    throw new Error("Есть ручная выплата или запись зарплаты. Сверьте и свяжите существующую выплату, не создавайте дубль.");
  const allocation = runCrmEngine<Row>(payload,{role:"owner",legacyUserIds:ownerIds,timeZone:"America/Los_Angeles"},{model:"bankPayrollPlan",employeeId:employee.id,from:input.from,to:input.to,cents:cents(tx.amount)});
  if (allocation.error || cents(allocation.amount)!==cents(tx.amount)||!Array.isArray(allocation.allocations)||!Array.isArray(allocation.payouts)||allocation.allocations.reduce((sum:number,x:Row)=>sum+cents(x.amount),0)!==cents(tx.amount)) throw new Error("Нет однозначного полного начисления. Частичные выплаты, переносы и доплаты требуют отдельной сверки.");
  return {mode:"create" as const,employeeId:employee.id,employeeName:employee.name,cents:cents(tx.amount),from:input.from,to:input.to,aliasKnown:!!alias,allocation};
}
export type PayrollPlan = ReturnType<typeof payrollMatch>;
export function previewToken(revision: number, tx: BankPayTransaction, plan: PayrollPlan) {
  return createHash("sha256").update(JSON.stringify({revision,tx,plan})).digest("hex");
}
export function applyBankPayout(payload: Row, tx: BankPayTransaction, plan: PayrollPlan, actor: string, now: string) {
  if(existingBankLink(payload,tx.id)) throw new Error("Повторная операция.");
  const next=structuredClone(payload);
  const bankEvidence={bankTransactionId:tx.id,bankPostedDate:tx.date,bankEvidenceFingerprint:bankEvidenceFingerprint(tx),bankReviewedBy:actor,bankReviewedAt:now};
  next.payrollPayments=rows(next.payrollPayments);
  if(plan.mode==="link"){
    const batch=next.payrollPayments.find((b:Row)=>b.id===plan.batchId && !b.bankTransactionId);
    if(!batch) throw new Error("Выплата изменена.");
    Object.assign(batch,bankEvidence);
  } else {
    const id="bankpay_"+tx.id;
    const paidAt=tx.date+"T20:00:00.000Z"; // noon-ish LA: civil bank posting day, no fabricated transaction time
    next.payrollPayments.push({id,userId:plan.employeeId,amount:tx.amount,paidAt,periodStart:plan.allocation.periodStart,periodEnd:plan.allocation.periodEnd,allocations:plan.allocation.allocations,createdBy:actor,...bankEvidence});
    for(const [index,p] of rows(plan.allocation.payouts).entries()) {
      const order=rows(next.orders).find(o=>o.id===p.orderId);
      if(!order) throw new Error("Проект выплаты исчез.");
      const {orderId:_orderId,...rest}=p;
      order.payouts=[...rows(order.payouts),{...rest,id:id+"_"+index,paid:true,paidAt,paymentBatchId:id}];
      order.timeline=[...rows(order.timeline),{at:now,key:"payout_paid",by:actor,note:"Выплачено "+plan.employeeName+": $"+Number(p.amount).toFixed(2)+" (банк)"}];
    }
  }
  next.payrollAudit=[...rows(next.payrollAudit),{at:now,by:actor,action:plan.mode==="link"?"bank_payout_linked":"bank_payout_recorded",userId:plan.employeeId,amount:tx.amount,bankTransactionId:tx.id}];
  return next;
}
