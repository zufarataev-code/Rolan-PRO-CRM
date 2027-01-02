// ---------- НОВЫЙ ИНТЕРФЕЙС: МОДЕЛИ ДЛЯ ЭКРАНОВ (Owner, 2026-11-17) ----------
// «Все экраны разные, каждый открывается по-своему, нет единого архитектурного
// решения… возьми единый шаблон, реализуй». Новые экраны (/crm) рисует один
// шаблон админки, а цифры и логику они берут отсюда: эти функции выполняются
// на сервере внутри того же кода CRM и только читают — суммы, этапы, следующий
// шаг, воронку считает рабочая CRM, второй копии расчётов нет.
// Модуль подключается только к серверному расчёту и в страницу CRM не входит.

/** The CRM card the signed-in employee works as: the same choice the CRM makes at start. */
function crmShellOfficeRole(role) {
  const text = String(role || '').trim().toLowerCase();
  if (text === 'owner' || text === 'владелец') return 'owner';
  if (text === 'manager' || text === 'sales' || text === 'office' || text === 'менеджер') return 'manager';
  if (text === 'installer' || text === 'монтажник') return 'installer';
  if (text === 'measurer' || text === 'consultant' || text === 'замерщик') return 'measurer';
  return text;
}
function crmShellViewer(viewer) {
  let allowed = Array.isArray(viewer.legacyUserIds) ? viewer.legacyUserIds : [];
  if (Array.isArray(db._allowedLegacyUserIds)) allowed = allowed.filter(id => db._allowedLegacyUserIds.includes(id));
  const cards = allowed.map(getUser).filter(Boolean);
  const want = crmShellOfficeRole(viewer.role);
  const card = cards.find(item => crmShellOfficeRole(item.role) === want) || (cards.length === 1 ? cards[0] : null);
  if (!card) return null;
  // One card whose role lags behind the server role: the server role wins, in memory only.
  if (crmShellOfficeRole(card.role) !== want) card.role = want;
  else card.role = want;
  // Owner, 2026-12-24: one calendar for every role. The measurer reads the calendar model only (the server allows no other).
  return ['owner', 'manager', 'installer', 'measurer'].includes(card.role) ? card : null;
}

function crmShellPct(part, whole) {
  return whole > 0 ? Math.max(0, Math.min(100, Math.round(100 * part / whole))) : 0;
}

/** Orders the CRM itself counts on the main screen: no unfinished quick-entry drafts. */
function crmShellOrders(user) {
  return visibleOrdersForUser(user).filter(order => !order?.quickEntryDraft || order?.quickProjectImportedCompleted === true);
}

/** The card's own stage line (renderOrderCleanProgress), read as data. */
function crmShellStages(o) {
  let html = '';
  try { html = renderOrderCleanProgress(o) || ''; } catch (error) { html = ''; }
  const plain = value => String(value || '').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
  const stages = [];
  // Owner, 2026-12-06: «у нас есть сверху шкала-воронка: если он жмёт на консультацию — значит, он должен
  // провалиться и назначить или поменять консультацию, и так по всей воронке: замер, КП и так далее».
  // `open` says the card's own stage button does something for this person; the screen then presses it.
  const pattern = /<button type="button" class="order-clean-stage-btn (done|current|next|skipped)" style="--stage:([^"]+)"([^>]*)>([\s\S]*?)<\/button>/g;
  let match;
  while ((match = pattern.exec(html))) {
    const label = match[4].match(/class="order-clean-stage-btn-label"[^>]*>([\s\S]*?)<\/span>/);
    const hint = match[4].match(/class="order-clean-stage-btn-hint"[^>]*>([\s\S]*?)<\/span>/);
    stages.push({ state: match[1], color: match[2], label: plain(label && label[1]), hint: plain(hint && hint[1]), open: /\sonclick="/.test(match[3]) });
  }
  return stages;
}

function crmShellNext(o) {
  let action = null;
  try { action = orderPrimaryNextAction(o); } catch (error) { action = null; }
  if (!action || !action.title) return null;
  return { title: String(action.title), sub: String(action.sub || ''), variant: String(action.variant || ''), key: String(action.key || '') };
}

function crmShellSla(o) {
  const at = Date.parse(o.createdAt || '');
  if (!Number.isFinite(at)) return '';
  const hours = Math.max(0, Math.floor((Date.now() - at) / 3600000));
  if (hours < 24) return `SLA ${hours} ч`;
  const days = Math.floor(hours / 24);
  return days > 2 ? `SLA ${days} д · просрочен` : `SLA ${days} д`;
}
function crmShellUrgency(o) {
  let urgency = null;
  try { urgency = orderKanbanUrgency(o); } catch (error) { urgency = null; }
  return urgency ? String(urgency.label || '') : '';
}

/** The project's own job site (a client may have several addresses), as the working card resolves it. */
function crmShellAddress(o, client) {
  let address = '';
  try { address = orderAddress(o, client) || ''; } catch (error) { address = ''; }
  return String(address || client.address || '');
}

// Presentation-only direction/work metadata. Never use it for scheduling, totals, or filters.
function crmShellMarkerDirections(o, scopedDirection = '') {
  if (!o) return [];
  const aliases = typeof CRM_SHELL_MARKER_DIRECTION_ALIASES !== 'undefined' ? CRM_SHELL_MARKER_DIRECTION_ALIASES : {};
  const directionKey = key => { const raw = String(key || '').toLowerCase(); return Object.hasOwn(aliases,raw) ? aliases[raw] : null; };
  const raw = scopedDirection ? [scopedDirection] : [o.serviceType];
  if (!scopedDirection) {
    for (const id of [o.offeringId, ...(Array.isArray(o.offeringIds) ? o.offeringIds : [])].filter(Boolean)) {
      const offering = typeof serviceOffering === 'function' ? serviceOffering(id) : null;
      if (offering) raw.push(offering.direction, offering.serviceType);
    }
    for (const room of (Array.isArray(o.measurements?.rooms) ? o.measurements.rooms : [])) {
      for (const win of (Array.isArray(room?.windows) ? room.windows : [])) raw.push(win?.measureScope);
    }
    for (const line of (Array.isArray(o.extraServices) ? o.extraServices : [])) {
      if (line?.autoWindowRemoval) continue;
      raw.push(line?.serviceType);
    }
  }
  return [...new Set(raw.map(directionKey).filter(Boolean))];
}
function crmShellMarkerWorkKinds(o) {
  if (typeof projectServiceGroups !== 'function' || typeof installWorkKind !== 'function') return [];
  try { return [...new Set(projectServiceGroups(o).map(installWorkKind))]; } catch (_) { return []; }
}
function crmWorkFinished(o) {
  return ["installation_done","act_signed","payment_received","completed","review_received"].includes(o.status);
}
function crmShellCard(o) {
  const client = getClient(o.clientId) || {};
  const revenue = Number(orderKanbanRevenue(o)) || 0;
  const paid = Math.min(revenue, Math.max(Number(orderPaidTotal(o)) || 0, Number(o.paid) || 0));
  let lines = [];
  try { lines = projectLines(o) || []; } catch (error) { lines = []; }
  let accent = null;
  try { accent = orderKanbanAccent(o); } catch (error) { accent = null; }
  const next = crmShellNext(o);
  return {
    id: o.id,
    number: o.number || '',
    client: client.name || 'Клиент',
    address: crmShellAddress(o, client),
    miles: typeof projectOneWayMiles === 'function' ? projectOneWayMiles(o) : 0,
    status: statusLabel(o.status),
    stageCode: o.status || "",
    workDone: crmWorkFinished(o),
    measured: Boolean(o.measurementDoneAt || o.historicalMeasurementDate ||
      (Array.isArray(o.historicalWorkVisits) && o.historicalWorkVisits.some(v => v?.kind === 'measure' && v.date))),
    sum: revenue,
    paid,
    // The CRM's one debt rule: a price the client has not agreed to is not owed (orderClientOwes), and an old
    // TintWiz order is paid before the CRM (orderPaidBeforeCrm).
    debt: orderClientOwes(o) && !orderPaidBeforeCrm(o) ? Math.max(0, revenue - paid) : 0,
    urgency: crmShellUrgency(o),
    sla: crmShellSla(o),
    sourceTag: o.sourceTag && o.sourceTag.code ? { code: String(o.sourceTag.code), label: String(o.sourceTag.label || ''), color: String(o.sourceTag.color || '#CBD5E1'), detail: o.sourceTag.detail || null } : null,
    accent: accent ? { label: String(accent.label || ''), color: String(accent.color || '') } : null,
    next: next ? next.title : '',
    // Owner, 2026-12-17: «Добавить услуги проекта» opens the card with the service picker.
    nextKey: next ? next.key : '',
    installationAt: o.installationAt || '',
    // Owner, 2026-12-18: «проекты, замеры, сегодня — не вижу сегодняшних замеров» — the period counts the visits too.
    measurementAt: o.measurementAt || '',
    // Owner, 2026-12-17: «фильтра день, неделя, месяц» — the projects list filters by the day the project was made.
    createdAt: o.createdAt || '',
    services: lines.length,
    servicesDone: lines.filter(line => projectServiceProgress(o, line.key).status === 'done').length,
    // Owner, 2026-11-28: the client's tags on every project card.
    tagIds: (Array.isArray(o.statusTags) ? o.statusTags : []).map(String),
    tags: (Array.isArray(o.statusTags) ? o.statusTags : []).map(id => { let tag = null; try { tag = projectTagInfo(id); } catch (error) { tag = null; } return tag ? { label: String(tag.label || ''), color: String(tag.color || '') } : null; }).filter(Boolean),
    // Owner, 2026-12-17: «маркер по данному заказу… что данный заказ закрыт без замера».
    withoutMeasure: crmShellWithoutMeasure(o),
    // Owner, 2026-12-22: a skipped email, service, address or phone is a mark on the card, never a block.
    missing: crmShellIntakeGaps(o),
    delivery: (() => { try { const v = o.filmDelivery && (o.filmDelivery.status !== 'delivered' || !(typeof CLOSED_PROJECT_STATUSES !== 'undefined' ? CLOSED_PROJECT_STATUSES : ['completed', 'cancelled']).includes(o.status)) ? projectFilmDeliveryView(o) : null; return v ? { title: v.title, day: v.day, tone: v.tone } : null; } catch (error) { return null; } })(),
    notesCount: (Array.isArray(o.timeline) ? o.timeline : []).filter(event => event && event.key === 'notes' && String(event.note || '').trim() && event.archived !== true).length,
    notesPreview: (() => { const notes = (Array.isArray(o.timeline) ? o.timeline : []).filter(event => event && event.key === 'notes' && String(event.note || '').trim() && event.archived !== true); const last = notes[notes.length - 1]; return last ? String(last.note).trim().slice(0, 140) : ''; })(),
    material: (() => { try { const t = o.materialReadiness; if (!t) return null; return { stage: typeof materialReadinessStageLabel === 'function' ? materialReadinessStageLabel(t.stage, t.stockReserved) : t.stage, eta: t.eta || t.readyDate || '', progress: typeof materialReadinessProgress === 'function' ? materialReadinessProgress(t) : 0, late: !!t.late }; } catch (error) { return null; } })(),
  };
}

function crmShellIntakeGaps(o) {
  try { return typeof orderIntakeGaps === 'function' ? orderIntakeGaps(o).map(String) : []; } catch (error) { return []; }
}

function crmShellWithoutMeasure(o) {
  try { return typeof orderClosedWithoutMeasure === 'function' && orderClosedWithoutMeasure(o) === true; } catch (error) { return false; }
}

function crmShellUser(user) {
  return { id: user.id, name: user.name || '', role: user.role, roleLabel: user.role === 'owner' ? 'Владелец' : user.role === 'installer' ? 'Специалист по установке' : user.role === 'measurer' ? 'Замерщик' : 'Менеджер' };
}

function crmShellDayKey(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
function crmShellMonday(value) {
  const day = new Date(value);
  day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  return day;
}
function crmShellPeriodRange(period, shift, now = new Date()) {
  const offset = Number.isFinite(Number(shift)) ? Math.trunc(Number(shift)) : 0;
  if (period === 'day') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    return { start, end: new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1) };
  }
  if (period === 'month') {
    const start = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    return { start, end: new Date(start.getFullYear(), start.getMonth() + 1, 1) };
  }
  if (period === 'quarter') {
    const start = new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3 + offset * 3, 1);
    return { start, end: new Date(start.getFullYear(), start.getMonth() + 3, 1) };
  }
  if (period === 'year') {
    const start = new Date(now.getFullYear() + offset, 0, 1);
    return { start, end: new Date(start.getFullYear() + 1, 0, 1) };
  }
  const start = crmShellMonday(now);
  start.setDate(start.getDate() + offset * 7);
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  return { start, end };
}
/*
 * One money calculation for «Главная», «Деньги» and «Аналитика» (Owner, 2026-12-25). Before it the same word meant
 * different sums on different screens. The rules: money in is every payment on the day it came; a debt is what
 * orderClientOwes says, as everywhere else in the CRM; payroll is what the
 * «Зарплата» page shows for this week, with what is carried over from earlier weeks.
 */
function crmShellCents(value) { return Math.round((Number(value) || 0) * 100) / 100; }

