/* Owner board «Менеджеры сейчас»: the same cards as «Монтажники сейчас», from existing CRM rows. */
function managerOpsBox() {
  if (!state.managerOps) state.managerOps = { data: null, unit: 'week', offset: 0, from: '', to: '', loading: '', error: '', open: '', loadedAt: 0 };
  return state.managerOps;
}
function managerOpsEsc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}
function managerOpsMoney(value) {
  const amount = Number(value) || 0;
  return `${amount < 0 ? '– ' : ''}$${Math.abs(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function managerOpsMetric(metric, money) {
  if (!metric || metric.available === false) return 'нет данных';
  return money ? managerOpsMoney(metric.value) : String(metric.value);
}
function managerOpsKey() {
  const box = managerOpsBox();
  return `${box.unit}|${box.offset}|${box.from}|${box.to}`;
}
async function managerOpsLoad() {
  const box = managerOpsBox(), key = managerOpsKey();
  if (box.loading === key) return;
  box.loading = key;
  try {
    const query = new URLSearchParams({ unit: box.unit, offset: String(box.offset) });
    if (box.unit === 'custom') { if (box.from) query.set('from', box.from); if (box.to) query.set('to', box.to); }
    const response = await fetch(`/api/v1/manager-ops?${query}`, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload?.errors?.[0]?.message || 'Нет связи. Нажми ещё раз.');
    if (box.loading !== key) return;
    box.data = payload.data;
    box.loadedAt = Date.now();
    box.error = '';
  } catch (error) {
    if (box.loading === key) box.error = error?.message || 'Нет связи. Нажми ещё раз.';
  }
  if (box.loading === key) box.loading = '';
  render();
}
function managerOpsWatch() {
  if (window.__managerOpsWatch) return;
  window.__managerOpsWatch = setInterval(() => {
    if (state.view !== 'managerOps' || document.visibilityState === 'hidden') return;
    const box = managerOpsBox();
    if (!box.loading) managerOpsLoad();
  }, 60000);
}
function managerOpsNeed() {
  const box = managerOpsBox();
  managerOpsWatch();
  if (box.data && !box.error) {
    if (!box.loading && Date.now() - (box.loadedAt || 0) > 60000) setTimeout(() => managerOpsLoad(), 0);
    return '';
  }
  if (box.error) return `<div class="mops-card"><div class="mops-k"><i class="mops-dot mops-warn"></i>Менеджеры</div><div class="mops-title">${managerOpsEsc(box.error)}</div><button type="button" class="mops-gh" onclick="managerOpsBox().error='';managerOpsLoad()">Попробовать ещё раз</button></div>`;
  if (!box.loading) setTimeout(() => managerOpsLoad(), 0);
  return '<div class="mops-card" role="status"><div class="mops-k"><i class="mops-dot mops-work"></i>Менеджеры</div><div class="mops-title">Загружаю…</div></div>';
}
function managerOpsSetUnit(unit) {
  const box = managerOpsBox();
  box.unit = unit; box.offset = 0; box.data = null; box.error = '';
  managerOpsLoad();
  render();
}
function managerOpsStep(delta) {
  const box = managerOpsBox();
  if (box.unit === 'custom') return;
  box.offset = Math.max(-240, Math.min(0, box.offset + delta));
  box.data = null; box.error = '';
  managerOpsLoad();
  render();
}
function managerOpsCustom(which, value) {
  const box = managerOpsBox();
  box[which] = value;
  if (box.from && box.to) { box.data = null; managerOpsLoad(); }
  render();
}
function managerOpsOpen(userId) {
  managerOpsBox().open = userId || '';
  render();
}
function managerOpsTone(status) {
  if (status.online) return 'ok';
  if (status.workingToday) return 'work';
  return 'off';
}
function managerOpsPeriodHtml(data) {
  const box = managerOpsBox();
  const units = [['week', 'Неделя'], ['month', 'Месяц'], ['quarter', 'Квартал'], ['year', 'Год'], ['custom', 'Свой']];
  const label = data?.range?.label || '';
  return `<div class="mops-card"><div class="mops-k"><i class="mops-dot mops-work"></i>Период</div>
    <div class="mops-units">${units.map(([id, title]) => `<button type="button" class="mops-chip" aria-pressed="${box.unit === id}" onclick="managerOpsSetUnit('${id}')">${title}</button>`).join('')}</div>
    <div class="mops-step">
      <button type="button" class="mops-gh" aria-label="Назад" onclick="managerOpsStep(-1)" ${box.unit === 'custom' || box.offset <= -240 ? 'disabled' : ''}>‹</button>
      <div class="mops-mid">${managerOpsEsc(label)}</div>
      <button type="button" class="mops-gh" aria-label="Вперёд" onclick="managerOpsStep(1)" ${box.unit === 'custom' || box.offset >= 0 ? 'disabled' : ''}>›</button>
    </div>
    ${box.unit === 'custom' ? `<label class="mops-field">С даты<input type="date" value="${managerOpsEsc(box.from)}" onchange="managerOpsCustom('from', this.value)"></label>
      <label class="mops-field">По дату<input type="date" value="${managerOpsEsc(box.to)}" onchange="managerOpsCustom('to', this.value)"></label>` : ''}
  </div>`;
}
function managerOpsStatusHtml(man) {
  const tone = managerOpsTone(man.status);
  return `<button type="button" class="mops-tile mops-${tone}" onclick="managerOpsOpen('${managerOpsEsc(man.userId)}')">
    <div class="mops-k"><i class="mops-dot mops-${tone}"></i>${managerOpsEsc(man.name)}</div>
    <div class="mops-mid">${managerOpsEsc(man.status.label)}</div>
    <span class="mops-sub">${managerOpsEsc(man.status.detail)}</span>
  </button>`;
}
function managerOpsLine(label, value, tone) {
  return `<div class="mops-line"><i class="mops-dot mops-${tone || 'ok'}"></i><span>${label}</span><b>${value}</b></div>`;
}
function managerOpsCardHtml(man) {
  const response = man.leadsContacted === 0 ? '—' : (man.responseMinutes == null ? 'нет данных' : `${man.responseMinutes} мин`);
  const conversion = man.conversionPct == null ? '—' : `${man.conversionPct}%`;
  const check = man.averageCheck == null ? '—' : managerOpsMoney(man.averageCheck);
  return `<button type="button" class="mops-card" onclick="managerOpsOpen('${managerOpsEsc(man.userId)}')" style="width:100%;cursor:pointer">
    <div class="mops-k"><i class="mops-dot mops-lead"></i>${managerOpsEsc(man.name)}</div>
    <div class="mops-title">Цифры за период</div>
    ${managerOpsLine('Лиды назначены', String(man.leadsAssigned), 'lead')}
    ${managerOpsLine('Лиды с контактом', String(man.leadsContacted), 'work')}
    ${managerOpsLine('Время ответа', response, 'work')}
    ${managerOpsLine('Звонки', managerOpsMetric(man.callsMade), 'ok')}
    ${managerOpsLine('КП отправлено', `${man.kpSent} · ${managerOpsMoney(man.kpSentSum)}`, 'warn')}
    ${managerOpsLine('КП принято', `${man.kpWon} · ${conversion}`, 'ok')}
    ${managerOpsLine('Выручка закрыта', man.revenueAvailable === false ? 'нет данных' : managerOpsMoney(man.revenueClosed), 'money')}
    ${managerOpsLine('Средний чек', check, 'money')}
    ${managerOpsLine('Просроченные задачи', String(man.overdueTasks), man.overdueTasks ? 'warn' : 'ok')}
    ${managerOpsLine('Пропущенные лиды', String(man.missedLeads), man.missedLeads ? 'warn' : 'ok')}
    ${managerOpsLine('КП без касания', String(man.kpWithoutFollowUp), man.kpWithoutFollowUp ? 'warn' : 'ok')}
    ${managerOpsLine('Валовая прибыль', managerOpsMetric(man.grossProfit, true), 'money')}
    ${managerOpsLine('Касания: телефон', managerOpsMetric(man.phoneTouches), 'off')}
    ${managerOpsLine('Касания: SMS', managerOpsMetric(man.smsTouches), 'off')}
    ${managerOpsLine('Касания: письма', managerOpsMetric(man.emailTouches), 'off')}
    ${managerOpsLine('Записи звонков', managerOpsMetric(man.callRecordings), 'off')}
    <div class="mops-bar"></div>
  </button>`;
}
function managerOpsList(title, rows) {
  if (!rows.length) return `<div class="mops-card"><div class="mops-k"><i class="mops-dot mops-ok"></i>${title}</div><div class="mops-title">Пусто</div><span class="mops-sub">За этот период записей нет.</span></div>`;
  return `<div class="mops-card"><div class="mops-k"><i class="mops-dot mops-lead"></i>${title}</div><div class="mops-title">${rows.length}</div>
    ${rows.map((row) => `<a class="mops-line" href="${managerOpsEsc(row.href)}"><span>${managerOpsEsc(row.title)}<span class="mops-sub">${managerOpsEsc(row.detail)}</span></span><b>›</b></a>`).join('')}</div>`;
}
function managerOpsDrillHtml(man) {
  return `<div class="mops-head"><button type="button" class="mops-gh" onclick="managerOpsOpen('')" aria-label="Назад">‹</button>
    <div class="mops-card" style="flex:1"><div class="mops-k"><i class="mops-dot mops-${managerOpsTone(man.status)}"></i>${managerOpsEsc(man.name)}</div><div class="mops-title">${managerOpsEsc(man.status.label)}</div></div></div>
    ${managerOpsCardHtml(man)}
    ${managerOpsList('Лиды', man.drill.leads)}
    ${managerOpsList('КП', man.drill.proposals)}
    ${managerOpsList('Просроченные задачи', man.drill.overdue)}
    ${managerOpsList('Пропущенные лиды', man.drill.missed)}
    ${managerOpsList('КП без касания', man.drill.staleKp)}`;
}
function renderManagerOps() {
  if (currentUser()?.role !== 'owner') return '<div class="card">Доступ только владельцу</div>';
  const wait = managerOpsNeed();
  const box = managerOpsBox(), data = box.data;
  if (wait && !data) return `<section id="mops" class="mops">${wait}</section>`;
  if (!data) return `<section id="mops" class="mops">${wait}</section>`;
  const open = data.managers.find((item) => item.userId === box.open);
  if (open) return `<section id="mops" class="mops">${managerOpsDrillHtml(open)}</section>`;
  const alert = data.alerts.ok
    ? `<div class="mops-tile"><div class="mops-k"><i class="mops-dot mops-ok"></i>Менеджеры</div><div class="mops-title">Всё в порядке</div><span class="mops-sub">Пропущенных лидов и КП без касания нет.</span><div class="mops-bar"></div></div>`
    : `<div class="mops-card"><div class="mops-k"><i class="mops-dot mops-warn"></i>Менеджеры</div><div class="mops-title">Нужно внимание: ${data.alerts.problems.length}</div>
        ${data.alerts.problems.map((item) => `<button type="button" class="mops-line" onclick="managerOpsOpen('${managerOpsEsc(item.userId)}')"><i class="mops-dot mops-warn"></i><span>${managerOpsEsc(item.name)}</span><b>${managerOpsEsc(item.text)}</b></button>`).join('')}</div>`;
  return `<section id="mops" class="mops">
    <div class="mops-grid">${data.managers.map(managerOpsStatusHtml).join('') || '<div class="mops-card"><div class="mops-k"><i class="mops-dot mops-off"></i>Менеджеры</div><div class="mops-title">Менеджеров пока нет</div></div>'}</div>
    ${alert}
    ${managerOpsPeriodHtml(data)}
    ${box.loading ? '<div class="mops-card" role="status"><div class="mops-title">Загружаю…</div></div>' : `<div class="mops-grid">${data.managers.map(managerOpsCardHtml).join('')}</div>`}
  </section>`;
}
