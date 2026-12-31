import { legacyProjectsIncludingArchive } from "./project-archive";
type Row = Record<string, unknown>;
type Link = { order: Row; payment: Row; id: string };
const rows = (o: Row): Row[] => Array.isArray(o.payments) ? o.payments.filter(p => p && typeof p === "object") as Row[] : [];
const number = (x: unknown) => Number(x) || 0;
const sum = (o: Row) => rows(o).reduce((n,p)=>n+number(p.amount),0);
function links(payload: Row) {
  const result = new Map<string, Link[]>();
  for (const order of legacyProjectsIncludingArchive(payload)) for (const payment of rows(order)) {
    if (typeof payment.bankTransactionId !== "string" || !payment.bankTransactionId) continue;
    const id=payment.bankTransactionId;
    (result.get(id) ?? (result.set(id,[]),result.get(id)!)).push({order,payment,id});
  }
  return result;
}
function historical(p: Row) {
  return !!p.legacyPaid || /оплата из старой crm|фактическая оплата при переносе|оплачено до списка платежей/i.test(String(p.note||""));
}
export type ReconciliationBankEvidence = { transactionId:string; amount:number; day:string };
/** Do not reject unrelated saves because of pre-existing legacy exceptions. A new
 * reconciliation requires owner, source historical payment, unchanged project sum,
 * absence of another link, and verified bank evidence in the route. */
export function bankExistingPaymentValidation(before:Row,after:Row,owner:boolean): {error:string|null;evidence:ReconciliationBankEvidence[]} {
  const oldLinks=links(before),newLinks=links(after),oldOrders=new Map(legacyProjectsIncludingArchive(before).map(o=>[o.id,o]));
  const evidence:ReconciliationBankEvidence[]=[];
  for(const [id,values] of newLinks){
    const old=oldLinks.get(id)??[];
    if(values.length>1 && values.length>old.length) return {error:"Эта банковская операция уже связана с другой оплатой.",evidence:[]};
    for(const {order,payment} of values){
      if(!payment.reconciliationSourcePaymentId || old.some(x=>x.order.id===order.id&&x.payment.id===payment.id))continue;
      const prior=oldOrders.get(order.id), source=prior&&rows(prior).find(p=>p.id===payment.reconciliationSourcePaymentId);
      if(!owner || old.length || !prior || !source || source.bankTransactionId || !historical(source) ||
        !["zelle","wire","check",""].includes(String(source.method||"")) || source.stripePaymentIntentId || source.stripeChargeId ||
        !(number(payment.amount)>0) || Math.abs(sum(prior)-sum(order))>0.000001 ||
        Math.abs(number(prior.paid)-number(order.paid))>0.000001 || order.status!==prior.status ||
        !/^[0-9a-f-]{36}$/i.test(id) || !/^\d{4}-\d{2}-\d{2}$/.test(String(payment.date||""))) {
        return {error:"Сверка должна заменить только часть существующей исторической оплаты без изменения суммы проекта. Обновите карточку.",evidence:[]};
      }
      const matching=rows(order).filter(p=>p.reconciliationSourcePaymentId===source.id&&p.bankTransactionId&&!oldLinks.has(String(p.bankTransactionId)));
      const allocated=matching.reduce((n,p)=>n+number(p.amount),0);
      const remaining=rows(order).find(p=>p.id===source.id&&!p.bankTransactionId);
      if(allocated>number(source.amount)+0.000001 || Math.abs(allocated+number(remaining?.amount)-number(source.amount))>0.000001)
        return {error:"Остаток исходной оплаты не совпал; сверка отменена.",evidence:[]};
      evidence.push({transactionId:id,amount:number(payment.amount),day:String(payment.date)});
    }
  }
  return {error:null,evidence};
}