/** Every payment received, on its own day. A payment without any day is not put into a period by guess. */
function crmShellMoneyIncomeRows(user) {
  const rows = [];
  const at = value => {
    if (!value) return null;
    const bare = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
    const date = bare ? new Date(Number(bare[1]), Number(bare[2]) - 1, Number(bare[3])) : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  };
  crmShellOrders(user).forEach(order => {
    if (['cancelled', 'lost'].includes(order.status) && !(Array.isArray(order.payments) && order.payments.length)) return;
    const payments = (Array.isArray(order.payments) ? order.payments : []).filter(payment => payment && Number(payment.amount));
    const add = (amount, date, method) => rows.push({ orderId: order.id, amount, date, method: method || '' });
    payments.forEach(payment => add(Number(payment.amount), at(payment.date) || at(payment.paidAt) || at(payment.recordedAt) || at(order.paidAt), payment.method));
    // A project marked as paid before the list of payments appeared keeps only the sum.
    const rest = crmShellCents((Number(order.paid) || 0) - payments.reduce((sum, payment) => sum + Number(payment.amount), 0));
    if (rest > 0.5) add(rest, at(order.paidAt) || at(order.stripe && order.stripe.paidAt) || at(order.depositReceivedAt), order.stripe && order.stripe.paidAt ? 'card' : '');
  });
  // Money typed in by hand on the old «Деньги» screen: not tied to a project, not personal, not a transfer.
  try {
    financeAllRows().filter(row => row.type === 'income' && !row.orderId && row.category !== 'transfer' && (row.scope || 'business') === 'business' && row.amount > 0)
      .forEach(row => rows.push({ orderId: '', amount: row.amount, date: at(row.date), method: 'other' }));
  } catch (error) { /* the workspace has no finance journal */ }
  return rows;
}
function crmShellMoneyIncome(rows, start, end) {
  const inside = rows.filter(row => row.date && row.date >= start && row.date < end);
  const methods = new Map();
  inside.forEach(row => {
    const label = row.method === 'other' ? 'Прочее' : row.method ? paymentMethodLabel(row.method) : 'Способ не указан';
    const line = methods.get(label) || { label, total: 0, count: 0 };
    line.total = crmShellCents(line.total + row.amount);
    line.count += 1;
    methods.set(label, line);
  });
  const undated = rows.filter(row => !row.date);
  return {
    total: crmShellCents(inside.reduce((sum, row) => sum + row.amount, 0)),
    count: inside.length,
    methods: [...methods.values()].sort((a, b) => b.total - a.total),
    undated: { count: undated.length, total: crmShellCents(undated.reduce((sum, row) => sum + row.amount, 0)) },
  };
}

/** Keep the full contract register and split it by completion for both financial screens.
 * Never post a receipt, change a contract or infer a reversal from equal manual entries. */
function crmShellMoneyDebt(user) {
  const seen = new Set(), rows = [], review = [];
  for (const order of financialOrders(crmShellOrders(user))) {
    if (!order.id || seen.has(order.id) || ['cancelled','canceled','lost','archived'].includes(order.status)) continue;
    seen.add(order.id);
    const card = crmShellCard(order);
    const done = crmWorkFinished(order);
    const external = user.role === 'owner' && crmShellExternalSaleEvidence(order);
    const paid = crmShellCents(Math.max(Number(orderPaidTotal(order)) || 0, Number(order.paid) || 0));
    const sum = crmShellCents(external ? external.price : card.sum);
    const debt = crmShellCents(external ? Math.max(0,sum-paid) : card.debt);
    const ref = { id:card.id, number:card.number, client:card.client };
    if (user.role === 'owner') {
      const manual = new Set();
      const repeated = (Array.isArray(order.payments) ? order.payments : []).some(p => {
        if (!p || p.method !== 'card' || !p.recordedBy || p.providerChargeId || p.providerPaymentIntentId ||
            p.bankTransactionId || p.stripePaymentIntentId || p.confirmed === false || !(Number(p.amount) > 0)) return false;
        const amount = crmShellCents(p.amount);
        if (manual.has(amount)) return true;
        manual.add(amount);
        return false;
      });
      if (repeated) review.push({...ref,reason:'Равные ручные поступления по карте. Проверить обе операции.'});
      else if (external && Math.abs(sum-card.sum) >= .005) review.push({...ref,reason:'Принятое КП Tint Wiz и расчёт CRM расходятся. Остаток показан по КП.'});
      else if (paid > sum && !orderPaidBeforeCrm(order)) review.push({...ref,reason:'Получено больше суммы в карточке. Проверить договор.'});
    }
    if (!(debt > 0)) continue;
    rows.push({...ref,status:card.status,sum,paid,debt,done,source:external?'Tint Wiz':'CRM',
      doneAt:done ? (order.installationDoneAt || order.actSignedAt || '') : '',installationAt:order.installationAt || ''});
  }
  rows.sort((a,b)=>Number(b.done)-Number(a.done) || b.debt-a.debt);
  const sumOf = (items,key) => crmShellCents(items.reduce((total,row)=>total + row[key],0));
  const closed = rows.filter(row=>row.done), pending = rows.filter(row=>!row.done);
  const balances = {
    finished:{count:closed.length,total:sumOf(closed,'debt')},
    future:{count:pending.length,total:sumOf(pending,'debt'),received:sumOf(pending,'paid'),price:sumOf(pending,'sum')},
    review,
  };
  return {rows,total:sumOf(rows,'debt'),count:rows.length,balances};
}

/** The same people, week and carry-over as the «Зарплата» page the owner opens. */
function crmShellMoneyPayroll() {
  const week = payrollPeriodBounds('week', 0);
  const people = (db.users || []).filter(person => person && person.role !== 'owner' && person.active !== false).map(person => {
    const due = payrollPeriodDue(person.id, week.start, week.end, calcUserPayoutForPeriod(person.id, week.start, week.end).total);
    return { id: person.id, name: person.name || '', role: person.role, accrued: crmShellCents(due.accrued), carry: crmShellCents(due.carry), paid: crmShellCents(due.paid), due: crmShellCents(due.total) };
  }).filter(person => person.accrued || person.carry || person.paid || person.due).sort((a, b) => b.due - a.due);
  return { people, total: crmShellCents(people.reduce((sum, person) => sum + person.due, 0)), start: week.startYmd, end: week.endYmd };
}

function crmShellPeriodOf(user, period, shift) {
  const kind = ['day', 'month', 'quarter', 'year', 'all'].includes(period) ? period : 'week';
  const { start, end } = kind === 'all' ? crmShellWholeRange(crmShellOrders(user)) : crmShellPeriodRange(kind, shift);
  // `end` is the first day after the period; `last` is its last day.
  return { kind, start, end, view: { period: kind, shift: kind === 'all' ? 0 : Math.trunc(Number(shift) || 0), start: crmShellDayKey(start), last: crmShellDayKey(new Date(end.getTime() - 1)), end: crmShellDayKey(end) } };
}

/** Company spending written down in CRM, for the time no bank is connected; `withProjects` false leaves out what a project already counts. */
function crmShellMoneySpentInCrm(start, end, withProjects = true) {
  const groups = new Map();
  try {
    financeAllRows().filter(row => row.type === 'expense' && row.category !== 'transfer').forEach(row => {
      const date = financeDate(row.date);
      if (!row.date || date < start || date >= end || (!withProjects && row.orderId)) return;
      // The owner's own spending is what the owner took, whatever it was for: it does not lower the company's profit.
      const code = row.scope === 'personal' ? 'owner_draw' : row.category || 'other';
      const line = groups.get(code) || { code, label: financeCategoryLabel(code), total: 0, count: 0 };
      line.total = crmShellCents(line.total + row.amount);
      line.count += 1;
      groups.set(code, line);
    });
  } catch (error) { return []; }
  return [...groups.values()].sort((a, b) => b.total - a.total);
}

/** «Деньги»: the bank's own part (accounts, what left them) is added by the server. */
function crmShellMoney(user, request) {
  if (user.role !== 'owner') return { error: 'owner_only' };
  const { start, end, view } = crmShellPeriodOf(user, request.period, request.shift);
  return {
    user: crmShellUser(user),
    period: view,
    debt: crmShellMoneyDebt(user),
    income: crmShellMoneyIncome(crmShellMoneyIncomeRows(user), start, end),
    payroll: crmShellMoneyPayroll(),
    spentInCrm: crmShellMoneySpentInCrm(start, end),
    fixedMonthly: typeof companyFixedMonthlyBurn === 'function' ? crmShellCents(Math.max(0, Number(companyFixedMonthlyBurn()) || 0)) : 0,
  };
}

/** The day a project counts as done work: the CRM's one rule (earningsOrderDoneAt), a planned visit is not done work. */
function crmShellWorkDay(order) {
  const value = earningsOrderDoneAt(order);
  return value ? financeDate(value) : null;
}

/** «Аналитика»: what the company earned in a period, who sold it, what was sold. */
function crmShellAnalytics(user, request) {
  if (user.role !== 'owner') return { error: 'owner_only' };
  const { kind, start, end, view } = crmShellPeriodOf(user, request.period, request.shift);
  const done = crmShellOrders(user).filter(order => {
    const day = crmShellWorkDay(order);
    return day && day >= start && day < end;
  });
  const costs = { film: 0, installers: 0, managers: 0, other: 0 };
  let revenue = 0;
  // The road is counted in the background after a project is made; until then its petrol is 0, and the screen says so.
  let noRoad = 0;
  const managers = new Map();
  const directions = new Map();
  const films = new Map();
  done.forEach(order => {
    const price = Number(orderRevenue(order)) || 0;
    const parts = orderPSS(order);
    revenue += price;
    costs.film += Number(parts.film) || 0;
    costs.installers += (Number(parts.installers) || 0) + (Number(parts.travelCompensation) || 0);
    costs.managers += (Number(parts.manager) || 0) + (Number(parts.measurer) || 0);
    costs.other += (Number(parts.gas) || 0) + (Number(parts.consumables) || 0) + (Number(parts.extraServicesCost) || 0) + (Number(parts.manual) || 0);
    if (Number(db.settings?.pricingDefaults?.gasPerKm) > 0 && !(Number(order.distanceKm) > 0) && order.distanceSource !== 'manual' && !orderExplicitExpense(order, 'gas')) noRoad += 1;
    const manager = getUser(order.managerId);
    const seller = managers.get(order.managerId || '') || { id: order.managerId || '', name: manager ? manager.name || '' : 'Без менеджера', count: 0, sum: 0 };
    seller.count += 1; seller.sum += price; managers.set(order.managerId || '', seller);
    // By the directions of the project's own service lines, as on the board of projects. A discount is shared between them.
    let lines = [];
    try { lines = projectLines(order).map(line => ({ title: projectLineDirectionInfo(line).title || 'Без направления', price: Math.max(0, Number(line.price) || 0) })).filter(line => line.price > 0); } catch (error) { lines = []; }
    const listed = lines.reduce((sum, line) => sum + line.price, 0);
    if (!listed) lines = [{ title: 'Без услуги', price: 1 }];
    const seen = new Set();
    lines.forEach(line => {
      const direction = directions.get(line.title) || { key: line.title, title: line.title, count: 0, sum: 0 };
      if (!seen.has(line.title)) { seen.add(line.title); direction.count += 1; }
      direction.sum += price * line.price / (listed || 1);
      directions.set(line.title, direction);
    });
    measureAllWindows(order).forEach(({ win }) => {
      if (!win || !(windowCatalog(win) || win.filmType)) return;
      let area = 0; let label = '';
      try { area = Number(windowActualAreaSqft(win)) || 0; label = projectCabinetFilmLabel(win); } catch (error) { area = 0; }
      if (area > 0 && label) films.set(label, (films.get(label) || 0) + area);
    });
  });
  // The salaries are not in any project, so they are taken from the payroll calculation for the same days.
  // «Всё» counts them up to today, as the pulse below does: a salary is not owed for days that have not come.
  const now = new Date();
  const payEnd = kind === 'all' ? new Date(Math.min(end.getTime(), new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime())) : end;
  let salaries = 0;
  (db.users || []).filter(person => person && person.active !== false && person.role !== 'owner').forEach(person => {
    try {
      (calcUserPayoutForPeriod(person.id, start, new Date(payEnd.getTime() - 1)).breakdown || [])
        .filter(item => item.kind === 'salary').forEach(item => { salaries += Number(item.amount) || 0; });
    } catch (error) { /* this person's pay is not set up */ }
  });
  const list = map => [...map.values()].map(row => ({ ...row, sum: crmShellCents(row.sum) })).sort((a, b) => b.sum - a.sum);
  let repeat = null;
  try { repeat = repeatClientStats(done, crmShellOrders(user)); } catch (error) { repeat = null; }
  const pulse = crmShellPeriodPulse(user, request.period, request.shift);
  return {
    user: crmShellUser(user),
    period: view,
    projects: done.length,
    noRoad,
    revenue: crmShellCents(revenue),
    costs: { film: crmShellCents(costs.film), installers: crmShellCents(costs.installers), managers: crmShellCents(costs.managers), other: crmShellCents(costs.other), salaries: crmShellCents(salaries) },
    rows: pulse.rows, totals: pulse.totals, directionMargins: pulse.directionMargins, serviceJobs:pulse.serviceJobs,
    managers: list(managers),
    directions: list(directions),
    films: [...films.entries()].map(([label, area]) => ({ label, area: Math.round(area * 10) / 10 })).sort((a, b) => b.area - a.area).slice(0, 12),
    repeat,
    spentInCrm: crmShellMoneySpentInCrm(start, end, false),
    fixedPulse: crmShellFixedPulse(user),
    leadLinks: crmShellLeadLinks(user).links,
  };
}

