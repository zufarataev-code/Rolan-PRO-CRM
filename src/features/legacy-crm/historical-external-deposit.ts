type Row = Record<string,unknown>;
const isRow = (x:unknown): x is Row => !!x && typeof x === "object" && !Array.isArray(x);
const rows = (x:unknown): Row[] => Array.isArray(x) ? x.filter(isRow) : [];
const orders = (payload:Row) => [...rows(payload.orders),...rows(payload.archivedOrders)];
const imported = (p:Row) => ["deposit","final"].includes(String(p.kind)) && typeof p.tintwizProposalId === "string" && typeof p.providerChargeId === "string";
const ownerEvidence = "historicalExternalDepositEvidence";
const privateFields = ["providerChargeId","providerPaymentIntentId","providerBalanceId","providerCapturedAt","providerFee","providerNet","tintwizProjectId","tintwizShareId","tintwizProposalId","tintwizInvoiceId","existingFinanceOperationId"];

/** Existing project payment amounts remain visible wherever they already were allowed.
 * Source reconciliation proof, processor fee/net and provider IDs are owner-only. */
export function redactHistoricalExternalDeposit(payload:Row) {
  for (const order of orders(payload)) {
    delete order[ownerEvidence];
    delete order.historicalWorkVisits;
    for (const p of rows(order.payments)) {
      if (!imported(p)) continue;
      for (const field of privateFields) delete p[field];
      p.note = p.kind === "deposit" ? "Исторический аванс" : "Историческая оплата";
    }
  }
}

/** Ordinary browser saves cannot manufacture, overwrite or drop the gateway's verified
 * source evidence or receipt. Other payments and normal owner/employee edits stay intact.
 * In particular a manager's own redacted view must not erase the hidden evidence on save. */
export function protectHistoricalExternalDeposit(current:Row, next:Row) {
  const stored = new Map(orders(current).map(o=>[o.id,o]));
  for (const order of orders(next)) {
    const saved = stored.get(order.id);
    const evidence = saved?.[ownerEvidence];
    if (!isRow(evidence)) {
      delete order[ownerEvidence];
      // A generic save is not a source verification tool. Never allow a forged structured import.
      if (rows(order.payments).some(imported)) {
        // Preserve ordinary data; reject only a fabricated source-marked row.
        const remaining = rows(order.payments).filter(p=>!imported(p));
        order.payments = remaining;
        order.paid = remaining.length ? Math.round(remaining.reduce((sum,p)=>sum+(Number(p.amount)||0),0)*100)/100 : Number(saved?.paid)||0;
      }
      continue;
    }
    order[ownerEvidence] = structuredClone(evidence);
    if (evidence.existingPaidReconciled === true) order.depositReceivedAt = saved?.depositReceivedAt;
    const originals = rows(saved?.payments).filter(p=>imported(p) && (p.providerChargeId === evidence.providerChargeId || (evidence.existingPaidReconciled === true && rows(evidence.verifiedReceipts).some(r=>r.providerChargeId===p.providerChargeId))));
    if (!originals.length) continue;
    const originalIds = new Set(originals.map(p=>p.id));
    const other = rows(order.payments).filter(p=>!originalIds.has(p.id) && !imported(p));
    const nextPayments = [...other,...structuredClone(originals)];
    order.payments = nextPayments;
    order.paid = Math.round(nextPayments.reduce((sum,p)=>sum+(Number(p.amount)||0),0)*100)/100;
  }
}
