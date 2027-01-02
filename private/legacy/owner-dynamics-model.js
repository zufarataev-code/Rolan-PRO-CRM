// Owner analytics: same financial ledger and project predicates as the working CRM.
// Monthly buckets by Los Angeles date, never create or reconcile payments.
function ownerDynamicsModel(user, request) {
  if (user.role !== 'owner') return { error: 'forbidden' };
  const from = String(request.from || '2000-01-01'), to = String(request.to || '');
  const day = v => {
    if (!v || !Number.isFinite(new Date(v).getTime())) return '';
    return /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : crmShellDayKey(new Date(v));
  };
  const byMonth = new Map();
  const bucket = value => {
    const date = day(value);
    if (!date || date < from || date > to) return null;
    const month = date.slice(0,7);
    if (!byMonth.has(month)) byMonth.set(month,{month,created:0,measured:0,proposed:0,accepted:0,installed:0,projectValue:0,journalIn:0,journalOut:0});
    return byMonth.get(month);
  };
  for (const order of financialOrders(crmShellOrders(user))) {
    for (const [field,key] of [['createdAt','created'],['measurementDoneAt','measured'],['proposalSentAt','proposed'],['proposalAcceptedAt','accepted'],['installationDoneAt','installed']]) {
      const b=bucket(key === 'measured' ? projectMeasuredOn(order) : order[field]); if (b) b[key]++;
    }
    const b=bucket(order.installationDoneAt);
    if (b) b.projectValue+=Number(orderRevenue(order)) || 0;
  }
  // Transfers are not business income or expense; the CRM journal is separate
  // from bank statements, and unallocated/synthetic amounts are not bank proof.
  for (const row of financeAllRows()) {
    if (row.type !== 'expense' || row.scope !== 'business') continue;
    const b=bucket(row.date); if (b) b.journalOut+=Number(row.amount)||0;
  }
  // Money in is what «Главная», «Деньги» and «Аналитика» show: every payment on its own day.
  for (const row of crmShellMoneyIncomeRows(user)) {
    const b=row.date && bucket(crmShellDayKey(row.date)); if (b) b.journalIn+=row.amount;
  }
  return { rows:[...byMonth.values()].sort((a,b)=>a.month.localeCompare(b.month)) };
}