/** What cannot wait: money for finished work, today's installs, proposals the client has not answered. */
function crmShellUrgentToday(user, debt) {
  const today = crmShellDayKey(new Date());
  const days = value => { const at = new Date(value).getTime(); return Number.isFinite(at) ? Math.floor((Date.now() - at) / 864e5) : null; };
  // Only work just finished. A closed project, or one brought over from TintWiz with no payment written in the CRM,
  // stays in the list of debts to be checked; the main screen does not tell anyone to remind that client.
  const fresh = row => {
    const order = getOrder(row.id);
    return !!order && ['installation_done', 'act_signed', 'payment_received'].includes(order.status)
      && !(order._importSource === 'wiz' && !(Array.isArray(order.payments) ? order.payments : []).some(payment => payment && Number(payment.amount)));
  };
  const rows = debt.rows.filter(fresh).slice(0, 4)
    .map(row => ({ kind: 'debt', id: row.id, number: row.number, client: row.client, amount: row.debt, days: row.doneAt ? days(row.doneAt) : null }));
  const orders = crmShellOrders(user);
  const client = order => (getClient(order.clientId) || {}).name || 'Клиент';
  orders.filter(order => order.installationAt && !order.installationDoneAt && crmShellDayKey(order.installationAt) === today && !['cancelled', 'lost', 'completed', 'review_received'].includes(order.status))
    .sort((a, b) => new Date(a.installationAt) - new Date(b.installationAt))
    .forEach(order => rows.push({ kind: 'install', id: order.id, number: order.number || '', client: client(order), at: order.installationAt,
      crew: (order.installerIds || []).map(id => (getUser(id) || {}).name).filter(Boolean) }));
  const sentAt = order => order.proposalSentAt || (Array.isArray(order.premiumProposals) ? order.premiumProposals : []).map(item => item && item.sentAt).filter(Boolean).sort()[0] || '';
  const waiting = orders.filter(order => order.status === 'proposal_sent').map(order => ({ order, days: sentAt(order) ? days(sentAt(order)) : null }))
    .filter(row => row.days !== null && row.days >= 3).sort((a, b) => a.days - b.days);
  waiting.slice(0, 3).forEach(row => rows.push({ kind: 'proposal', id: row.order.id, number: row.order.number || '', client: client(row.order), amount: crmShellCents(orderKanbanRevenue(row.order)), days: row.days }));
  return { rows, proposalsWaiting: waiting.length };
}

/** Owner report: КП sent and still unanswered after the follow-up window. Touches stay empty for later phone/SMS/email matching. */
function crmShellMissedKp(user) {
  const days = value => { const at = new Date(value).getTime(); return Number.isFinite(at) ? Math.floor((Date.now() - at) / 864e5) : null; };
  const sentAt = order => order.proposalSentAt || (Array.isArray(order.premiumProposals) ? order.premiumProposals : []).map(item => item && item.sentAt).filter(Boolean).sort()[0] || '';
  return crmShellOrders(user)
    .filter(order => order.status === 'proposal_sent')
    .map(order => {
      const waited = sentAt(order) ? days(sentAt(order)) : null;
      const client = getClient(order.clientId) || {};
      const manager = getUser(order.managerId) || {};
      return {
        kind: 'proposal',
        id: order.id,
        href: '/crm/projects/' + encodeURIComponent(order.id) + '?returnTo=' + encodeURIComponent('/crm'),
        manager: manager.name || 'Без менеджера',
        client: client.name || 'Клиент',
        sum: crmShellCents(orderKanbanRevenue(order)),
        days: waited,
        reason: 'КП без ответа',
        phone: client.phone || null,
        email: client.email || null,
        touches: [],
      };
    })
    .filter(row => row.days !== null && row.days >= 3)
    .sort((a, b) => b.days - a.days)
    .slice(0, 12);
}

/** «Всё»: from the first payment, installation or payroll day the CRM knows to the last one, today included. */
function crmShellWholeRange(orders, now = new Date()) {
  let first = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let last = first;
  // A salary runs before the first project is paid: the pay starts where «Зарплата» starts it.
  const paySince = typeof payrollCarryStart === 'function' ? payrollCarryStart() : null;
  if (paySince && paySince < first) first = paySince;
  orders.forEach(order => {
    [order.paidAt, order.installationDoneAt || order.installationAt].forEach(value => {
      const at = value ? new Date(value) : null;
      if (!at || Number.isNaN(at.getTime()) || at.getFullYear() < 2000) return;
      if (at < first) first = at;
      if (at > last) last = at;
    });
  });
  return {
    start: new Date(first.getFullYear(), first.getMonth(), first.getDate()),
    end: new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1),
  };
}
/** One pass over orders and one payroll calculation per person. Uses the CRM's current economics. */
/** One whole-project contribution. A mixed or unclassified project stays separate
 * until costs are explicitly split; never duplicate its PSS across directions. */
