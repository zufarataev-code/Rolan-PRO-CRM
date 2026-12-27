// Server-only read model for «Менеджеры сейчас». Uses the CRM's own revenue and margin.
function crmShellManagerOpsMoney(user, request) {
  if (user.role !== 'owner') return { error: 'owner_only' };
  const from = new Date(request.from);
  const to = new Date(request.to);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return { error: 'bad_range' };
  const managers = {};
  const add = (id) => {
    if (!managers[id]) managers[id] = { revenue: 0, grossProfit: 0, closed: 0 };
    return managers[id];
  };
  crmShellOrders(user).forEach((order) => {
    const done = typeof earningsOrderDoneAt === 'function' ? earningsOrderDoneAt(order) : '';
    if (!done) return;
    const at = typeof financeDate === 'function' ? financeDate(done) : new Date(done);
    if (!(at >= from && at < to)) return;
    const row = add(String(order.managerId || ''));
    let revenue = 0;
    let profit = 0;
    try { revenue = Number(orderRevenue(order)) || 0; } catch (error) { revenue = 0; }
    try { profit = Number(orderMargin(order)); if (!Number.isFinite(profit)) profit = 0; } catch (error) { profit = 0; }
    row.revenue += revenue;
    row.grossProfit += profit;
    row.closed += 1;
  });
  Object.keys(managers).forEach((id) => {
    managers[id].revenue = Math.round(managers[id].revenue * 100) / 100;
    managers[id].grossProfit = Math.round(managers[id].grossProfit * 100) / 100;
  });
  return { managers };
}