function crmShellProfitDirection(order) {
  let info = [];
  try { info = projectLines(order).filter(line => Number(line.price) > 0).map(line => projectLineDirectionInfo(line)); } catch (_) {}
  const unique = new Map(info.map(item => [item.key, item]));
  if (unique.size > 1) return {key:'mixed',title:'Смешанные проекты — сверить'};
  if (unique.size !== 1) return {key:'unknown',title:'Без направления — сверить'};
  const item = [...unique.values()][0];
  return {key:item.key || 'unknown',title:item.title || 'Без направления — сверить'};
}
/** A bad date must not become today's date via financeDate's older journal fallback. */
function crmShellEvidenceDate(value) {
  if (!value || typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return null;
  const date = financeDate(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(value) && crmShellDayKey(date) !== value) return null;
  return date;
}
/** Read-only evidence for the owner's sale cohort. Never date sales from createdAt, recordedAt or a scheduled visit. */
function crmShellFirstDeposit(order, price) {
  const validDate = crmShellEvidenceDate;
  const payments = (Array.isArray(order.payments) ? order.payments : []).filter(p => p && Number(p.amount) > 0 && p.confirmed !== false && !['pending','failed','refunded','cancelled'].includes(p.status));
  const paid = crmShellCents(Math.max(Number(order.paid) || 0, Number(orderPaidTotal(order)) || 0));
  if (paid <= 0 || !payments.length && !(Number(order.paid) > 0) && order.stripe?.paid !== true) return { state: 'none', paid: 0 };
  const waived = order.paymentTerms === 'after_completion' || (order.timeline || []).some(e => e && e.key === 'deposit_waived');
  const dated = payments.filter(p => !p.legacyPaid && validDate(p.date)).sort((a,b) => validDate(a.date) - validDate(b.date));
  const explicit = dated.filter(p => { const note = String(p.note || p.kind || p.type || ''); return /(?:аванс|депозит|предоплат|deposit)/i.test(note) && !/(?:без аванса|не аванс|не депозит|not a deposit|final payment|остаток|окончательн)/i.test(note); });
  if (waived) return { state: 'notDeposit', paid };
  // The actual first partial receipt precedes any later deposit-mark timestamp. Legacy imports can set depositReceivedAt on the import day.
  const first = dated[0];
  const unknownEarlier = payments.some(p => p.legacyPaid || !validDate(p.date));
  // An imported full receipt can be smaller than a subsequently corrected
  // contract price. A stale deposit flag must not turn that receipt into a
  // first advance or the difference into a verified carryover debt.
  const finalReceipt = /(?:полная оплата|полностью оплачен|окончательн|full payment|paid in full|final payment)/i;
  if (first && payments.length === 1 && Number(first.amount) < price - 0.01 && (order.depositReceived === true || explicit.includes(first)) &&
      (finalReceipt.test(String(first.note || first.kind || first.type || '')) ||
        (order.timeline || []).some(e => e && e.key === 'payment_received' &&
          validDate(e.at) && crmShellDayKey(validDate(e.at)) === crmShellDayKey(validDate(first.date)) &&
          finalReceipt.test(String(e.note || ''))))) {
    return { state: 'review', paid, reason: 'Историческая полная оплата противоречит отметке аванса; договор и поступления требуют сверки' };
  }
  if (!unknownEarlier && first && (explicit.includes(first) || (order.depositReceived === true && Number(first.amount) < price - 0.01))) {
    return { state: 'dated', date: validDate(first.date), amount: crmShellCents(first.amount), paid };
  }
  // Stripe's own recorded paid timestamp is receipt evidence, not a payment link or a pending deposit.
  if (!payments.length && order.stripe?.paid === true && validDate(order.stripe.paidAt) && Number(order.stripe.amount) > 0 && Number(order.stripe.amount) < price - 0.01 && order.depositReceived === true) {
    return { state: 'dated', date: validDate(order.stripe.paidAt), amount: crmShellCents(order.stripe.amount), paid };
  }
  if (!unknownEarlier && first && Number(first.amount) >= price - 0.01 && !explicit.includes(first)) return { state: 'notDeposit', paid };
  return { state: 'review', paid };
}
/** External approval is evidence, not the canonical CRM proposal. The owner gets an explicit
 * reconciliation warning, not another price source. Require the exact confirmed deposit
 * row written with the evidence. Canonical price/debt and all operational states remain unchanged. */
function crmShellExternalSaleEvidence(order) {
  const source = order.historicalExternalDepositEvidence;
  if (!source || source.source !== 'tintwiz' || source.kind !== 'approved_external_proposal' ||
      source.status !== 'approved' || source.operationalHold !== true || order.proposalAcceptedAt ||
      order.kpOnline?.signedAt || !['new','consultation_scheduled','consultation_done','measurement_scheduled','measurement_done','proposal_sent'].includes(order.status)) return null;
  const price = crmShellCents(source.approvedTotal), deposit = crmShellCents(source.depositAmount);
  if (!(price > deposit && deposit > 0) || !source.providerChargeId || !source.tintwizProposalId) return null;
  const payments = (order.payments || []).filter(p=>p && p.kind === 'deposit' && p.confirmed === true &&
    p.providerChargeId === source.providerChargeId && p.tintwizProposalId === source.tintwizProposalId && crmShellCents(p.amount) === deposit);
  return payments.length === 1 ? {price,deposit} : null;
}
/** Owner-only projection. One project id, canonical revenue/debt, and clear event dates.
 * Sales are attributed to the first received deposit. Completed-in-period is the intersection of the sale cohort and actual work date.
 * Open/partially done/debt reflect today's state of the selected sale cohort; historical snapshots are not invented.
 */
function crmShellSalesLifecycle(user, orders, start, end) {
  if (user.role !== 'owner') return null;
  const groups = { sold: [], completed: [], notStarted: [], inProgress: [], completedUnpaid: [], completedOutsidePeriod: [], review: [], depositReview: [], fullOnly: [], carryoverNotStarted: [], carryoverInProgress: [], carryoverCompletedUnpaid: [], activePaidReview: [], currentNotStarted: [], currentInProgress: [], currentCompletedUnpaid: [] };
  const inPeriod = date => date && date >= start && date < end;
  const actualDate = crmShellEvidenceDate;
  const closed = new Set(['installation_done','act_signed','payment_received','completed','review_received']);
  const seen = new Set();
  for (const order of financialOrders(orders)) {
    if (!order || !order.id || seen.has(order.id) || ['cancelled','canceled','lost','archived'].includes(order.status)) continue;
    seen.add(order.id);
    if (!(Number(order.paid) > 0 || (order.payments || []).some(p=>Number(p?.amount)>0))) continue;
    const external = crmShellExternalSaleEvidence(order);
    const price = crmShellCents(Math.max(0, Number(orderRevenue(order)) || 0));
    const evidence = crmShellFirstDeposit(order, price);
    if (evidence.state === 'none') continue;
    const client = getClient(order.clientId) || {};
    const paid = evidence.paid;
    const doneDate = actualDate(order.installationDoneAt) || actualDate(order.actSignedAt);
    const isClosed = closed.has(order.status);
    const remaining = crmShellCents(orderDebt(order));
    const row = { id: order.id, number: order.number || '', client: client.name || 'Клиент', price, paid, remaining, deposit: evidence.amount ?? null, depositDay: evidence.date ? crmShellDayKey(evidence.date) : null, completedDay: isClosed && doneDate ? crmShellDayKey(doneDate) : null, reason: '' };
    // Historical actual work is evidence of progress, not a scheduled appointment or a note.
    const working = order.status === 'installation_in_progress' || order.status === 'installation_started' || !!order.installationStartedAt || Object.values(order.serviceProgress || {}).some(p => p && ['in_progress','done'].includes(p.status)) || (order.historicalWorkVisits || []).some(v => v && ['electric','film','install'].includes(v.kind) && actualDate(v.date) && actualDate(v.date) <= new Date());
    // The selected period filters sales; the current paid work queue is one roster, independent of it.
    // A verified external contract is explicitly labelled evidence and never changes CRM pricing or operational readiness.
    const currentPrice = external ? external.price : price;
    const currentRemaining = external ? crmShellCents(Math.max(0, external.price-paid)) : remaining;
    const currentRow = {...row, price: currentPrice, remaining: currentRemaining, reason: external ? 'Подтверждённый внешний договор TintWiz; внутреннее КП требует сверки.' : row.reason};
    const verifiedCurrent = evidence.state === 'dated' && evidence.date <= new Date() && currentPrice > 0;
    if (verifiedCurrent) {
      if (isClosed && doneDate && currentRemaining > 0.01) groups.currentCompletedUnpaid.push(currentRow);
      else if (!isClosed && !doneDate) (working ? groups.currentInProgress : groups.currentNotStarted).push(currentRow);
    }
    if (evidence.state !== 'dated' || price <= 0) {
      const dates = (order.payments || []).map(p => actualDate(p?.date)).filter(Boolean).sort((a,b) => a-b);
      const date = dates[0] || actualDate(order.paidAt);
      if (evidence.state === 'review' || evidence.state === 'dated' && price <= 0) {
        const reason = evidence.reason || (price <= 0 ? 'Сумма договора не подтверждена' : 'Не подтверждена дата первого аванса');
        if (!date || inPeriod(date) || dates.some(inPeriod) || inPeriod(evidence.date)) groups.depositReview.push({...row, reason});
        // Already-accounted money with an unresolved first deposit must remain visible
        // on the current work list, even if its recorded receipt falls in another month.
        // It never enters verified sales, carryover or their totals. Closed historical
        // orders without remaining debt are not current operational exceptions.
        if (!verifiedCurrent && paid > 0 && (!isClosed || remaining > 0.01) && (!date || date <= new Date())) groups.activePaidReview.push({...row, reason});
      } else if (evidence.state === 'notDeposit' && inPeriod(date)) groups.fullOnly.push({...row, reason: 'Оплата без выделенного аванса'});
      continue;
    }
    // A verified outside receipt must retain its warning in the carryover row too,
    // while only the selected deposit cohort belongs to the period review count.
    if (external) row.reason = 'Внешнее КП TintWiz $'+external.price.toFixed(2)+'; остаток $'+crmShellCents(Math.max(0,external.price-paid)).toFixed(2)+'. Сумма и остаток CRM не сверены с договором; требуется проверка состава и цены.';
    // Prior sales remain visible as a separate current working backlog, never
    // counted again as sales of the selected period. Future sales are excluded.
    if (!inPeriod(evidence.date)) {
      if (evidence.date < start) {
        if (isClosed && doneDate && remaining > 0.01) groups.carryoverCompletedUnpaid.push(row);
        else if (!isClosed && !doneDate) (working ? groups.carryoverInProgress : groups.carryoverNotStarted).push(row);
      }
      continue;
    }
    if (external) groups.review.push(row);
    groups.sold.push(row);
    if (isClosed && doneDate) {
      if (inPeriod(doneDate)) groups.completed.push(row);
      else groups.completedOutsidePeriod.push(row);
      if (remaining > 0.01) groups.completedUnpaid.push(row);
      else if (paid < price - 0.01) groups.review.push({...row, reason: 'Историческая отметка оплаты не совпадает с учтёнными поступлениями'});
    } else if (isClosed || doneDate) {
      groups.review.push({...row, reason: 'Статус и дата завершения требуют сверки'});
    } else {
      // Appointment is not work. Only marked work/service progress is evidence of having started.
      (working ? groups.inProgress : groups.notStarted).push(row);
    }
  }
  return Object.fromEntries(Object.entries(groups).map(([key, rows]) => [key, {
    count: rows.length, value: crmShellCents(rows.reduce((sum,r)=>sum+r.price,0)),
    received: crmShellCents(rows.reduce((sum,r)=>sum+r.paid,0)),
    deposits: crmShellCents(rows.reduce((sum,r)=>sum+(r.deposit || 0),0)),
    remaining: crmShellCents(rows.reduce((sum,r)=>sum+r.remaining,0)),
    rows: rows.sort((a,b)=>String(a.depositDay || a.completedDay || '').localeCompare(String(b.depositDay || b.completedDay || '')) || a.number.localeCompare(b.number))
  }]));
}

function crmShellPeriodPulse(user, period, shift) {
  const kind = ['day', 'month', 'quarter', 'year', 'all'].includes(period) ? period : 'week';
  const orders = crmShellOrders(user);
  const { start, end } = kind === 'all' ? crmShellWholeRange(orders) : crmShellPeriodRange(kind, shift);
  // A salary is not owed for days that have not come: «Всё» counts pay up to today, whatever is planned after it.
  const today = new Date();
  const payEnd = kind === 'all' ? new Date(Math.min(end.getTime(), new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1).getTime())) : end;
  const buckets = new Map();
  const directionMargins = new Map();
  const serviceJobs = [];
  const bucketKey = date => {
    if (kind === 'day' || kind === 'week') return crmShellDayKey(date);
    if (kind === 'all') return String(date.getFullYear());
    if (kind === 'month') return crmShellDayKey(crmShellMonday(date));
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  };
  const ensure = key => {
    if (!buckets.has(key)) buckets.set(key, { key, revenue: 0, received: 0, installs: 0, works: 0, payroll: 0, costs: 0, net: 0, advertisingAllocated: 0, advertisingCash: 0, projectFilm: 0, projectInstallers: 0, projectManager: 0, projectOtherDirect: 0 });
    return buckets.get(key);
  };
  if (kind === 'day') {
    ensure(crmShellDayKey(start));
  } else if (kind === 'all') {
    for (let year = start.getFullYear(); year <= end.getFullYear() && new Date(year, 0, 1) < end; year += 1) ensure(String(year));
  } else if (kind === 'week') {
    for (let i = 0; i < 7; i += 1) {
      const day = new Date(start); day.setDate(start.getDate() + i);
      ensure(crmShellDayKey(day));
    }
  } else if (kind === 'month') {
    const cursor = crmShellMonday(start);
    while (cursor < end) {
      ensure(crmShellDayKey(cursor));
      cursor.setDate(cursor.getDate() + 7);
    }
  } else {
    const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
    while (cursor < end) {
      ensure(`${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`);
      cursor.setMonth(cursor.getMonth() + 1);
    }
  }
  orders.forEach(order => {
    const at = earningsOrderDoneAt(order);
    if (!at) return;
    const done = financeDate(at);
    if (done >= start && done < end) {
      const bucket = ensure(bucketKey(done));
      const revenue = Number(orderRevenue(order)) || 0;
      const pss = orderPSS(order);
      const costs = Number(pss.total) || 0;
      bucket.advertisingAllocated += Number(pss.marketing) || 0;
      bucket.projectFilm += Number(pss.film) || 0;
      bucket.projectInstallers += Number(pss.installers) || 0;
      bucket.projectManager += Number(pss.manager) || 0;
      const otherDirect = costs - (Number(pss.marketing) || 0) - (Number(pss.film) || 0) - (Number(pss.installers) || 0) - (Number(pss.manager) || 0);
      bucket.projectOtherDirect += otherDirect;
      if (user.role === 'owner') {
        const direction = crmShellProfitDirection(order);
        const part = directionMargins.get(direction.key) || { ...direction, count:0, revenue:0, film:0, installers:0, manager:0, otherDirect:0, incomplete:0 };
        part.count++;
        part.revenue += revenue;
        part.film += Number(pss.film) || 0;
        part.installers += Number(pss.installers) || 0;
        part.manager += Number(pss.manager) || 0;
        part.otherDirect += otherDirect;
        if (direction.key === 'mixed' || direction.key === 'unknown' || !(orderActualAreaSqft(order) > 0) || !measureAllWindows(order).some(({win}) => win && (windowCatalog(win) || win.filmType))) part.incomplete++;
        directionMargins.set(direction.key,part);
        const names = [...new Set(projectLines(order).filter(line=>Number(line.price)>0).map(line=>line.name).filter(Boolean))];
        serviceJobs.push({id:order.id, number:order.number || '', day:crmShellDayKey(done), direction:direction.title,
          service:names.length === 1 ? names[0] : names.length ? 'Комплекс услуг' : 'Без услуги',
          revenue:crmShellCents(revenue), direct:crmShellCents(costs - (Number(pss.marketing)||0)),
          manager:crmShellCents(pss.manager), gross:crmShellCents(revenue - costs + (Number(pss.marketing)||0))});
      }
      bucket.installs += order.installationDoneAt ? 1 : 0;
      // Every job the sum beside it holds, one closed by the signed act included.
      bucket.works += 1;
      bucket.revenue += revenue;
      bucket.costs += costs;
      bucket.net += revenue - costs;
    }
  });
  // Money in: every payment on its own day, the same rows «Деньги» adds up. The company's money is the owner's alone.
  const paidProjects = new Map();
  if (user.role === 'owner') crmShellMoneyIncomeRows(user).forEach(row => {
    if (!row.date || row.date < start || row.date >= end) return;
    ensure(bucketKey(row.date)).received += row.amount;
    // Manual receipts have no project and cannot turn a lead into a paying client.
    if (row.orderId) paidProjects.set(row.orderId, (paidProjects.get(row.orderId) || 0) + Math.round(row.amount * 100));
  });
  const inPeriod = value => {
    if (!value) return false;
    const at = calendarEventInstant(value);
    return !!at && at >= start && at < end;
  };
  const conversion = { measured: 0, proposed: 0, paid: 0, paidSum: 0 };
  if (user.role === 'owner') orders.forEach(order => {
    if (order.archived || order.archivedAt) return;
    if (inPeriod(projectMeasuredOn(order))) conversion.measured++;
    if (inPeriod(order.proposalSentAt)) conversion.proposed++;
    const cents = paidProjects.get(order.id);
    if (cents > 0) { conversion.paid++; conversion.paidSum += cents; }
  });
  conversion.paidSum /= 100;
  // Only actual business advertising entered in the money journal, not the project allocation.
  if (user.role === "owner") financeManualRows().forEach(row => {
    if (row.type !== "expense" || row.scope === "personal" || row.category !== "marketing") return;
    const date = financeDate(row.date);
    if (row.date && date >= start && date < end) ensure(bucketKey(date)).advertisingCash += Number(row.amount) || 0;
  });
  let payrollTotal = 0;
  (db.users || []).filter(person => person && person.active !== false && person.role !== 'owner').forEach(person => {
    try {
      const calc = typeof calcUserPayoutForPeriod === 'function' ? calcUserPayoutForPeriod(person.id, start, new Date(payEnd.getTime() - 1)) : { total: 0, breakdown: [] };
      (calc.breakdown || []).forEach(item => {
        const amount = Number(item.amount) || 0;
        if (!amount) return;
        if (!item.date) {
          const keys = [...buckets.keys()];
          if (!keys.length) return;
          const share = amount / keys.length;
          keys.forEach(key => { buckets.get(key).payroll += share; });
          return;
        }
        const at = new Date(item.date);
        if (at < start || at >= end) return;
        ensure(bucketKey(at)).payroll += amount;
      });
      payrollTotal += Number(calc.total) || 0;
    } catch (error) { /* payroll stays at the rows already counted */ }
  });
  const rows = [...buckets.values()].sort((a, b) => a.key.localeCompare(b.key)).map(row => ({
    ...row,
    revenue: Math.round(row.revenue * 100) / 100,
    received: Math.round(row.received * 100) / 100,
    payroll: Math.round(row.payroll * 100) / 100,
    costs: Math.round(row.costs * 100) / 100,
    advertisingAllocated: crmShellCents(row.advertisingAllocated),
    advertisingCash: crmShellCents(row.advertisingCash),
    projectFilm: crmShellCents(row.projectFilm),
    projectInstallers: crmShellCents(row.projectInstallers),
    projectManager: crmShellCents(row.projectManager),
    projectOtherDirect: crmShellCents(row.projectOtherDirect),
    net: Math.round(row.net * 100) / 100,
    marginPct: row.revenue > 0 ? Math.round((row.net / row.revenue) * 1000) / 10 : 0,
    label: kind === 'all' ? row.key : kind === 'day' || kind === 'week'
      ? new Date(`${row.key}T12:00:00`).toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric' })
      : kind === 'month'
        ? `нед. ${row.key.slice(8)}`
        : new Date(`${row.key}-01T12:00:00`).toLocaleDateString('ru-RU', { month: 'short' }),
  }));
  // Round after summing the unrounded buckets, as in companyPeriodEarnings.
  const totals = [...buckets.values()].reduce((sum, row) => ({
    revenue: sum.revenue + row.revenue,
    received: sum.received + row.received,
    installs: sum.installs + row.installs,
    works: sum.works + row.works,
    payroll: sum.payroll + row.payroll,
    costs: sum.costs + row.costs,
    net: sum.net + row.net,
  }), { revenue: 0, received: 0, installs: 0, works: 0, payroll: 0, costs: 0, net: 0 });
  totals.payrollToPay = Math.round(payrollTotal * 100) / 100;
  totals.marginPct = totals.revenue > 0 ? Math.round((totals.net / totals.revenue) * 1000) / 10 : 0;
  totals.revenue = Math.round(totals.revenue * 100) / 100;
  totals.received = Math.round(totals.received * 100) / 100;
  totals.costs = Math.round(totals.costs * 100) / 100;
  totals.net = Math.round(totals.net * 100) / 100;
  return {
    period: kind,
    shift: Number(shift) || 0,
    start: crmShellDayKey(start),
    end: crmShellDayKey(new Date(end.getTime() - 1)),
    weekStarts: 'monday',
    timeZone: 'America/Los_Angeles',
    rows,
    totals,
    ...(user.role === 'owner' ? { conversion, serviceJobs } : {}),
    salesLifecycle: crmShellSalesLifecycle(user, orders, start, end),
    directionMargins: [...directionMargins.values()].map(part => {
      const direct = part.film + part.installers + part.manager + part.otherDirect;
      const gross = part.revenue - direct;
      return { ...part, revenue:crmShellCents(part.revenue), film:crmShellCents(part.film), installers:crmShellCents(part.installers), manager:crmShellCents(part.manager), otherDirect:crmShellCents(part.otherDirect), direct:crmShellCents(direct), gross:crmShellCents(gross), marginPct:part.revenue>0?Math.round(gross/part.revenue*1000)/10:null };
    }).sort((a,b)=>b.revenue-a.revenue),
  };
}

function crmShellFixedPulse(user) {
  if (user.role !== 'owner' || db.settings?.automations?.fixedCosts !== true) return null;
  const monthly = typeof companyFixedMonthlyBurn === 'function' ? Math.max(0, Number(companyFixedMonthlyBurn()) || 0) : 0;
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  let contribution = 0;
  let revenue = 0;
  crmShellOrders(user).forEach(order => {
    const done = earningsOrderDoneAt(order);
    if (!done) return;
    const at = financeDate(done);
    if (!(at >= start && at < end)) return;
    const price = Number(typeof orderRevenue === 'function' ? orderRevenue(order) : 0) || 0;
    let costs = 0;
    try { costs = Number(typeof orderPSS === 'function' ? orderPSS(order).total : 0) || 0; } catch (error) { costs = 0; }
    revenue += price;
    contribution += price - costs;
  });
  const covered = Math.max(0, contribution);
  const pct = monthly > 0 ? Math.min(100, Math.round((covered / monthly) * 1000) / 10) : 100;
  const beforeTax = contribution - monthly;
  const tax = beforeTax > 0 ? beforeTax * 0.25 : 0;
  return {
    monthly: Math.round(monthly * 100) / 100,
    contribution: Math.round(contribution * 100) / 100,
    revenue: Math.round(revenue * 100) / 100,
    covered: Math.round(covered * 100) / 100,
    pct,
    reached: monthly <= 0 || covered >= monthly,
    above: Math.round(Math.max(0, covered - monthly) * 100) / 100,
    beforeTax: Math.round(beforeTax * 100) / 100,
    tax: Math.round(tax * 100) / 100,
    net: Math.round((beforeTax - tax) * 100) / 100,
  };
}

/** Main screen: the owner board's own model plus what needs attention first. */
function crmShellOverview(user, request) {
  const board = ownerBoardModel(user);
  // In work = standing in a funnel stage before «Закрыто»; a status the funnel does not know is not work in progress.
  const open = ORDER_KANBAN_FUNNEL.filter(stage => stage.id !== 'done').flatMap(stage => stage.statuses);
  const active = crmShellOrders(user).filter(order => open.includes(order.status));
  const time = value => { const at = value ? new Date(value).getTime() : NaN; return Number.isFinite(at) ? at : Infinity; };
  const attention = active.map(order => ({ order, card: crmShellCard(order) }))
    .sort((a, b) => Number(!!b.card.urgency) - Number(!!a.card.urgency) || time(a.card.installationAt) - time(b.card.installationAt))
    .slice(0, 8)
    .map(row => {
      const manager = getUser(row.order.managerId) || {};
      let marginPct = null;
      if (user.role === 'owner') {
        try {
          const econ = quickEntryEconomics(row.order);
          if (econ && Number(econ.revenue) > 0 && Number.isFinite(Number(econ.marginPct))) marginPct = Math.round(Number(econ.marginPct) * 100);
        } catch (error) { marginPct = null; }
      }
      return Object.assign({}, row.card, { manager: manager.name || '', managerId: row.order.managerId || '', marginPct });
    });
  const now = Date.now();
  const installs = active.filter(order => order.installationAt && time(order.installationAt) >= now - 12 * 36e5 && time(order.installationAt) <= now + 7 * 864e5)
    .sort((a, b) => time(a.installationAt) - time(b.installationAt)).slice(0, 24)
    .map(order => {
      const client = getClient(order.clientId) || {};
      return { id: order.id, number: order.number || '', client: client.name || 'Клиент', at: order.installationAt,
        address: crmShellAddress(order, client),
        crew: (order.installerIds || []).map(id => (getUser(id) || {}).name).filter(Boolean) };
    });
  // Owner, 2026-12-07: «зелёная чёрточка на пол-экрана… замени на что-нибудь полезное». Instead of the chart of
  // paid weeks (one payment in a month is one bar across the whole card) the main screen names who still
  // owes money (orderClientOwes: they agreed or already paid a part): finished installs first, then the largest debt.
  const debt = crmShellMoneyDebt(user);
  const owed = debt.rows.slice(0, 6);
  const payrollBreakdown = user.role === 'owner' ? crmShellMoneyPayroll() : null;
  let ownerDesk = null;
  if (user.role === 'owner') {
    let stockValue = null;
    try {
      const summary = inventorySummary();
      const supplies = typeof ensureSupplies === 'function' ? ensureSupplies() : [];
      stockValue = Object.values(summary || {}).reduce((sum, row) => sum + (Number(row && row.value) || 0), 0)
        + supplies.reduce((sum, row) => sum + (Number(row.qty) || 0) * (Number(row.costPerUnit) || 0), 0);
    } catch (error) { stockValue = null; }
    let team = null;
    try { team = (db.users || []).filter((person) => person && ['owner', 'manager', 'measurer', 'installer'].includes(person.role)).length; } catch (error) { team = null; }
    const margins = attention.map((row) => row.marginPct).filter((value) => typeof value === 'number');
    ownerDesk = { stockValue, team, marginPct: margins.length ? Math.round(margins.reduce((sum, value) => sum + value, 0) / margins.length) : null };
  }
  return {
    owed, owedTotal: debt.total, owedCount: debt.count, balances: debt.balances, ownerDesk,
    user: crmShellUser(user),
    activeCount: board.activeCount, activeRevenue: board.activeRevenue, activePaid: board.activePaid, awaiting: board.awaiting,
    reachedCount: board.reachedCount, lineTotal: board.lineTotal, lineDone: board.lineDone,
    paidPct: board.paidPct, reachedPct: board.reachedPct, linePct: board.linePct, awaitingPct: board.awaitingPct,
    directions: board.directionRows,
    funnel: board.columns.map(column => ({ id: column.id, title: column.title, color: column.color, count: column.count, sum: column.sum })),
    month: { revenue: board.month.revenue, paid: board.month.paid, created: board.month.created, clients: board.month.clients,
      bars: board.month.bars.map(bar => ({ label: bar.label, value: bar.value })) },
    attention, installs,
    periodPulse: user.role === 'owner' ? crmShellPeriodPulse(user, request?.period, request?.shift) : null,
    missedKp: user.role === 'owner' ? crmShellMissedKp(user) : [],
    fixedPulse: crmShellFixedPulse(user),
    urgent: crmShellUrgentToday(user, debt),
    // The owner's four figures come from the same calculation as «Деньги»; the server adds the bank balance.
    payrollDue: payrollBreakdown?.total ?? null, payrollBreakdown,
  };
}

/** Projects funnel: the CRM kanban's own columns and statuses. */
function crmShellProjects(user) {
  // A draft stays off the board until it has a visit. A scheduled visit is a real project and must be on the kanban.
  const orders = visibleOrdersForUser(user).filter(order => !order?.quickEntryDraft || order?.quickProjectImportedCompleted === true || order.consultationAt || order.measurementAt || order.installationAt);
  const recent = order => new Date(order.paidAt || order.actSignedAt || order.installationAt || order.createdAt || 0).getTime() || 0;
  const known = new Set(ORDER_KANBAN_FUNNEL.flatMap(stage => stage.statuses));
  const columns = ORDER_KANBAN_FUNNEL.map(stage => {
    const items = orders.filter(order => stage.statuses.includes(order.status) || (stage.id === 'lead' && !known.has(order.status) && (order.consultationAt || order.measurementAt || order.installationAt)));
    const closed = stage.id === 'done';
    // Owner, 2026-12-18: «проекты… должны быть то, что мы последние добавили» — an open stage shows the project
    // added last on top (one made from a lead too); the closed stage keeps the last finished on top.
    const shown = closed ? [...items].sort((a, b) => recent(b) - recent(a)) : [...items].sort(crmNewestFirst);
    const cards = shown.map(order => {
        const card = crmShellCard(order);
        const directions = crmShellMarkerDirections(order);
        const markers = {markerDirections:directions, markerWorkKinds:crmShellMarkerWorkKinds(order)};
        if (user.role !== 'owner') return {...card,...markers};
        const external = crmShellExternalSaleEvidence(order);
        if (external) {
          card.sum = external.price;
          card.paid = crmShellCents(Math.max(orderPaidTotal(order) || 0,Number(order.paid)||0));
          card.debt = crmShellCents(Math.max(0,external.price-card.paid));
          card.externalReview = true;
          card.next = "Сверить принятое КП и услугу";
        }
        // Pre-tax contribution margin, the same direct costs the project economics already count.
        let marginPct = null;
        try {
          const margin = typeof projectNetMargin === 'function' ? projectNetMargin(order) : null;
          if (margin && Number(margin.price) > 0) marginPct = Math.round(((Number(margin.price) - Number(margin.directCosts)) / Number(margin.price)) * 1000) / 10;
        } catch (error) { marginPct = null; }
        return Object.assign({}, card, { marginPct:external ? null : marginPct, ...markers });
      });
    return {id:stage.id, title:stage.title, color:stage.color, count:items.length,
      sum:cards.reduce((sum,card)=>sum+card.sum,0), hidden:items.length-shown.length, cards};
  });
  // The list sets a client's tags itself, so it gets the shared list of tags (id, name, colour).
  let tagList = [];
  try { tagList = projectTagDictionary().map(tag => ({ id: String(tag.id), label: String(tag.label || ''), color: String(tag.color || '') })); } catch (error) { tagList = []; }
  // Owner, 2026-12-17: orders closed without a measurement: how many, for how much, and the conversion.
  let withoutMeasure = null;
  try { withoutMeasure = typeof closedWithoutMeasureStats === 'function' ? closedWithoutMeasureStats(crmShellOrders(user)) : null; } catch (error) { withoutMeasure = null; }
  return { user: crmShellUser(user), columns, tagList, withoutMeasure };
}

/** One project: the working card's stages, next step, services and the tour data. */
function crmShellProject(user, projectId) {
  const o = crmShellOrders(user).find(order => order.id === projectId) || visibleOrdersForUser(user).find(order => order.id === projectId);
  if (!o) return { user: crmShellUser(user), project: null };
  const client = getClient(o.clientId) || {};
  const canSeeMoney = orderUserCanSeeMoney(o, user);
  const model = projectCabinetModel(o, client, user, { canSeeMoney });
  const windows = model.windows.map(item => ({
    key: `${item.room.id || ''}|${item.win.id || ''}`,
    roomId: item.room.id || '',
    room: item.room.name || 'Помещение',
    name: item.win.name || 'Окно',
    size: projectCabinetSizeLabel(item.win),
    sqft: Number(windowActualAreaSqft(item.win)) || 0,
    film: projectCabinetFilmLabel(item.win),
    verified: !!windowMeasurementIsVerified(item.win),
  }));
  return {
    user: crmShellUser(user),
    project: {
      id: o.id,
      number: o.number || '',
      status: statusLabel(o.status),
      client: { name: client.name || 'Клиент', phone: client.phone || '', address: crmShellAddress(o, client) },
      manager: (getUser(o.managerId) || {}).name || '',
      measurer: (getUser(o.measurerId) || {}).name || '',
      withoutMeasure: crmShellWithoutMeasure(o),
      missing: crmShellIntakeGaps(o),
      canSeeMoney,
      revenue: model.revenue, paid: model.paid, paidPct: model.paidPct,
      stagePct: model.stagePct, stageDone: model.stageDone, stageTotal: model.stageTotal,
      workPct: model.workPct, doneLines: model.doneLines,
      windowCount: model.windowCount, sizedCount: model.sizedCount, sqft: model.sqft,
      stages: crmShellStages(o),
      next: crmShellNext(o),
      urgency: crmShellUrgency(o),
      lines: model.lines.map(line => ({
        key: line.key, name: line.name, direction: line.direction.title || '', color: line.direction.color || '',
        qty: line.qty, unit: line.unit, price: canSeeMoney ? line.price : 0, crew: line.crew,
        installationAt: line.installationAt, status: line.status,
      })),
      windows,
      photos: model.photos.map(photo => ({ id: photo.id, url: photo.dataUrl, roomId: photo.roomId || '',
        marks: (photo.marks || []).map(mark => ({ key: `${mark.roomId}|${mark.windowId}`, x: Number(mark.x) || 0, y: Number(mark.y) || 0 })) })),
    },
  };
}

/**
 * Which lead already has a project (open or archived): the leads screen offers «Открыть проект» instead of creating a second one.
 * Each link also says how far the project went (its funnel column), whether the client ordered and the money,
 * so the leads analytics counts «сколько заказали» from the same projects the board shows (Owner, 2026-12-19).
 */
function crmShellLeadOutcome(order, user, archived) {
  // An archived project leaves money and analytics (the archive window promises it); the link only keeps a second project from being made.
  if (archived) return { stage: '', ordered: false, sum: 0, paid: 0 };
  // The client said yes: the КП is accepted, the job went to installation or further, or money came in.
  const orderedStatuses = ['proposal_accepted', 'installation_scheduled', 'installation_accepted', 'installation_en_route',
    'installation_in_progress', 'installation_done', 'act_signed', 'payment_received', 'completed', 'review_received'];
  let stage = '';
  try { stage = (ORDER_KANBAN_FUNNEL.find(column => column.statuses.includes(order.status)) || {}).id || ''; } catch (error) { stage = ''; }
  let canSeeMoney = false;
  try { canSeeMoney = !!orderUserCanSeeMoney(order, user); } catch (error) { canSeeMoney = false; }
  let counted = true;
  try { counted = orderIncludedInFinancialReports(order); } catch (error) { counted = true; }
  let revenue = 0;
  let paid = 0;
  try {
    revenue = Number(orderKanbanRevenue(order)) || 0;
    paid = Math.min(revenue, Math.max(Number(orderPaidTotal(order)) || 0, Number(order.paid) || 0));
  } catch (error) { revenue = 0; paid = 0; }
  const ordered = orderedStatuses.includes(order.status) || paid > 0;
  return {
    stage,
    ordered,
    sum: canSeeMoney && counted ? revenue : 0,
    paid: canSeeMoney && counted ? paid : 0,
  };
}
function crmShellLeadLinks(user) {
  const visible = new Set(visibleOrdersForUser(user).map(order => order.id));
  const links = {};
  (db.archivedOrders || []).forEach(order => {
    if (order && order.canonicalLeadId) links[order.canonicalLeadId] = { projectId: '', number: order.number || '', archived: true, ...crmShellLeadOutcome(order, user, true) };
  });
  (db.orders || []).forEach(order => {
    if (order && order.canonicalLeadId && visible.has(order.id)) links[order.canonicalLeadId] = { projectId: order.id, number: order.number || '', archived: false, ...crmShellLeadOutcome(order, user, false) };
  });
  return { user: crmShellUser(user), links };
}

/** Calendar: the working calendar's own events (calItemsInRange) for a range of local days. */
function crmShellCalendar(user, from, to) {
  state.crmShellCalendarRole = user.role;
  const day = value => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || '')); return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null; };
  const start = day(from) || new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
  let end = day(to) || start;
  // One screen never asks for more than two months.
  if (end < start || end - start > 62 * 864e5) end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
  end = new Date(end.getFullYear(), end.getMonth(), end.getDate(), 23, 59, 59, 999);
  const key = date => {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
    const get = type => parts.find(part => part.type === type)?.value || '';
    return `${get('year')}-${get('month')}-${get('day')}`;
  };
  const visible = new Set(visibleOrdersForUser(user).map(order => order.id));
  const field = user.role === 'installer' || user.role === 'measurer';
  const items = user.role === 'measurer' ? crmShellMeasurerItems(user, start, end) : calItemsInRange(start, end);
  const events = items.map(ev => {
    const o = ev.o || {};
    const client = calendarClientForOrder(o) || {};
    const palette = calendarEventPalette(ev.kind);
    const orderKinds = (() => {
      if (ev.kind !== 'install') return [];
      const kinds = new Set();
      const add = kind => { if (kind === 'film' || kind === 'silicone' || kind === 'electric') kinds.add(kind); };
      const mapText = value => {
        const text = String(value || '').toLowerCase();
        if (/силикон|silicon|герметик|sealant/.test(text)) add('silicone');
        if (/блок|питан|электр|провод|power|wiring|electric|transform|трансформ/.test(text)) add('electric');
        if (/smart|solar|protective|tint|плёнк|пленк|film|тонир|защитн|privacy|decorative/.test(text)) add('film');
      };
      if (ev.service?.kind) add(ev.service.kind);
      if (ev.service?.name) mapText(ev.service.name);
      if (typeof projectServiceGroups === 'function') {
        projectServiceGroups(o).forEach(group => {
          if (typeof installWorkKind === 'function') add(installWorkKind(group));
          mapText(group.name);
          if (group.windows?.length) add('film');
        });
      }
      (o.extraServices || []).forEach(line => mapText(`${line.offeringName || ''} ${line.label || ''} ${line.name || ''}`));
      if ((o.measurements?.rooms || []).some(room => (room.windows || []).length)) add('film');
      return [...kinds];
    })();
    const workKind = orderKinds[0] || '';
    const savedColors = (db.settings && db.settings.calendarColors) || {};
    const workDefaults = { film: '#22c55e', electric: '#38bdf8', finish: '#c084fc', silicone: '#94a3b8', other: '#f59e0b' };
    const workColor = workKind ? (savedColors[workKind] || workDefaults[workKind] || '') : '';
    const kindColor = savedColors[ev.kind] || palette.color;
    return {
      id: String(ev.id),
      kind: ev.kind,
      ...(ev.kind === 'install' && o.installationTentative === true ? { tentative:true } : {}),
      workKind,
      workKinds: orderKinds,
      // Field roles never see prices (Owner: монтажники не видят цен в названиях услуг).
      service: field ? crmShellNoPrice(ev.service?.name || '') : (ev.service?.name || ''),
      title: field ? crmShellNoPrice((ev.info && ev.info.title) || '') : ((ev.info && ev.info.title) || ''),
      color: workColor || kindColor,
      at: ev.dt.toISOString(),
      day: key(ev.dt),
      time: ev.historicalActual ? "—" : calendarTimeLabel(ev.dt),
      client: client.name || 'Без клиента',
      people: calendarEventPeople(ev),
      address: crmShellAddress(o, client),
      ...crmShellGeo(crmShellAddress(o, client)),
      note: (field ? crmShellNoPrice : String)(ev.service ? `${ev.service.name}${ev.service.days > 1 ? ` · день ${ev.service.day} из ${ev.service.days}` : ''}` : String(ev.note || '')),
      number: o.number || '',
      // A consultation booked from a lead has no project yet. The calendar marks it as a lead and opens that lead.
      projectId: o._canonicalProjectId && visible.has(o._canonicalProjectId) ? o._canonicalProjectId : (o._canonicalConsultationId || !visible.has(o.id) ? '' : o.id),
      // Shared projects filter: a consultation linked to a project uses that project's stage, tags and «без замера».
      ...(() => {
        const linkedId = o._canonicalProjectId && visible.has(o._canonicalProjectId) ? o._canonicalProjectId : '';
        const source = (linkedId && typeof getOrder === 'function' ? getOrder(linkedId) : null) || o;
        let stage = '';
        try { stage = (ORDER_KANBAN_FUNNEL.find(column => column.statuses.includes(source.status)) || {}).id || ''; } catch (error) { stage = ''; }
        return {
          stage,
          markerDirections: crmShellMarkerDirections(source, ev.service?.markerDirection),
          markerWorkKinds: ev.kind === "install" ? (ev.service?.kind ? [ev.service.kind] : orderKinds) : [],
          markerWorkColor: ev.kind === "install" && ev.service?.kind ? (savedColors[ev.service.kind] || workDefaults[ev.service.kind] || "") : "",
          tagIds: (Array.isArray(source.statusTags) ? source.statusTags : []).map(String),
          withoutMeasure: crmShellWithoutMeasure(source),
        };
      })(),
      leadId: o._canonicalLeadId || '',
      consultationId: o._canonicalConsultationId || '',
      lead: Boolean(o._canonicalConsultationId && !(o._canonicalProjectId && visible.has(o._canonicalProjectId))),
      mine: user.role === 'measurer' ? o.measurerId === user.id : user.role !== 'installer' || (o.installerIds || []).includes(user.id) || (ev.service?.installerIds || []).includes(user.id),
    };
  }).filter(event => user.role !== 'installer' || (event.kind === 'install' && event.mine !== false));
  // The calendar shows project and lead visits, and only a task a person saved with «Создать задачу».
  // That save stamps source "calendar". Any other task stays in «Задачи», including a new auto type.
  const fromKey = key(start);
  const toKey = key(end);
  const seenTasks = new Set();
  (Array.isArray(db.tasks) ? db.tasks : []).forEach(task => {
    if (!task || task.status === 'done' || !task.id || seenTasks.has(String(task.id))) return;
    if (String(task.source || '') !== 'calendar') return;
    if (user.role !== 'owner' && user.role !== 'manager') return;
    const due = String(task.dueAt || '').trim();
    if (!due) return;
    const dayKey = typeof taskDueDateKey === 'function' ? taskDueDateKey(due, task) : due.slice(0, 10);
    if (!dayKey || dayKey < fromKey || dayKey > toKey) return;
    const team = Array.isArray(task.teamIds) ? task.teamIds.map(String) : [];
    const assigned = Boolean(task.responsibleId) || team.length > 0;
    const mine = task.responsibleId === user.id || team.includes(user.id);
    // A manager sees his own tasks and the shared ones that have no assignee.
    if (user.role === 'manager' && !mine && assigned) return;
    seenTasks.add(String(task.id));
    const timeMatch = /T(\d{2}):(\d{2})/.exec(due);
    // A wall-clock 00:00 means the task has a day and no hour. A timestamp with a zone is a real instant:
    // 00:00 UTC is 16:00 or 17:00 of the previous Los Angeles day, and that hour must stay on the card.
    const legacyUtc = !/(?:Z|[+-]\d{2}:?\d{2})$/.test(due)
      && (/^📞 Перезвонить:/.test(task.title || '') || /^AI follow-up:/.test(task.title || ''));
    const stamp = legacyUtc ? `${due}Z` : due;
    const zoned = /(?:Z|[+-]\d{2}:?\d{2})$/.test(stamp);
    const hasTime = Boolean(timeMatch) && (zoned || !(timeMatch[1] === '00' && timeMatch[2] === '00'));
    let time = '';
    let at = '';
    if (hasTime) {
      const when = new Date(stamp);
      if (Number.isFinite(when.getTime())) {
        at = when.toISOString();
        time = zoned
          ? `${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`
          : `${timeMatch[1]}:${timeMatch[2]}`;
      } else if (timeMatch) {
        time = `${timeMatch[1]}:${timeMatch[2]}`;
      }
    }
    if (!at) at = `${dayKey}T12:00:00.000Z`;
    const links = typeof crmShellTaskLinks === 'function' ? crmShellTaskLinks(task, user) : { client: null, project: null, leadId: '' };
    const client = links.client;
    const people = [task.responsibleId, ...team].map(id => { const person = id ? getUser(id) : null; return person ? String(person.name || '').trim() : ''; }).filter(Boolean);
    const uniquePeople = [...new Set(people)];
    const savedColors = (db.settings && db.settings.calendarColors) || {};
    const workDefaults = { film: '#22c55e', electric: '#38bdf8', finish: '#c084fc', silicone: '#94a3b8', other: '#f59e0b' };
    const linkedOrder = task.orderId ? (Array.isArray(db.orders) ? db.orders : []).find(order => order && order.id === task.orderId) : null;
    const workKind = (() => {
      if (!linkedOrder) return '';
      const kinds = [];
      const add = kind => { if ((kind === 'film' || kind === 'silicone' || kind === 'electric' || kind === 'finish' || kind === 'other') && !kinds.includes(kind)) kinds.push(kind); };
      const mapText = value => {
        const raw = String(value || '').toLowerCase();
        if (/силикон|silicon|герметик|sealant/.test(raw)) add('silicone');
        if (/блок|питан|электр|провод|power|wiring|electric|transform|трансформ/.test(raw)) add('electric');
        if (/стройк|отделк|finish|construction/.test(raw)) add('finish');
        if (/smart|solar|protective|tint|плёнк|пленк|film|тонир|защитн|privacy|decorative/.test(raw)) add('film');
      };
      mapText(linkedOrder.serviceType);
      (linkedOrder.serviceTypes || []).forEach(mapText);
      (linkedOrder.extraServices || []).forEach(line => mapText(`${line.offeringName || ''} ${line.label || ''} ${line.name || ''} ${line.type || ''}`));
      if ((linkedOrder.measurements?.rooms || []).some(room => (room.windows || []).length)) add('film');
      return kinds[0] || '';
    })();
    const storedColor = /^#[0-9a-fA-F]{6}$/.test(String(task.color || '')) ? String(task.color) : '';
    const projectColor = workKind ? (savedColors[workKind] || workDefaults[workKind] || '') : (linkedOrder ? (savedColors.install || '#22c55e') : '');
    events.push({
      id: `task:${task.id}`,
      kind: 'task',
      ...(typeof task.tentative === 'boolean' ? { tentative:task.tentative } : {}),
      workKind,
      workKinds: workKind ? [workKind] : [],
      service: '',
      title: String(task.title || '').trim() || 'Задача',
      color: storedColor || projectColor || '#7c3aed',
      at,
      day: dayKey,
      time,
      client: client ? String(clientDisplayName(client) || client.name || '') : '',
      people: uniquePeople.join(', '),
      address: '',
      lat: null,
      lon: null,
      note: String(task.notes || '').trim(),
      number: links.project?.label || '',
      projectId: links.project?.open ? String(links.project.id) : '',
      markerDirections: links.project?.open && typeof getOrder === 'function' ? crmShellMarkerDirections(getOrder(links.project.id)) : [],
      stage: '',
      tagIds: [],
      withoutMeasure: false,
      leadId: links.leadId || '',
      consultationId: '',
      lead: false,
      mine: user.role === 'owner' || mine || !assigned,
    });
  });
  events.sort((a, b) => String(a.at).localeCompare(String(b.at)) || String(a.id).localeCompare(String(b.id)));
  return { user: crmShellUser(user), from: fromKey, to: toKey, today: key(new Date()), events, map: crmShellMapCenter() };
}

/**
 * The measurer's own visits (Owner: замерщик видит только свои консультации и замеры): the consultations and
 * measures of the projects he is the measurer of, and the consultations booked from leads with him as the consultant.
 */
function crmShellMeasurerItems(user, start, end) {
  const out = [];
  const take = (o, type) => calendarEventsForOrder(o, type).forEach(ev => { if (ev.dt >= start && ev.dt <= end) out.push(ev); });
  visibleOrdersForUser(user).forEach(o => {
    if (!o || o.measurerId !== user.id) return;
    take(o, 'consultation');
    take(o, 'measure');
  });
  (Array.isArray(canonicalConsultations) ? canonicalConsultations : []).forEach(item => {
    const o = canonicalConsultationOrder(item);
    if (o.measurerId === user.id) take(o, 'consultation');
  });
  const order = { measure: 0, consultation: 1 };
  return out.sort((a, b) => (a.dt - b.dt) || ((order[a.kind] ?? 9) - (order[b.kind] ?? 9)));
}

/** A service name without its price: «Смарт-плёнка · $5/кв. фут» → «Смарт-плёнка». */
function crmShellNoPrice(value) {
  return String(value || '')
    .replace(/\s*[(\[][^)\]]*\$\s?\d[^)\]]*[)\]]/g, ' ')
    .replace(/\s*[-–—·,:]?\s*\$\s?\d[\d,.\s]*(?:(?:\/|за(?=\s)|per(?=\s))\s*[^·,;()]*)?/gi, ' ')
    .replace(/\s+([,;])/g, '$1')
    .replace(/\s+·/g, ' ·')
    .replace(/\s*[-–—·,:;]\s*$/, '')
    .replace(/^\s*[-–—·,:;]\s*/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Coordinates the working calendar's map already found for this address (db.geocache), if any. */
function crmShellGeo(address) {
  const cache = (db && db.geocache) || {};
  const hit = address ? cache[String(address).trim().toLowerCase()] : null;
  const lat = Number(hit && hit.lat);
  const lon = Number(hit && hit.lon);
  // 0,0 and a cache row with no coordinates are failed lookups, not a place on the map.
  const usable = hit && !hit.notFound && Number.isFinite(lat) && Number.isFinite(lon) && !(lat === 0 && lon === 0) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
  return usable ? { lat, lon } : { lat: null, lon: null };
}

/** The map's start point and the office, as set in the working CRM settings. */
function crmShellMapCenter() {
  const settings = (db && db.settings) || {};
  const center = settings.defaultMapCenter || {};
  const lat = Number(center.lat);
  const lon = Number(center.lon);
  return {
    lat: Number.isFinite(lat) && lat ? lat : 34.0522,
    lon: Number.isFinite(lon) && lon ? lon : -118.2437,
    zoom: Number(center.zoom) || 10,
    office: String(settings.officeAddress || ''),
    mapId: String(settings.calendarMapId || ''),
    styles: Array.isArray(settings.calendarMapStyles) ? settings.calendarMapStyles : null,
  };
}

/** District totals for the owner and manager calendar. Same exclusions as the screen tests. */
function crmShellDistricts(user, period) {
  if (!user || (user.role !== 'owner' && user.role !== 'manager')) return { error: 'forbidden' };
  const months = period === '3' ? 3 : period === '6' ? 6 : period === 'all' ? 0 : 12;
  const start = months ? (() => { const date = new Date(); date.setMonth(date.getMonth() - months); return date.getTime(); })() : 0;
  const clients = new Map((db.clients || []).map(client => [client.id, client]));
  const groups = new Map();
  let moneySeen = false;
  let moneyHidden = false;
  const excludedName = /zufar|galina|атаев|атаева/i;
  const excludedMark = /\bqa\b|meta[\s_-]*test|contrast test/i;
  const cleanCity = value => String(value || '').replace(/\b\d{5}(?:-\d{4})?\b/g, '').replace(/\b(CA|California)\b/gi, '').replace(/\s+/g, ' ').trim();
  const districtOf = (order, client) => {
    const cityFromAddress = address => {
      const parts = String(address || '').split(',').map(part => part.trim()).filter(Boolean);
      if (parts.length >= 3) return cleanCity(parts[parts.length - 2]);
      if (parts.length === 2) return cleanCity(parts[1]) || cleanCity(parts[0]);
      return '';
    };
    const hood = String(order.addressNeighborhood || order.neighborhood || '').trim();
    const city = String(order.addressCity || '').trim();
    if (hood && city) return `${hood}, ${city}`;
    if (city) return city;
    if (hood) return hood;
    const address = String(order.address || '').trim();
    const cached = address && db.geocache ? db.geocache[address.toLowerCase()] : null;
    const cachedCity = String(cached?.city || cached?.locality || '').trim();
    if (cachedCity) return cachedCity;
    const parsed = cityFromAddress(address);
    if (parsed) return parsed;
    const clientHood = String(client?.addressNeighborhood || '').trim();
    const clientCity = String(client?.addressCity || '').trim();
    if (clientHood && clientCity) return `${clientHood}, ${clientCity}`;
    if (clientCity) return clientCity;
    if (clientHood) return clientHood;
    return cityFromAddress(client?.address) || 'Без района';
  };
  visibleOrdersForUser(user).forEach(order => {
    const client = order.clientId ? clients.get(order.clientId) : null;
    const name = String(client?.name || '');
    const mark = `${name} ${order.number || ''} ${order.address || ''}`;
    if (excludedName.test(name) || excludedMark.test(mark) || order.archived) return;
    if (order.quickEntryDraft === true && order.quickProjectImportedCompleted !== true) return;
    const time = new Date(order.createdAt || order.installationAt || '').getTime();
    if (start && (!Number.isFinite(time) || time < start)) return;
    const district = districtOf(order, client);
    const row = groups.get(district) || { name: district, orders: 0, revenue: 0, moneyOrders: 0, projectIds: [] };
    row.orders += 1;
    row.projectIds.push(order.id);
    let sees = false;
    try { sees = !!orderUserCanSeeMoney(order, user); } catch (error) { sees = false; }
    if (sees) {
      moneySeen = true;
      row.moneyOrders += 1;
      row.revenue += Number(orderRevenue(order)) || 0;
    } else moneyHidden = true;
    groups.set(district, row);
  });
  const showMoney = moneySeen;
  const rows = [...groups.values()].map(row => ({
    name: row.name,
    orders: row.orders,
    revenue: showMoney ? Number(row.revenue.toFixed(2)) : null,
    average: showMoney && row.moneyOrders ? Number((row.revenue / row.moneyOrders).toFixed(2)) : null,
    projectIds: row.projectIds,
  })).sort((a, b) => b.orders - a.orders || a.name.localeCompare(b.name, 'ru'));
  return { period: months ? String(months) : 'all', showMoney, rows, moneyHidden };
}

/** Clients: the working «Клиенты» section's own list, read as data (renderClients). */
function crmShellClients(user) {
  const clients = visibleClientsForUser(user);
  const orders = visibleOrdersForUser(user);
  const time = value => { const at = value ? new Date(value).getTime() : NaN; return Number.isFinite(at) ? at : 0; };
  const text = value => String(value || '').trim();
  const rows = clients.map(c => {
    const own = orders.filter(o => o.clientId === c.id);
    let money = [];
    try { money = financialOrders(own); } catch (error) { money = own; }
    const b2b = clientAccountType(c) === 'b2b';
    const relationship = clientRelationshipType(c);
    const book = clientAddressBook(c);
    const primary = clientAddressById(c, c.primaryAddressId);
    const referrer = c.referredBy ? getClient(c.referredBy) : null;
    const recent = [...own].sort((a, b) => time(b.createdAt) - time(a.createdAt));
    return {
      id: c.id,
      name: text(clientDisplayName(c) || c.name) || 'Клиент',
      companyType: b2b ? text(clientCompanyTypeLabel(c.companyType)) : '',
      representative: text(clientRepresentativeLine(c)),
      phone: text(c.phone),
      phoneVerified: !!c.phoneVerified,
      email: text(c.email),
      address: clientAddressLine(primary) || text(c.address),
      b2b,
      regular: relationship === 'regular',
      relationship: relationshipLabel(relationship),
      source: text(sourceDisplayLabel(c.source)),
      referredBy: referrer ? text(clientDisplayName(referrer) || referrer.name) : '',
      projects: own.length,
      addresses: book.length,
      // The client's other addresses: each one opens Google Maps from the card.
      otherAddresses: book.filter(a => clientAddressLine(a) && clientAddressLine(a) !== clientAddressLine(primary)).map(a => ({ label: text(a.label), address: clientAddressLine(a) })),
      revenue: money.reduce((sum, o) => sum + (Number(orderRevenue(o)) || 0), 0),
      debt: money.reduce((sum, o) => sum + (Number(orderDebt(o)) || 0), 0),
      portal: !!clientPortalAccess(c),
      lastAt: recent[0] ? (recent[0].createdAt || '') : '',
      // The day the client was added (or, for an old card without it, of their first project): the period filter reads it.
      createdAt: text(c.createdAt) || (recent.length ? text(recent[recent.length - 1].createdAt) : ''),
      recent: recent.map(o => ({ id: o.id, number: o.number || '', status: statusLabel(o.status) })),
      search: [clientDisplayName(c), c.name, c.companyName, clientPersonName(c), c.contactTitle, c.phone, c.email, c.address,
        ...book.map(a => `${a.label || ''} ${a.address || ''} ${a.unit || ''}`)].map(text).join(' ').toLowerCase(),
    };
  // Owner, 2026-12-18: the client added last is on top (the day the card was made, else of their first project).
  }).sort((a, b) => time(b.createdAt) - time(a.createdAt) || time(b.lastAt) - time(a.lastAt) || a.name.localeCompare(b.name, 'ru'));
  return {
    user: crmShellUser(user),
    counts: { all: rows.length, b2c: rows.filter(row => !row.b2b).length, b2b: rows.filter(row => row.b2b).length, regular: rows.filter(row => row.regular).length },
    clients: rows,
  };
}

/** Склад: the working «Склад и снабжение» overview, read with the working CRM's own helpers. */
function crmShellInventory(user) {
  const text = value => String(value || '').trim();
  const num = value => Number(value) || 0;
  const r2 = value => Math.round(num(value) * 100) / 100;
  const vendorName = id => { const v = id ? (db.vendors || []).find(x => x.id === id) : null; return v ? text(v.name) : ''; };
  const name = id => { const u = id ? getUser(id) : null; return u ? text(u.name) : ''; };
  // A project card opens only for someone who can see that project; others get its name without a link.
  const visible = new Set(visibleOrdersForUser(user).map(order => order.id));
  const project = id => { const o = id ? getOrder(id) : null; return o ? { id: String(o.id), label: text(warehouseOrderLabel(o)), open: visible.has(o.id) } : null; };
  const supplies = ensureSupplies();
  const summary = inventorySummary();
  // The same sum as the working overview: film left at its lot price plus supplies at their unit cost.
  const stockValue = Object.values(summary).reduce((s, x) => s + num(x.value), 0) + supplies.reduce((s, x) => s + num(x.qty) * num(x.costPerUnit), 0);
  const needs = warehouseNeedItems().map(x => {
    const draft = activeReorderPurchaseRequest(x.kind, x.id, x.vendorId);
    return { id: `${x.kind}:${x.id}`, kind: x.kind, name: text(x.name), qty: r2(x.qty), min: r2(x.min), target: r2(x.target), unit: text(x.unit), vendor: vendorName(x.vendorId), critical: Boolean(x.critical) || num(x.qty) <= 0, draft: draft ? text(draft.number) : '' };
  });
  const purchaseRow = p => {
    const status = PURCHASE_STATUS[p.status] || PURCHASE_STATUS.requested;
    return { id: String(p.id), number: text(p.number), createdAt: text(p.createdAt), item: text(p.itemNameSnapshot) || 'Материал', qty: r2(p.qty), unit: text(p.unit), project: project(p.orderId), responsible: name(p.responsibleId), vendor: vendorName(p.vendorId), status: p.status in PURCHASE_STATUS ? p.status : 'requested', statusLabel: status[0], neededBy: text(p.neededBy) };
  };
  const purchases = [...(db.purchaseRequests || [])].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const active = purchases.filter(p => !['received', 'cancelled'].includes(p.status));
  const low = new Map(lowStockItems().map(x => [x.catalogId, x.status]));
  const preferred = ['smart', 'solar', 'protective', 'privacy', 'decorative'];
  const film = (db.settings.catalog || []).filter(c => c && filmWarehouseRolls(c.id).length).map(c => {
    const stats = warehouseCatalogStockStats(c.id);
    const category = canonicalCatalogCategory(c.category) || text(c.category);
    return { id: String(c.id), name: text(catalogLabel(c)), category, categoryLabel: category ? text(catLabel(category)) : 'Прочее', rolls: stats.rolls, lengthM: r2(stats.lengthM), sqft: Math.round(stats.availableSqft), status: low.get(c.id) || 'ok', vendor: vendorName(c.vendorId) };
  }).sort((a, b) => {
    const ai = preferred.indexOf(a.category), bi = preferred.indexOf(b.category);
    return ((ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi)) || a.categoryLabel.localeCompare(b.categoryLabel, 'ru') || a.name.localeCompare(b.name, 'ru', { numeric: true });
  });
  const supplyRows = supplies.map(s => ({ id: String(s.id), name: text(s.name) || 'Расходник', qty: r2(s.qty), min: s.minQty == null ? null : r2(s.minQty), unit: text(supplyUnitLabel(s.unit)), location: text(s.location), status: s.minQty != null && num(s.qty) <= num(s.minQty) ? (num(s.qty) <= 0 ? 'critical' : 'low') : 'ok' }))
    .sort((a, b) => (a.status === 'ok') - (b.status === 'ok') || a.name.localeCompare(b.name, 'ru'));
  const tools = ensureTools().map(t => ({ id: String(t.id), name: text(t.name) || 'Инструмент', number: text(t.invNumber), condition: text(toolConditionInfo(t.condition).label), problem: t.condition !== 'good', tone: t.condition === 'good' ? 'ok' : t.condition === 'worn' ? 'warn' : 'danger', holder: name(t.holderId) }));
  // Newest first. Enough for «Прошлый месяц» in the period filter (Owner, 2026-12-17), not the whole history.
  const movements = (db.inventoryMovements || []).slice(0, 400).map(m => ({ id: String(m.id), at: text(m.at), receipt: m.direction === 'receipt', item: text(m.itemName) || 'Материал', qty: r2(m.qty), unit: text(m.unit), project: project(m.orderId), who: name(m.createdBy) || name(m.responsibleId) }));
  return {
    user: crmShellUser(user),
    kpi: { stockValue: Math.round(stockValue), needs: needs.length, out: needs.filter(x => x.qty <= 0).length, active: active.length },
    needs, active: active.map(purchaseRow), purchasesTotal: purchases.length, film, supplies: supplyRows, tools, movements,
  };
}

/**
 * Owner, 2026-12-19: «в задачах пишется, что нужно сделать, но нет ссылки… если написано позвонить клиенту, то
 * логично нажать и перейти». What a task is about, so the row can open it and ring it: the client, the lead, the
 * project (its own orderId, the film order's project, the lead's project or the R-number in the title or notes) and
 * the cold B2B contact, with the phone to ring. A project the viewer may not open is named but not linked.
 */
function crmShellTaskLinks(t, user) {
  // Declared here: the shared engine runs this before the file's top-level constants would exist.
  const projectNumber = /\bR-\d{4,6}-\d{2,4}\b/;
  const callWords = /позвон|перезвон|звонок|звонк|созвон|связаться|набрать|call/i;

  const text = value => String(value || '').trim();
  const orders = Array.isArray(db.orders) ? db.orders : [];
  const visible = new Set(visibleOrdersForUser(user).map(order => order.id));
  let order = t.orderId ? orders.find(o => o && o.id === t.orderId) : null;
  if (!order && t.purchaseRequestId) {
    const request = (db.purchaseRequests || []).find(p => p && p.id === t.purchaseRequestId);
    if (request && request.orderId) order = orders.find(o => o && o.id === request.orderId) || null;
  }
  const leadId = text(t.leadId);
  if (!order && leadId) order = orders.find(o => o && o.canonicalLeadId === leadId) || null;
  if (!order) {
    const number = projectNumber.exec(`${t.title || ''} ${t.notes || ''}`);
    if (number) order = orders.find(o => o && o.number === number[0]) || null;
  }
  const client = t.clientId ? getClient(t.clientId) : (order && order.clientId ? getClient(order.clientId) : null);
  const prospect = t.prospectId && Array.isArray(db.coldProspects) ? db.coldProspects.find(p => p && p.id === t.prospectId) : null;
  const doNotCall = !!(prospect && (prospect.doNotCall || prospect.status === 'do_not_call'));
  // A cold contact that asked not to be called gets no number, whichever record it would come from.
  const phone = doNotCall ? '' : (text(t.phone) || text(client && client.phone) || text(prospect && prospect.phone));
  return {
    client,
    leadId,
    project: order ? { id: String(order.id), label: text(order.number) || 'Проект', open: visible.has(order.id) } : null,
    prospect: prospect ? { id: String(prospect.id), name: text(prospect.companyName) || text(prospect.contactName) || 'Холодный контакт' } : null,
    phone,
    call: callWords.test(`${t.title || ''}`) || !!t.zadarmaCallId || /^lead_/.test(text(t.source)),
  };
}

/** Entry point of the server calculation: one workspace in, one JSON model out. */
/** Tasks: the working «Задачи» section's own list (renderTasksView), with each due day in the viewer's time zone. */
function crmShellTasks(user) {
  const text = value => String(value || '').trim();
  const all = Array.isArray(db.tasks) ? db.tasks : [];
  const name = id => { const u = id ? getUser(id) : null; return u ? text(u.name) : ''; };
  const row = t => {
    const due = text(t.dueAt);
    const dueKey = due ? taskDueDateKey(due, t) : '';
    const timeMatch = /T(\d{2}):(\d{2})/.exec(due);
    const hasTime = timeMatch && !(timeMatch[1] === '00' && timeMatch[2] === '00');
    let time = '';
    if (hasTime) {
      // Same rule as taskDueDateKey: older call/follow-up tasks are UTC with the "Z" dropped.
      const legacyUtc = !/(?:Z|[+-]\d{2}:?\d{2})$/.test(due)
        && (/^📞 Перезвонить:/.test(t.title || '') || /^AI follow-up:/.test(t.title || ''));
      const stamp = legacyUtc ? `${due}Z` : due;
      const zoned = /(?:Z|[+-]\d{2}:?\d{2})$/.test(stamp);
      const at = zoned ? new Date(stamp) : null;
      time = at && Number.isFinite(at.getTime()) ? `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}` : `${timeMatch[1]}:${timeMatch[2]}`;
    }
    const team = (t.teamIds || []).map(name).filter(Boolean);
    const links = crmShellTaskLinks(t, user);
    const client = links.client;
    return {
      id: String(t.id),
      title: text(t.title) || 'Задача',
      dueKey,
      time,
      team,
      responsible: name(t.responsibleId),
      mine: t.responsibleId === user.id || (t.teamIds || []).includes(user.id),
      client: client ? text(clientDisplayName(client) || client.name) : '',
      clientId: client ? client.id : '',
      leadId: links.leadId,
      project: links.project,
      prospect: links.prospect,
      phone: links.phone,
      call: links.call,
      notes: text(t.notes),
      color: /^#[0-9a-fA-F]{6}$/.test(text(t.color)) ? text(t.color) : '',
      agent: t.source === 'rolan_agent',
      done: t.status === 'done',
      doneAt: text(t.doneAt),
    };
  };
  const open = all.filter(t => t && t.status !== 'done').map(row)
    .sort((a, b) => (a.dueKey || '9999').localeCompare(b.dueKey || '9999') || (a.time || '99').localeCompare(b.time || '99'));
  const done = all.filter(t => t && t.status === 'done').map(row)
    .sort((a, b) => b.doneAt.localeCompare(a.doneAt)).slice(0, 400);
  return { user: crmShellUser(user), open, done, doneTotal: all.filter(t => t && t.status === 'done').length };
}

/**
 * The signed-in manager's own pay for a period. His browser never receives what the installers are paid, so
 * it cannot count the profit: the server counts it with the same functions and sends only his numbers.
 */
function crmShellMyPay(user, from, to) {
  const start = new Date(from), end = new Date(to);
  if (user.role !== 'manager' || user.payConfig?.type !== 'commission' || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return { error: 'no_pay_statement' };
  const calc = calcUserPayoutForPeriod(user.id, start, end);
  const fields = ['kind', 'orderId', 'orderNumber', 'label', 'amount', 'date', 'paid', 'bonusId', 'preliminary', 'pendingAmount'];
  return {
    statement: managerPayStatementData(user, start, end, calc.breakdown),
    ...payrollPeriodDue(user.id, start, end, calc.total),
    breakdown: calc.breakdown.map(item => Object.fromEntries(fields.filter(key => item[key] !== undefined).map(key => [key, item[key]]))),
  };
}

/** The installer's own cabinet on the server (Owner, 2026-12-25). It runs over the field workspace, where client
 *  prices, other people's pay and other people's projects are already removed, and gives back ready lines only:
 *  the same count as «Зарплата», the list for the warehouse and his finished objects. */
function crmShellInstallerObject(order, user) {
  const client = getClient(order.clientId);
  const windows = (order.measurements?.rooms || []).flatMap(room => (room.windows || []).map(win => ({ win, room })));
  const checks = order.installerWindowChecks?.[user.id] || {};
  const services = [...new Set(installerServiceLines(order, user.id).map(line => line.name).filter(Boolean))];
  return {
    id: order.id,
    number: String(order.number || ''),
    client: installerFirstName(client),
    address: String(orderAddress(order, client) || ''),
    status: String(order.status || ''),
    at: order.installationAt || '',
    services,
    windows: windows.length,
    windowsDone: windows.filter(item => checks[item.win.id]).length,
    rooms: [...new Set(windows.map(item => item.room.name || 'Комната'))],
    sqft: Number(windows.reduce((sum, item) => sum + (Number(windowActualAreaSqft(item.win)) || 0), 0).toFixed(1)),
    access: projectSiteSummary(order, getClient(order.clientId)),
  };
}
function crmShellInstallerShare(order, user) {
  return installerServiceShareLines(order, user.id).map(line => ({
    name: line.name, qty: Number((Number(line.qty) || 0).toFixed(1)), unit: line.unit || 'sq ft', rate: line.rate, coef: line.coef, crew: line.crew, total: line.total, amount: line.amount, manual: Boolean(line.manual),
  }));
}
function crmShellInstallerCabinet(user, request) {
  if (user.role !== 'installer') return { error: 'forbidden' };
  const bounds = { start: new Date(request.from), end: new Date(request.to), startYmd: String(request.week || '') };
  const calc = calcUserPayoutForPeriod(user.id, bounds.start, bounds.end);
  const pay = installerSalaryDisplay(user, calc, bounds);
  const mine = installerVisibleOrders(user.id);
  const summary = installerCabinetPaySummary(user, calc, bounds);
  const objects = summary.objects.map(row => ({
    ...crmShellInstallerObject(row.order, user), closed: row.closed, amount: row.amount, lines: crmShellInstallerShare(row.order, user),
  }));
  // «Всё» starts with the first real record, as in «Зарплата»: no weekly count over years that were not worked.
  const from = request.historyAll ? payrollCarryStart() : new Date(request.historyFrom || request.from), to = new Date(request.historyTo || request.to);
  const past = calcUserPayoutForPeriod(user.id, from, to);
  const history = installerCabinetPaySummary(user, past, { start: from, end: to }).objects.map(row => ({
    ...crmShellInstallerObject(row.order, user), closed: row.closed, amount: row.amount, doneAt: row.order.installationDoneAt || row.order.quickProjectEndAt || row.order.installationAt || '',
  })).sort((a, b) => String(b.doneAt).localeCompare(String(a.doneAt)));
  const upcoming = mine.filter(order => INSTALLER_OPEN_STATUSES.includes(order.status) && order.installationAt)
    .sort((a, b) => String(a.installationAt).localeCompare(String(b.installationAt))).slice(0, 12)
    .map(order => ({ ...crmShellInstallerObject(order, user), take: installerDayTakeRows(order) }));
  return {
    pay: { due: pay.due, paid: pay.paid, pending: pay.pending, balance: pay.balance, carry: pay.carry, extras: pay.extras.map(item => ({ label: item.label, amount: item.amount })), waiting: pay.pendingObjects },
    objects, history, historyTotal: Number(((past && past.total) || 0).toFixed(2)), upcoming,
    lessons: ACADEMY_LESSONS.filter(item => item.role === 'installer').map(item => ({ title: item.title, outcome: item.outcome, checklist: item.checklist })),
  };
}
/**
 * Owner, 2026-12-29 (voice): «Да, делай ее и выпуск» — the assistant publishes a КП itself and gives the client
 * link. What «Собрать КП» works out in the browser before it calls the server, worked out by the same functions:
 * the checks, the total and the snapshot the server publishes. This copy is not saved; an estimate that is not
 * confirmed yet is confirmed in it, and `estimate.patch` holds exactly the project fields that changed, for the
 * caller to save when the total was agreed. Publishing itself stays in publishLegacyProposal.
 */
function crmShellProposalPublish(user, projectId) {
  const order = getOrder(projectId);
  if (!order) return { error: 'not_found' };
  if (!orderUserCanViewProposal(order, user)) return { error: 'forbidden' };
  const prop = getPremiumProposalByOrder(order.id);
  if (!prop) return { error: 'no_proposal' };
  const issues = [];
  if (premiumEnsureOrderIds(order)) issues.push('у комнат или окон нет номеров: откройте КП проекта в CRM один раз');
  const onSite = typeof projectFilmOnSiteProposalIssue === 'function' ? projectFilmOnSiteProposalIssue(order) : '';
  if (onSite) issues.push(onSite);
  const footage = typeof projectFootageWithoutMeasureText === 'function' ? projectFootageWithoutMeasureText(order) : '';
  if (footage) issues.push(footage);
  const approved = projectEstimateIsApproved(order);
  const estimate = { approved, issues: approved ? [] : projectEstimateReadiness(order), patch: null, margin_pct: null };
  premiumHydrateProposal(prop, order);
  const needsNewVersion = premiumProposalNeedsNewVersion(order, prop);
  if (!approved && !estimate.issues.length) {
    if (orderUserCanSeeInternalEconomics(order, user)) estimate.margin_pct = Math.round(orderMarginPct(order) * 1000) / 10;
    const before = Object.fromEntries(Object.entries(order).map(([key, value]) => [key, JSON.stringify(value)]));
    projectReapproveEstimate(order, 'Расчёт подтверждён');
    estimate.patch = Object.fromEntries(Object.entries(order).filter(([key, value]) => value !== undefined && JSON.stringify(value) !== before[key]));
  }
  let snapshot = null;
  let total = 0;
  let paymentDue = 0;
  try {
    const calc = premiumProposalCalc(prop);
    total = Math.round(premiumNum(calc.total) * 100) / 100;
    paymentDue = Math.round(premiumNum(calc.paymentDue) * 100) / 100;
    snapshot = premiumCanonicalSnapshot(prop);
  } catch (error) {
    issues.push(String(error?.message || error));
  }
  return {
    proposal: {
      id: prop.id, version: prop.version || 1, status: prop.status, proposalCode: prop.proposalCode || null,
      canonicalProposalId: prop.canonicalProposalId || null, publishedAt: prop.publishedAt || null,
      lastPublishedAt: prop.lastPublishedAt || null, updatedAt: prop.updatedAt || null, expiresAt: prop.expiresAt || null,
      shared: premiumProposalShared(prop), locked: premiumProposalLocked(prop), needsNewVersion,
    },
    selections: prop.selections,
    issues, estimate, total, paymentDue, snapshot,
  };
}
function crmShellRun(input) {
  const { payload, viewer, request, consultations } = JSON.parse(input);
  // Working out only: this copy is never saved. A caller that writes (publishing a КП) saves what it was given itself.
  save = function () {};
  db = payload;
  migrateSchema();
  normalizeClientAccountData();
  let user = crmShellViewer(viewer);
  // The office calendar still opens when the login has no staff card. Visits do
  // not depend on that link; a missing card must not hide the shared schedule.
  if (!user && request.model === 'calendar' && (viewer.role === 'owner' || viewer.role === 'manager')) {
    user = { id: (Array.isArray(viewer.legacyUserIds) && viewer.legacyUserIds[0]) || 'office-calendar', role: viewer.role, name: '' };
  }
  if (!user) return JSON.stringify({ error: 'no_card' });
  state.currentUserId = user.id;
  state.lang = 'ru';
  // Nothing changes a project from here on, so its film plan is worked out once per answer,
  // the same way the working CRM does it for one screen (renderNow).
  __filmPlanRenderCache = new WeakMap();
  // Consultations booked from leads live in the database, not in the workspace.
  if (Array.isArray(consultations)) canonicalConsultations = consultations;
  if (request.model === 'ownerDynamics') return JSON.stringify(ownerDynamicsModel(user, request));
  if (request.model === 'overview') return JSON.stringify(crmShellOverview(user, request));
  if (request.model === 'ownerPeriod') return JSON.stringify(user.role === 'owner' ? crmShellPeriodPulse(user, request.period, request.shift) : null);
  if (request.model === 'money') return JSON.stringify(crmShellMoney(user, request));
  if (request.model === 'analytics') return JSON.stringify(crmShellAnalytics(user, request));
  if (request.model === 'projects') return JSON.stringify(crmShellProjects(user));
  if (request.model === 'project') return JSON.stringify(crmShellProject(user, String(request.projectId || '')));
  if (request.model === 'margin') {
    const order = getOrder(String(request.projectId || ''));
    if (!order) return JSON.stringify({ error: 'not_found' });
    const margin = typeof projectNetMargin === 'function' ? projectNetMargin(order) : null;
    return JSON.stringify({
      enabled: typeof marginGuardEnabled === 'function' && marginGuardEnabled(),
      blocked: typeof marginGuardBlocks === 'function' && marginGuardBlocks(order),
      approval: order.marginApproval?.status || '',
      margin,
    });
  }
  if (request.model === 'proposalPublish') return JSON.stringify(crmShellProposalPublish(user, String(request.projectId || '')));
  if (request.model === 'leadLinks') return JSON.stringify(crmShellLeadLinks(user));
  if (request.model === 'calendar') return JSON.stringify(crmShellCalendar(user, request.from, request.to));
  if (request.model === 'districts') return JSON.stringify(crmShellDistricts(user, request.period));
  if (request.model === 'clients') return JSON.stringify(crmShellClients(user));
  if (request.model === 'tasks') return JSON.stringify(crmShellTasks(user));
  if (request.model === 'inventory') return JSON.stringify(crmShellInventory(user));
  if (request.model === 'myPay') return JSON.stringify(crmShellMyPay(user, request.from, request.to));
  if (request.model === 'installerCabinet') return JSON.stringify(crmShellInstallerCabinet(user, request));
  if (request.model === 'materials') return JSON.stringify(crmShellMaterialsWait(user));
  return JSON.stringify({ error: 'unknown_model' });
}
