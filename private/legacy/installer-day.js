/*
 * The installer's cabinet (owner, 2026-12-25 «как убер такси понимаешь?», 2026-12-26 «делай»):
 * his day, pay, analytics, papers, lessons. One big button at the bottom is always the next step.
 * The place and the time are saved by the press itself, nothing is tracked between presses.
 * Only functions live here: the file is glued into the CRM page and into the server engine.
 */
function installerDayBox() {
  if (!state.installerDay) state.installerDay = { day: null, now: 0, cabinet: null, cabinetKey: '', loading: '', error: '', busy: false, sub: '', week: '', form: {}, chat: [], asking: false };
  return state.installerDay;
}
function installerDayActivity(key) {
  return ({
    film: { name: 'Плёнка', now: 'Клею плёнку', tone: 'film' },
    other: { name: 'Другое', now: 'Склад и подготовка', tone: 'other' },
    drive: { name: 'Дорога', now: 'В дороге', tone: 'drive' },
    trip: { name: 'Поездка', now: 'Поездка для компании', tone: 'drive' },
    rest: { name: 'Отдых', now: 'Отдых', tone: 'rest' },
    meal: { name: 'Обед', now: 'Обед', tone: 'meal' },
  })[key] || { name: 'Работа', now: 'Работаю', tone: 'other' };
}
function installerDayTake(data) {
  const box = installerDayBox();
  if (data?.day) { box.day = data.day; box.now = Date.now(); }
  if (data?.cabinet) box.cabinet = data.cabinet;
  box.error = '';
}
async function installerDayFetch(path, body) {
  let response;
  try {
    response = await fetch(path, body
      ? { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : { credentials: 'same-origin', cache: 'no-store' });
  } catch (error) { throw new Error('Нет связи. Нажми ещё раз.'); }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.errors?.[0]?.message || 'Нет связи. Нажми ещё раз.');
  return payload.data;
}
/** The chosen period of «Аналитика»: the same filter and the same memory as in every other section. */
function installerDayPeriod() { return crmPeriodChoice('installer-stats', 'week'); }
function installerDayKey() { const period = installerDayPeriod(); return `${installerDayBox().week}|${period.unit}:${period.offset}`; }
async function installerDayLoad(what) {
  const box = installerDayBox();
  const period = installerDayPeriod(), key = what === 'day' ? 'day' : installerDayKey();
  if (box.loading === key) return;
  box.loading = key;
  try {
    const query = what === 'day' ? 'part=day' : `week=${encodeURIComponent(box.week)}&range=${period.unit}&offset=${period.offset}`;
    const data = await installerDayFetch(`/api/v1/installer-day?${query}`);
    // A slower answer for a week he has already left is not shown over the newer one.
    if (box.loading !== key) return;
    installerDayTake(data);
    if (what !== 'day') { box.cabinetKey = key; if (!box.week) { box.week = data.cabinet.week; box.cabinetKey = `${box.week}|${period.unit}:${period.offset}`; } }
  } catch (error) {
    if (box.loading === key) box.error = error?.message || 'Нет связи. Нажми ещё раз.';
  }
  if (box.loading === key) box.loading = '';
  render();
}
function installerDayRetry() {
  const box = installerDayBox();
  box.error = '';
  render();
}
/** Asks the server once for what the screen lacks. Returns what to show meanwhile, or an empty string. */
function installerDayNeed(what) {
  const box = installerDayBox();
  installerDayStartClock();
  const ready = what === 'day' ? Boolean(box.day) : Boolean(box.cabinet && box.cabinetKey === installerDayKey());
  if (ready) return '';
  if (box.error) return `<div class="iday-card"><h3>${academyEsc(box.error)}</h3><button type="button" class="iday-gh" onclick="installerDayRetry()">Попробовать ещё раз</button></div>`;
  if (!box.loading) setTimeout(() => installerDayLoad(what), 0);
  return '<div class="iday-card iday-muted" role="status">Загружаю…</div>';
}
function installerDayStartClock() {
  if (window.__installerDayClock) return;
  window.__installerDayClock = setInterval(() => {
    const node = document.querySelector('[data-iday-clock]');
    if (node) node.textContent = installerDayHours(installerDayPaidNow());
    // Back on the phone after a break: the numbers of the day are read again.
    const box = installerDayBox();
    if (node && box.day && Date.now() - box.now > 300000 && !box.loading && document.visibilityState === 'visible' && navigator.onLine !== false) installerDayLoad('day');
  }, 15000);
}
function installerDayPaidNow() {
  const box = installerDayBox();
  const day = box.day?.day;
  if (!day) return 0;
  const running = day.open && day.activity !== 'meal';
  return day.paidMinutes + (running ? Math.max(0, Math.floor((Date.now() - box.now) / 60000)) : 0);
}
function installerDayHours(minutes) {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  return `${Math.floor(total / 60)} ч ${String(total % 60).padStart(2, '0')} мин`;
}
function installerDayShort(minutes) {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
function installerDayClock(value) {
  return value ? new Intl.DateTimeFormat('ru-RU', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles' }).format(new Date(value)) : '';
}
function installerDayDate(date, weekday) {
  const value = new Date(`${String(date).slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(value.getTime())) return '';
  const text = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(value);
  if (!weekday) return text;
  const name = new Intl.DateTimeFormat('ru-RU', { weekday: weekday === 'short' ? 'short' : 'long', timeZone: 'UTC' }).format(value);
  return `${name[0].toUpperCase()}${name.slice(1)}, ${text}`;
}
function installerDayMoveDate(date, days) {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
}
function installerDayMoney(value) {
  const amount = Number(value) || 0;
  return `${amount < 0 ? '– ' : ''}$${Math.abs(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function installerDayCount(value, one, few, many) {
  const n = Math.abs(Number(value)) % 100, last = n % 10;
  return `${value} ${n > 10 && n < 20 ? many : last === 1 ? one : last > 1 && last < 5 ? few : many}`;
}
function installerDayTile(tone, body, options = {}) {
  const tag = options.click ? 'button' : 'div';
  return `<${tag} class="iday-tile iday-${tone}${options.lit === false ? ' iday-unlit' : ''}${options.small ? ' iday-small' : ''}"${options.click ? ` type="button" onclick="${options.click}"${options.disabled ? ' disabled' : ''}` : ''}${options.pressed ? ' aria-pressed="true"' : ''}>${body}</${tag}>`;
}
function installerDayLine(label, value, sub, tone, click) {
  const tag = click ? 'button' : 'div';
  return `<${tag} class="iday-line"${click ? ` type="button" onclick="${click}"` : ''}>${tone ? `<i class="iday-dot iday-${tone}"></i>` : ''}<span class="iday-line-main"><span>${label}</span>${sub ? `<small>${sub}</small>` : ''}</span>${value ? `<b>${value}</b>` : ''}</${tag}>`;
}
function installerDayRing(tone, share, text) {
  const around = 4 * 54 - 8 * 6 + 2 * Math.PI * 6;
  const part = Math.max(0, Math.min(1, Number(share) || 0)) * around;
  return `<span class="iday-ring iday-${tone}"><svg viewBox="0 0 64 64" aria-hidden="true"><rect class="iday-ring-track" x="5" y="5" width="54" height="54" rx="6"></rect><rect class="iday-ring-fill" x="5" y="5" width="54" height="54" rx="6" stroke-dasharray="${part.toFixed(1)} ${around.toFixed(1)}"></rect></svg><span>${text}</span></span>`;
}
function installerDayButton(label, click, sub) {
  const busy = installerDayBox().busy;
  return `<div class="iday-foot"><button type="button" class="iday-btn" data-iday-next onclick="${click}"${busy ? ' disabled' : ''}>${busy ? 'Сохраняю…' : label}${sub ? `<small>${sub}</small>` : ''}</button></div>`;
}
function installerDaySaved() {
  return 'Место и время сохраняются сами';
}
function installerDayPage(body) {
  return `<section id="iday" class="iday">${body}</section>`;
}
/** The first screen of a section of the menu: there is nothing to go back to. */
function installerDayTitle(title) {
  return `<div class="iday-head"><h2>${title}</h2></div>`;
}
function installerDayBack(title) {
  return `<div class="iday-head"><button type="button" class="iday-gh iday-back" onclick="installerDayGo('')" aria-label="Назад">‹</button><h2>${title}</h2></div>`;
}
/** A new screen opens from its top. render() keeps the scroll of the old screen, so it is reset before the redraw. */
function installerDayTop() {
  document.querySelectorAll('[data-scroll-key="app-content"], [data-scroll-key="app-main"]').forEach(node => { node.scrollTop = 0; });
  try { window.scrollTo(0, 0); } catch (error) { /* the place on the page only */ }
}
function installerDayGo(sub) {
  const box = installerDayBox();
  box.sub = sub;
  box.form = {};
  installerDayTop();
  render();
}
function installerDayForm(key, value, redraw) {
  installerDayBox().form[key] = value;
  if (redraw) render();
}
function installerDayPick(key, options, fallback) {
  const current = installerDayBox().form[key] ?? fallback;
  return `<div class="iday-row">${options.map(([value, label]) => `<button type="button" class="iday-gh${current === value ? ' iday-on' : ''}" aria-pressed="${current === value}" onclick="installerDayForm('${key}', '${value}', true)">${label}</button>`).join('')}</div>`;
}
/** The place of the press. A phone that does not answer quickly never holds the press up. */
function installerDayPlace() {
  return new Promise((done) => {
    if (!navigator.geolocation) { done({}); return; }
    const timer = setTimeout(() => done({}), 5000);
    navigator.geolocation.getCurrentPosition(
      (place) => { clearTimeout(timer); done({ latitude: place.coords.latitude, longitude: place.coords.longitude, accuracy: place.coords.accuracy }); },
      () => { clearTimeout(timer); done({}); },
      { enableHighAccuracy: true, timeout: 4500, maximumAge: 60000 },
    );
  });
}
async function installerDayPress(body) {
  const box = installerDayBox();
  if (box.busy) return false;
  box.busy = true;
  render();
  let ok = false;
  try {
    const here = body.action === 'undo_start' ? {} : await installerDayPlace();
    installerDayTake(await installerDayFetch('/api/v1/installer-day', { ...body, ...here }));
    ok = true;
  } catch (error) {
    alert(error?.message || 'Нет связи. Нажми ещё раз.');
  }
  box.busy = false;
  // Hours changed, so the money is counted again when he opens it.
  box.cabinetKey = '';
  render();
  return ok;
}

/* ---------- what stands before him today ---------- */
function installerDayOrders(user) {
  const today = installerDayBox().day?.date || localDateKey();
  const mine = installerVisibleOrders(user.id).filter(order => INSTALLER_OPEN_STATUSES.includes(order.status) && order.status !== 'installation_done' && !installerDayLeft(order, user));
  const going = order => ['installation_en_route', 'installation_in_progress'].includes(order.status);
  return mine.filter(order => going(order) || (order.installationAt && localDateKey(order.installationAt) === today))
    .sort((a, b) => Number(going(b)) - Number(going(a)) || String(a.installationAt || '').localeCompare(String(b.installationAt || '')));
}
/** He has finished his own part of this object, though his partner may still be there. */
function installerDayLeft(order, user) {
  const site = order.siteSessions?.[user.id];
  return Boolean(site?.finishedAt && (!site.startedAt || site.finishedAt >= site.startedAt));
}
function installerDayArrived(order, user) {
  return Boolean(order.siteSessions?.[user.id]?.startedAt) && !installerDayLeft(order, user);
}
function installerDayWindows(order, user) {
  const checks = order.installerWindowChecks?.[user.id] || {};
  return (order.measurements?.rooms || []).flatMap(room => (room.windows || []).map(win => ({ id: win.id, name: win.name || win.label || '', room, win, done: Boolean(checks[win.id]) })));
}
function installerDayWork(order, user) {
  const names = [...new Set(installerServiceLines(order, user.id).map(line => line.name).filter(Boolean))];
  const windows = installerDayWindows(order, user).length;
  return [names.slice(0, 2).join(', ') || 'Монтаж', windows ? installerDayCount(windows, 'окно', 'окна', 'окон') : ''].filter(Boolean).join(', ');
}
/**
 * What to take from the warehouse: every film by roll and feet as the cut plan counts it, then the other materials.
 * Read by the server too, so there is no price in it.
 */
function installerDayTakeRows(order) {
  const films = {};
  (order.measurements?.rooms || []).forEach(room => (room.windows || []).forEach(win => {
    const cat = windowCatalog(win);
    const id = cat?.id || '__no_catalog';
    const row = films[id] = films[id] || { name: cat ? `${cat.brand} ${cat.model}` : (win.filmType || 'Плёнка'), windows: 0, sqft: 0 };
    row.windows += 1;
    row.sqft += Number(windowActualAreaSqft(win)) || 0;
  }));
  let usage = {};
  try { usage = filmPlanUsageByCatalog(order) || {}; } catch (error) { /* without a cut plan he still sees the film and the area */ }
  const rows = Object.entries(films).flatMap(([id, film]) => {
    const widths = Object.entries(usage[id]?.widths || {}).filter(([, metres]) => Number(metres) > 0);
    const base = { name: film.name, windows: film.windows, sqft: Number(film.sqft.toFixed(1)), other: false };
    return widths.length
      ? widths.map(([width, metres]) => ({ ...base, rollInches: Math.round(Number(width) / 25.4), feet: Math.ceil(Number(metres) * 3.28084), ok: true }))
      : [{ ...base, rollInches: 0, feet: 0, ok: false }];
  });
  const lines = typeof projectLines === 'function' ? projectLines(order) : [];
  const onGlass = new Set(lines.filter(line => (line.windows || []).length && line.offeringId).map(line => line.offeringId));
  lines.filter(line => !(line.windows || []).length && !(line.offeringId && onGlass.has(line.offeringId))).forEach(line => {
    rows.push({ name: `${line.name || 'Материал'}: ${Number(line.qty) || 0} ${line.unitShort || line.unit || 'шт'}`, rollInches: 0, feet: 0, windows: 0, sqft: 0, ok: true, other: true });
  });
  return rows;
}
function installerDayTakeCard(order) {
  const rows = installerDayTakeRows(order);
  const ticks = installerDayBox().taken || {};
  if (!rows.length) return '<div class="iday-card"><h3>Что взять на складе</h3><div class="iday-muted">Список пуст: размеры объекта ещё не внесены.</div></div>';
  return `<div class="iday-card"><h3>Что взять на складе</h3>${rows.map((row, index) => {
    const key = `${order.id}:${index}`;
    const label = `${academyEsc(row.name)}${row.rollInches ? `, рулон ${row.rollInches}″` : ''}`;
    const sub = row.other ? '' : row.ok ? `Хватит на ${installerDayCount(row.windows, 'окно', 'окна', 'окон')}, запас на рез учтён` : `${row.sqft} ft² на ${installerDayCount(row.windows, 'окно', 'окна', 'окон')}`;
    return `<label class="iday-line"><i class="iday-dot iday-${row.other ? 'meal' : 'film'}"></i><span class="iday-line-main"><span>${label}</span>${sub ? `<small>${sub}</small>` : ''}</span>${row.feet ? `<b class="iday-feet">${installerDayCount(row.feet, 'фут', 'фута', 'футов')}</b>` : ''}<input type="checkbox" ${ticks[key] ? 'checked' : ''} onchange="installerDayTook('${key}', this.checked)" aria-label="Взял: ${label}"></label>`;
  }).join('')}</div>`;
}
function installerDayTook(key, on) {
  const box = installerDayBox();
  box.taken = { ...(box.taken || {}), [key]: on };
}
function installerDayMap(order) {
  const address = orderAddress(order, getClient(order.clientId));
  if (!address) return alert('Адрес ещё не внесён.');
  window.open(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`, '_blank', 'noopener');
}
function installerDayWeekCard() {
  const box = installerDayBox();
  const guarantee = box.cabinet?.pay?.pay?.hourly?.guaranteeHours || 0;
  const minutes = box.day?.weekMinutes || 0;
  const hours = Math.round(minutes / 6) / 10;
  return `<button type="button" class="iday-card iday-side" onclick="selectAppView('analytics')">${installerDayRing('hours', guarantee ? hours / guarantee : hours / 40, `${Math.floor(minutes / 60)} ч`)}<span><small>Моя неделя</small><b class="iday-num">${guarantee ? `${hours} ч из ${guarantee}` : installerDayHours(minutes)}</b><small>Смотреть часы и заказы</small></span></button>`;
}
function installerDayGenaCard() {
  return `<button type="button" class="iday-card iday-side" onclick="selectAppView('gena')"><img class="iday-gena" src="/landing/rolan-mascot.webp" alt="" width="64" height="64"><span><b>Спросить Гену</b><small>Как резать и клеить, что взять, твои часы и заказы</small></span></button>`;
}
function installerDayForgottenTile() {
  const box = installerDayBox();
  const autoDate = box.day?.autoClosed?.at(-1);
  if (autoDate) return installerDayTile('warn', `<div class="iday-k"><i class="iday-dot iday-warn"></i>Нужно твоё действие</div><h2>День закрыт автоматически — проверьте</h2><div>${installerDayDate(autoDate, 'long')}. Конец поставлен по последней отметке. Если время неверное, исправь его.</div>`, { click: `installerDayGo('fix:${autoDate}')` });
  const date = box.day?.forgotten?.at(-1);
  if (!date) return '';
  return installerDayTile('warn', `<div class="iday-k"><i class="iday-dot iday-warn"></i>Нужно твоё действие</div><h2>Смена не закрыта</h2><div>${installerDayDate(date, 'long')}. Скажи, во сколько закончил.</div>`, { click: `installerDayGo('fix:${date}')` });
}
function installerDayLiveMinutes(day, key) {
  const box = installerDayBox();
  return (day.minutes[key] || 0) + (day.open && day.activity === key ? (Date.now() - box.now) / 60000 : 0);
}
function installerDayTimeline(day) {
  if (!day?.startedAt) return '';
  const finish = day.endedAt ? installerDayClock(day.endedAt) : 'идёт';
  const segments = (day.segments || []).map(piece => {
    const name = piece.activity === 'film' || piece.activity === 'drive' ? (piece.orderLabel || installerDayActivity(piece.activity).name) : installerDayActivity(piece.activity).name;
    const live = day.open && piece === day.segments.at(-1) ? (Date.now() - installerDayBox().now) / 60000 : 0;
    return installerDayLine(`${installerDayClock(piece.from)}–${day.open && piece === day.segments.at(-1) ? 'сейчас' : installerDayClock(piece.to)}`, installerDayShort((piece.minutes || 0) + live), academyEsc(name), installerDayActivity(piece.activity).tone);
  }).join('');
  const now = day.open ? installerDayActivity(day.activity).now : 'День закрыт';
  return `<div class="iday-card" data-iday-timeline>
    <div class="iday-k">Рабочий день</div>
    <div><b>Начал ${installerDayClock(day.startedAt)}</b> · <b>Закончил ${finish}</b></div>
    <div>Всего ${installerDayHours(day.paidMinutes + (day.open ? (Date.now() - installerDayBox().now) / 60000 : 0))}</div>
    <div class="iday-muted">Сейчас: ${academyEsc(now)}</div>
    ${segments}
  </div>`;
}
function installerDayConfirmHtml(kind) {
  const clock = installerDayClock(new Date().toISOString());
  const title = kind === 'start' ? 'Начать рабочий день' : 'Закончить рабочий день';
  return `${installerDayBack(title)}
    <div class="iday-card"><h2>${title}?</h2><div>Время будет ${clock}. Место сохранится с этим нажатием. После конца дня место больше не сохраняется.</div></div>
    ${installerDayButton(kind === 'start' ? `Да, начать в ${clock}` : `Да, закончить в ${clock}`, kind === 'start' ? "installerDayPress({ action: 'start' })" : "installerDayGo('end')")}`;
}

/* ---------- Сегодня ---------- */
function renderInstallerDayToday() {
  const user = currentUser();
  const box = installerDayBox();
  const wait = installerDayNeed('day');
  if (wait) return installerDayPage(wait);
  const day = box.day.day;
  if (box.sub === 'confirm-start' || box.sub === 'confirm-end') return installerDayPage(installerDayConfirmHtml(box.sub.slice(8)));
  if (box.sub.startsWith('fix')) return installerDayPage(installerDayFixHtml(box.sub.slice(4) || box.day.date));
  if (box.sub === 'trip') return installerDayPage(installerDayTripHtml(user));
  if (box.sub === 'windows') return installerDayPage(installerDayWindowsHtml(user));
  if (box.sub === 'site') return installerDayPage(installerDaySiteHtml(user));
  if (day.open && (box.sub === 'end')) return installerDayPage(installerDayEndHtml(user));
  if (day.activity === 'trip') return installerDayPage(installerDayTripHtml(user));
  const orders = installerDayOrders(user);
  const order = orders[0] || null;
  const body = !day.startedAt ? installerDayStartHtml(user, order, orders)
    : day.endedAt ? installerDayClosedHtml(user)
    : installerDayWorkHtml(user, order, orders);
  return installerDayPage(body);
}
/** His own open tasks, the ones without a person too: the same rule as in «Мои задачи». */
function installerDayTasks(user) {
  return (db.tasks || []).filter(task => task.status !== 'done' && (!(task.teamIds || []).length || task.teamIds.includes(user.id)))
    .map(task => ({ task, date: task.dueAt ? taskDueDateKey(task.dueAt, task) : '' }))
    .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || String(a.task.dueAt || '').localeCompare(String(b.task.dueAt || '')));
}
/** Everything he is put on, by day: installs with their work, claims and measurements. */
function installerDayPlan(user) {
  const at = value => ({ date: localDateKey(value), clock: installerDayClock(value) });
  const place = order => academyEsc(orderAddress(order, getClient(order.clientId)) || 'Адрес не внесён');
  const name = order => academyEsc(installerFirstName(getClient(order.clientId)));
  const installs = installerVisibleOrders(user.id)
    .filter(order => (order.installerIds || []).includes(user.id) && order.installationAt && INSTALLER_OPEN_STATUSES.includes(order.status) && order.status !== 'installation_done' && !installerDayLeft(order, user))
    .map(order => ({ ...at(order.installationAt), tone: 'film', kind: 'Монтаж', title: name(order), sub: `${academyEsc(installerDayWork(order, user))}. ${place(order)}`, click: `openOrder('${order.id}')` }));
  const claims = (typeof claimAll === 'function' ? claimAll() : [])
    .filter(({ claim }) => claim.assigneeId === user.id && !claim.archived && ['scheduled', 'in_progress'].includes(claim.status) && claim.scheduledAt)
    .map(({ order, claim }) => ({ date: claimDayKey(claim.scheduledAt), clock: /T/.test(claim.scheduledAt) ? installerDayClock(claim.scheduledAt) : '', tone: 'warn', kind: 'Рекламация', title: name(order), sub: [academyEsc(claim.description || ''), place(order)].filter(Boolean).join('. '), click: `openOrder('${order.id}')` }));
  const measures = (db.orders || []).filter(order => order.measurerId === user.id && order.measurementAt && !measurementHandedInAt(order))
    .map(order => ({ ...at(order.measurementAt), tone: 'hours', kind: 'Замер', title: name(order), sub: place(order), click: `openOrder('${order.id}')` }));
  return [...installs, ...claims, ...measures].filter(item => item.date).sort((a, b) => a.date.localeCompare(b.date) || String(a.clock).localeCompare(String(b.clock)));
}
function installerDayPlanLine(item) {
  return installerDayLine(`${item.clock ? `<b class="iday-at">${item.clock}</b> ` : ''}${item.kind}: ${item.title}`, '', item.sub, item.tone, item.click);
}
function installerDayTaskLine({ task, date }, today) {
  const late = date && date < today;
  return `<label class="iday-line"><i class="iday-dot iday-${late ? 'warn' : 'other'}"></i><span class="iday-line-main"><span>${academyEsc(task.title || 'Задача')}</span><small>${[late ? `Срок был ${installerDayDate(date)}` : '', academyEsc(task.notes || '')].filter(Boolean).join('. ')}</small></span><input type="checkbox" onchange="toggleTaskDone('${task.id}')" aria-label="Сделано: ${academyEsc(task.title || '')}"></label>`;
}
/** What stands before him: today first, then the nearest days, so an empty today still says what comes next. */
function installerDayAheadHtml(user, skipToday) {
  const today = installerDayBox().day.date;
  const plan = installerDayPlan(user), tasks = installerDayTasks(user);
  const now = plan.filter(item => item.date === today && !(skipToday && item.kind === 'Монтаж'));
  const due = tasks.filter(item => item.date && item.date <= today);
  const coming = plan.filter(item => item.date > today), later = tasks.filter(item => item.date > today);
  const dates = [...new Set([...coming, ...later].map(item => item.date))].sort().slice(0, 4);
  const tomorrow = installerDayMoveDate(today, 1);
  const undated = tasks.filter(item => !item.date).slice(0, 5);
  return `${now.length ? `<div class="iday-card" data-iday-today><h3>${skipToday ? 'Ещё сегодня' : 'Объекты на сегодня'}</h3>${now.map(installerDayPlanLine).join('')}</div>` : ''}
    <div class="iday-card" data-iday-tasks><h3>Задачи на сегодня</h3>${due.map(item => installerDayTaskLine(item, today)).join('') || '<div class="iday-muted">Задач на сегодня нет.</div>'}${undated.length ? `<h3>Без срока</h3>${undated.map(item => installerDayTaskLine(item, today)).join('')}` : ''}</div>
    <div class="iday-card" data-iday-ahead><h3>Ближайшие дни</h3>${dates.map(date => `<div class="iday-date">${date === tomorrow ? `Завтра, ${installerDayDate(date)}` : installerDayDate(date, 'long')}</div>${coming.filter(item => item.date === date).map(installerDayPlanLine).join('')}${later.filter(item => item.date === date).map(item => installerDayTaskLine(item, today)).join('')}`).join('') || '<div class="iday-muted">На ближайшие дни пока ничего не назначено.</div>'}<button type="button" class="iday-gh" onclick="selectAppView('calendar')">Весь календарь</button></div>`;
}
function installerDayPlanTile(user, orders) {
  if (!orders.length) return installerDayTile('meal', '<div class="iday-k">Сегодня</div><h2>Объектов на сегодня нет</h2><div>Что впереди, смотри ниже.</div>', { lit: false });
  const first = orders[0], client = getClient(first.clientId);
  const access = projectSiteSummary(first, client);
  const title = typeof fieldVisitTitle === 'function' ? fieldVisitTitle(first, client) : installerFirstName(client);
  const status = first.status === 'installation_accepted' ? 'Принят' : first.status === 'installation_scheduled' ? 'Ждёт принятия' : 'В работе';
  const tone = first.status === 'installation_scheduled' ? 'is-waiting' : 'is-accepted';
  return `<article class="field-task-card iday-visit-card">
    <div class="field-task-card-main">
      <div class="field-task-head"><b class="field-task-time">${academyEsc(installerDayClock(first.installationAt) || '—')}</b><span class="field-task-status ${tone}">${status}</span></div>
      <div class="field-task-kicker">Монтаж сегодня${first.number ? ` · ${academyEsc(first.number)}` : ''}</div>
      <h3>${academyEsc(title)}</h3>
      <div class="field-task-meta">${academyEsc(orderAddress(first, client) || 'Адрес не внесён')}</div>
      <div class="field-task-chips"><span class="field-task-chip">${academyEsc(installerDayWork(first, user))}</span></div>
      ${access ? `<div class="field-task-size">${academyEsc(access)}</div>` : ''}
      ${orders.slice(1).map(order => `<div class="field-task-size"><b>${academyEsc(installerDayClock(order.installationAt) || '—')}</b> ${academyEsc(typeof fieldVisitTitle === 'function' ? fieldVisitTitle(order, getClient(order.clientId)) : installerFirstName(getClient(order.clientId)))} · ${academyEsc(orderAddress(order, getClient(order.clientId)) || 'Адрес не внесён')}</div>`).join('')}
    </div>
  </article>`;
}
/** The working day is started from 8:00 to 18:00 in Los Angeles. The server checks the same hours by its own clock. */
function installerDayStartHours() {
  return installerDayBox().day?.startHours || { from: 8, to: 18 };
}
function installerDayMayStart(now = new Date()) {
  const hour = Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/Los_Angeles' }).format(now));
  const { from, to } = installerDayStartHours();
  return hour >= from && hour < to;
}
function installerDayStartButton() {
  const { from, to } = installerDayStartHours();
  if (!installerDayMayStart()) return `<div class="iday-foot"><button type="button" class="iday-btn" data-iday-next disabled>Начать рабочий день<small>Можно с ${from}:00 до ${to}:00</small></button></div>`;
  return installerDayButton('Начать рабочий день', "installerDayGo('confirm-start')", `Сначала подтверждение. ${installerDaySaved()}`);
}
function installerDayStartHtml(user, order, orders) {
  return `${installerDayForgottenTile()}${installerDayPlanTile(user, orders)}
    ${order ? `<div class="iday-row"><button type="button" class="iday-gh" onclick="installerDayMap(getOrder('${order.id}'))">Маршрут</button><button type="button" class="iday-gh" onclick="openTechnicalSheet('${order.id}')">Наряд</button><button type="button" class="iday-gh" onclick="openCutSheet('${order.id}')">Раскрой</button></div>` : ''}
    ${installerDayAheadHtml(user, orders.length > 0)}
    ${order ? `${installerDayTakeCard(order)}${installerDaySiteCard(order, user)}` : ''}
    ${installerDayWeekCard()}${installerDayGenaCard()}
    ${installerDayStartButton()}`;
}
function installerDayWorkHtml(user, order, orders) {
  const box = installerDayBox(), day = box.day.day;
  const act = installerDayActivity(day.activity);
  const windows = order ? installerDayWindows(order, user) : [];
  const done = windows.filter(item => item.done).length;
  const next = windows.find(item => !item.done);
  const arrived = order && installerDayArrived(order, user);
  const small = (key, sub) => installerDayTile(installerDayActivity(key).tone, `${installerDayActivity(key).name}<small>${sub}</small>`, { small: true, lit: day.activity === key, pressed: day.activity === key, disabled: box.busy, click: day.activity === key ? 'void 0' : `installerDaySwitch('${key}')` });
  const minutes = (key) => installerDayShort(installerDayLiveMinutes(day, key));
  const mealSub = day.minutes.meal || day.activity === 'meal' ? minutes('meal') : day.mealBy ? `начни до ${installerDayClock(day.mealBy)}` : 'не оплачивается';
  const client = order ? installerFirstName(getClient(order.clientId)) : '';
  return `${installerDayForgottenTile()}${installerDayTimeline(day)}${installerDayTile(act.tone, `<div class="iday-k"><i class="iday-dot iday-${act.tone}"></i>${act.now}</div><div>Сейчас ${installerDayShort(installerDayLiveMinutes(day, day.activity))}</div>${box.day.canUndo ? '<button type="button" class="iday-link" onclick="installerDayPress({ action: \'undo_start\' })">Отменить начало</button>' : ''}`)}
    <div class="iday-row iday-tight">${small('film', minutes('film'))}${small('other', minutes('other'))}${small('drive', minutes('drive'))}</div>
    <div class="iday-row iday-tight">${small('rest', minutes('rest'))}${small('meal', mealSub)}</div>
    ${installerDaySiteCard(order, user)}
    ${order ? `<div class="iday-card"><button type="button" class="iday-side" onclick="installerDayGo('windows')">${installerDayRing('film', windows.length ? done / windows.length : 0, windows.length ? `${done} / ${windows.length}` : '—')}<span><small>${academyEsc(client)}, ${academyEsc(orderAddress(order, getClient(order.clientId)) || '')}</small><b class="iday-num">${academyEsc(next?.room.name || (windows.length ? 'Все окна готовы' : 'Окна не внесены'))}</b><small>${next ? `Сейчас ${done + 1}-е окно из ${windows.length}` : 'Список окон'}</small></span></button>
      <div class="iday-chips">${[['Фото до', (order.photos || []).some(photo => photo.category === 'before')], ['Окна', windows.length > 0 && done === windows.length], ['Фото после', !installerAfterPhotoMissing(order)], ['Акт клиента', Boolean(order.actSignedAt)]].map(([name, on]) => `<span><i class="iday-dot iday-${on ? 'film' : 'meal'}"></i>${name}${on ? ' ✓' : ''}</span>`).join('')}</div></div>
    <div class="iday-row"><button type="button" class="iday-gh" onclick="installerDayMap(getOrder('${order.id}'))">Маршрут</button><button type="button" class="iday-gh" onclick="openTechnicalSheet('${order.id}')">Наряд</button><button type="button" class="iday-gh" onclick="openCutSheet('${order.id}')">Раскрой</button></div>
    <div class="iday-row"><button type="button" class="iday-gh" onclick="installerDayPhoto('${order.id}','','before')">Фото до</button><button type="button" class="iday-gh" onclick="installerDayCall('${order.id}')">Менеджер</button><button type="button" class="iday-gh iday-alarm" onclick="installerOpenProblem()">Проблема</button></div>` : installerDayTile('film', `<div class="iday-k">Сегодня</div><h2>Объекты закончены</h2><div>Осталось закрыть день.</div>`, { lit: false })}
    ${installerDayAheadHtml(user, true)}
    ${orders.length > 1 ? `<div class="iday-card"><h3>Дальше сегодня</h3>${orders.slice(1).map(item => installerDayLine(academyEsc(installerFirstName(getClient(item.clientId))), installerDayClock(item.installationAt), academyEsc(orderAddress(item, getClient(item.clientId)) || ''), 'film', `openOrder('${item.id}')`)).join('')}</div>` : ''}
    <div class="iday-row"><button type="button" class="iday-gh" onclick="installerDayGo('trip')"><i class="iday-dot iday-drive"></i>Поездка для компании</button></div>
    ${installerDayGenaCard()}
    ${installerDayNext(order, day, arrived, windows, next)}
    ${installerDayButton('Закончить рабочий день', "installerDayGo('confirm-end')", 'Сначала подтверждение. После конца место больше не сохраняется.')}`;
}
/** One button, one next step. */
function installerDayNext(order, day, arrived, windows, next) {
  if (day.activity === 'meal' || day.activity === 'rest') return installerDayButton(day.activity === 'meal' ? 'Обед закончен, работаю дальше' : 'Отдохнул, работаю дальше', `installerDaySwitch('${arrived ? 'film' : 'other'}')`, installerDaySaved());
  if (!order) return installerDayButton('Подвести итог дня', "installerDayGo('end')");
  if (!arrived) return day.activity === 'drive' && day.orderId === order.id
    ? installerDayButton('Приехал, начинаю работу', `installerDayArrive('${order.id}')`, installerDaySaved())
    : installerDayButton('Поехал на объект', `installerDayLeaveFor('${order.id}')`, installerDaySaved());
  const site = installerDaySiteLeadsNow(order, currentUser());
  if (site) return installerDayButton(site.name, "installerDayGo('site')", 'Порядок на объекте');
  if (day.activity !== 'film' && next) return installerDayButton('Дальше клею плёнку', "installerDaySwitch('film')", installerDaySaved());
  if (next) return installerDayButton('Окно готово, снять фото', `installerDayWindowDone('${order.id}','${next.id}')`, installerDaySaved());
  return installerDayButton('Объект готов', `installerDayObjectDone('${order.id}')`, installerDaySaved());
}
function installerDaySwitch(activity) {
  const user = currentUser();
  const order = installerDayOrders(user)[0];
  return installerDayPress({ action: 'switch', activity, ...(order && installerDayArrived(order, user) ? { order_id: order.id } : {}) });
}
async function installerDayLeaveFor(orderId) {
  if (!await installerDayPress({ action: 'switch', activity: 'drive', order_id: orderId })) return;
  if (getOrder(orderId)?.status === 'installation_scheduled') changeStatus(orderId, 'installation_accepted');
  if (getOrder(orderId)?.status === 'installation_accepted') changeStatus(orderId, 'installation_en_route');
}
async function installerDayArrive(orderId) {
  // The one-mile check, when the owner has it on, answers in its own words.
  if (!await installerGeofenceAct(orderId, 'start')) { alert('Не получилось отметить приезд. Если ты на месте, включи геолокацию и нажми ещё раз.'); return; }
  if (getOrder(orderId)?.status === 'installation_en_route') changeStatus(orderId, 'installation_in_progress');
  save();
  await installerDayPress({ action: 'switch', activity: 'film', order_id: orderId });
}
function installerDayPhoto(orderId, roomId, category) {
  state.photoCategory = category;
  state.photoRoomId = roomId;
  addOrderPhoto(orderId);
}
async function installerDayWindowDone(orderId, windowId) {
  const item = installerDayWindows(getOrder(orderId), currentUser()).find(row => row.id === windowId);
  if (!item || installerDayBox().busy) return;
  // The camera opens first: a phone allows it only straight from the press.
  installerDayPhoto(orderId, item.room.id || '', 'after');
  if (await installerDayPress({ action: 'mark', order_id: orderId, windows: 1, note: `Окно готово: ${item.room.name || 'Комната'}` })) {
    if (!installerDayWindows(getOrder(orderId), currentUser()).find(row => row.id === windowId)?.done) installerToggleWindow(orderId, windowId);
  }
}
async function installerDayObjectDone(orderId) {
  const order = getOrder(orderId);
  if (installerAfterPhotoMissing(order)) {
    const room = (order.measurements?.rooms || []).find(item => !(order.photos || []).some(photo => photo.category === 'after' && (!photo.roomId || photo.roomId === item.id)));
    alert(`Не хватает фото после работы${room?.name ? `: ${room.name}` : ''}. Сними и нажми ещё раз.`);
    installerDayPhoto(orderId, room?.id || '', 'after');
    return;
  }
  if (!await installerGeofenceAct(orderId, 'finish')) { alert('Не получилось отметить конец работы. Проверь геолокацию и нажми ещё раз.'); return; }
  projectMarkMyServicesDone(orderId);
  save();
  await installerDayPress({ action: 'switch', activity: 'other', order_id: orderId, note: 'Объект готов' });
}
function installerDayCall(orderId) {
  const phone = String(getUser(getOrder(orderId)?.managerId)?.phone || '').trim();
  if (!phone) return alert('Телефон менеджера не указан.');
  location.href = `tel:${phone.replace(/[^\d+]/g, '')}`;
}
function installerDayWindowsHtml(user) {
  const order = installerDayOrders(user)[0];
  if (!order) return `${installerDayBack('Окна')}<div class="iday-card iday-muted">Объекта сейчас нет.</div>`;
  const rooms = {};
  installerDayWindows(order, user).forEach(item => { (rooms[item.room.id || item.room.name] = rooms[item.room.id || item.room.name] || { room: item.room, items: [] }).items.push(item); });
  return `${installerDayBack(`Окна, ${academyEsc(installerFirstName(getClient(order.clientId)))}`)}${Object.values(rooms).map(({ room, items }) => `<div class="iday-card"><h3>${academyEsc(room.name || 'Комната')}</h3>${items.map((item, index) => `<label class="iday-line"><span class="iday-line-main"><span>Окно ${academyEsc(item.name || index + 1)}</span><small>${(Number(windowActualAreaSqft(item.win)) || 0).toFixed(1)} ft²</small></span><input type="checkbox" ${item.done ? 'checked' : ''} onchange="installerToggleWindow('${order.id}','${item.id}')" aria-label="Готово"></label>`).join('')}<button type="button" class="iday-gh" onclick="installerDayPhoto('${order.id}','${room.id || ''}','after')">Снять фото комнаты</button></div>`).join('') || '<div class="iday-card iday-muted">Окна этого объекта ещё не внесены.</div>'}`;
}

/* ---------- порядок на объекте ---------- */
/**
 * Owner, 2026-12-26 and 2026-12-28: the client is warned, the crew comes in with shoe covers on, walks round, accepts the
 * glass (chips go to the manager before the work), asks before moving anything, covers the floor and the furniture, and at
 * the end shows the work, says thank you and asks for a review. It leads him and never locks him: he can go on without it.
 * The client never sees his own number, so nothing here dials the client from his phone.
 */
function installerDaySiteSteps() {
  return [
    { code: 'call', name: 'Предупредить клиента', hint: 'Клиент должен знать, что вы едете и во сколько будете. Свой номер ему не показывай.', button: 'Отметить', answers: [['company', 'Позвонил с номера компании'], ['manager', 'Пусть позвонит менеджер']], tell: { manager: 'Менеджер сразу получит сообщение и позвонит клиенту с номера компании.' } },
    { code: 'shoes', name: 'Надеть бахилы', hint: 'До того, как зашёл в дом.', button: 'Надел' },
    { code: 'walk', name: 'Обойти объект', hint: 'Пройдите вместе по всем окнам: комнаты, плёнка, что где клеим. Никого нет, обойди сам.', button: 'Обошли', answers: [['owner', 'С хозяином'], ['person', 'С его человеком'], ['nobody', 'Никого нет']] },
    { code: 'glass', name: 'Принять стекло', hint: 'Осмотри каждое стекло до работы: царапины, сколы, трещины.', button: 'Стекло принял', answers: [['clean', 'Всё чистое'], ['marked', 'Есть дефекты']], ask: { marked: 'Где и что' }, place: 'Гостиная, окно 2: царапина снизу', photo: ['before', 'Снять стекло до работы'],
      tell: { marked: 'Сними каждый скол и царапину. Менеджер сразу получит сообщение и скажет хозяину до начала работы, чтобы это не записали на нас.' } },
    { code: 'move', name: 'Спросить, что можно двигать', hint: 'Мебель, шторы, техника, цветы у окон. Сначала спроси хозяина, потом двигай.', button: 'Отметить', answers: [['yes', 'Можно'], ['nothing', 'Двигать нечего'], ['no', 'Нельзя'], ['away', 'Хозяина нет']],
      tell: { no: 'Не двигай. Закрой вещи плёнкой, а если к окну не подойти, позвони менеджеру.', away: 'Менеджер сразу получит сообщение и спросит хозяина. До ответа ничего не двигай.' } },
    { code: 'floor', name: 'Закрыть пол и мебель', hint: 'Постели защитную плёнку на пол у окон и накрой мебель рядом, чтобы ничего не намокло и не вздулось. Спроси, куда поставить инструменты, и ставь их на плёнку.', button: 'Закрыл' },
    { code: 'show', name: 'Сдать работу', hint: 'Покажи клиенту каждое окно и спроси, принимает ли он работу. Потом сними результат.', button: 'Работу сдал', last: true, answers: [['accepted', 'Принял'], ['remarks', 'Есть замечания'], ['absent', 'Клиента нет']], ask: { remarks: 'Что сказал клиент' }, place: 'Просит протереть окно на кухне', photo: ['after', 'Снять готовую работу'],
      tell: { absent: 'Сними каждое окно. Менеджер отправит клиенту акт, а Зуфар посмотрит работу по фото.' } },
    { code: 'thanks', name: 'Поблагодарить и попросить отзыв', hint: 'Скажи спасибо за заказ и попроси написать отзыв о работе.', button: 'Готово', last: true, answers: [['asked', 'Попросил'], ['absent', 'Клиента нет']] },
  ];
}
function installerDaySiteDone(orderId, code) {
  return (installerDayBox().day?.site?.[orderId] || []).find(item => item.step === code);
}
/** The next step of the order: the ones before work, then the last one when every window is ready. */
function installerDaySiteNext(order, user) {
  if (!order) return null;
  const windows = installerDayWindows(order, user), ready = windows.length > 0 && windows.every(item => item.done);
  return installerDaySiteSteps().find(step => (ready ? step.last : !step.last) && !installerDaySiteDone(order.id, step.code)) || null;
}
/** Does the big button lead by the order now? Not after he chose to go on without it, and not when he already glues. */
function installerDaySiteLeadsNow(order, user) {
  const step = installerDaySiteNext(order, user);
  if (!step || installerDayBox().siteSkip?.[`${order.id}:${step.last ? 'last' : 'first'}`]) return null;
  return step.last || !installerDayWindows(order, user).some(item => item.done) ? step : null;
}
function installerDaySiteAnswer(step, done) {
  return [(step.answers || []).find(([code]) => code === done?.answer)?.[1], done?.note].filter(Boolean).map(academyEsc).join('. ');
}
function installerDaySiteCard(order, user) {
  if (!order) return '';
  const steps = installerDaySiteSteps(), done = steps.filter(step => installerDaySiteDone(order.id, step.code)).length, next = installerDaySiteNext(order, user);
  return `<button type="button" class="iday-card iday-side" data-iday-site onclick="installerDayGo('site')">${installerDayRing('film', done / steps.length, `${done} / ${steps.length}`)}<span><small>Порядок на объекте</small><b class="iday-num">${next ? next.name : done === steps.length ? 'Всё сделано' : 'Дальше окна'}</b><small>Один порядок на бригаду: что отметил один, видят все</small></span></button>`;
}
function installerDaySiteHtml(user) {
  const box = installerDayBox(), order = installerDayOrders(user)[0];
  if (!order) return `${installerDayBack('Порядок на объекте')}<div class="iday-card iday-muted">Объекта сейчас нет.</div>`;
  const steps = installerDaySiteSteps(), next = installerDaySiteNext(order, user);
  const current = steps.find(step => step.code === box.form.step) || next;
  const answer = box.form.answer || '', ask = current?.ask?.[answer], client = getClient(order.clientId);
  const list = steps.map((step, index) => {
    const done = installerDaySiteDone(order.id, step.code);
    return installerDayLine(`${index + 1}. ${step.name}`, done ? `✓ ${installerDayClock(done.at)}` : '', done ? installerDaySiteAnswer(step, done) : '', done ? (['marked', 'remarks'].includes(done.answer) ? 'warn' : 'film') : 'meal', `installerDaySiteOpen('${step.code}')`);
  }).join('');
  const was = current && installerDaySiteDone(order.id, current.code);
  return `${installerDayBack('Порядок на объекте')}
    ${current ? installerDayTile('film', `<div class="iday-k"><i class="iday-dot iday-film"></i>${academyEsc(installerFirstName(client))}, шаг ${steps.findIndex(step => step.code === current.code) + 1} из ${steps.length}</div><h2>${current.name}</h2><div>${current.hint}</div>${was ? `<button type="button" class="iday-link" onclick="installerDaySiteUndo('${order.id}','${current.code}')">Отменить отметку</button>` : ''}`)
      : installerDayTile('film', '<div class="iday-k"><i class="iday-dot iday-film"></i>Порядок на объекте</div><h2>До работы всё сделано</h2><div>Клей окна. Когда закончите, сдай работу клиенту.</div>', { lit: false })}
    ${current?.answers ? installerDayPick('answer', current.answers, '') : ''}
    ${current?.tell?.[answer] ? `<div class="iday-card" data-iday-tell>${current.tell[answer]}</div>` : ''}
    ${ask ? `<div class="iday-card"><label class="iday-field">${ask}<textarea rows="3" maxlength="480" oninput="installerDayForm('note', this.value)" placeholder="${current.place}">${academyEsc(box.form.note || '')}</textarea></label></div>` : ''}
    ${current?.photo ? `<button type="button" class="iday-gh" onclick="installerDayPhoto('${order.id}','','${current.photo[0]}')">${current.photo[1]}</button>` : ''}
    <div class="iday-card">${list}</div>
    ${next ? `<button type="button" class="iday-gh" onclick="installerDaySiteLeave('${order.id}','${next.last ? 'last' : 'first'}')">Продолжить без порядка</button>` : ''}
    ${current ? installerDayButton(current.button, `installerDaySitePress('${order.id}','${current.code}')`, installerDaySaved()) : installerDayButton('К окнам', "installerDayGo('')")}`;
}
function installerDaySiteOpen(code) {
  const box = installerDayBox(), user = currentUser(), order = installerDayOrders(user)[0], done = order && installerDaySiteDone(order.id, code);
  box.form = { step: code, answer: done?.answer || '', note: done?.note || '' };
  installerDayTop();
  render();
}
function installerDaySiteLeave(orderId, part) {
  const box = installerDayBox();
  box.siteSkip = { ...(box.siteSkip || {}), [`${orderId}:${part}`]: true };
  installerDayGo('');
}
async function installerDaySitePress(orderId, code) {
  const box = installerDayBox(), step = installerDaySiteSteps().find(item => item.code === code), answer = box.form.answer || '', note = String(box.form.note || '').trim();
  if (step.answers && !answer) return alert('Выбери ответ.');
  if (step.ask?.[answer] && !note) return alert(`Напиши: ${step.ask[answer].toLowerCase()}.`);
  // The manager tells the client by the photo. A phone with no camera still goes on.
  if (code === 'glass' && answer === 'marked' && !(getOrder(orderId)?.photos || []).some(photo => photo.category === 'before') && !confirm('Фото дефектов нет. Без фото хозяину трудно доказать, что так и было. Отметить без фото?')) return;
  if (!await installerDayPress({ action: 'site', order_id: orderId, step: code, ...(answer ? { answer } : {}), ...(step.ask?.[answer] ? { note } : {}) })) return;
  // The next step stands on the same page; after the last one he is back at the day.
  const order = getOrder(orderId), user = currentUser();
  installerDayGo(installerDayArrived(order, user) && installerDaySiteNext(order, user) ? 'site' : '');
}
async function installerDaySiteUndo(orderId, code) {
  if (await installerDayPress({ action: 'site', order_id: orderId, step: code, done: false })) installerDaySiteOpen(code);
}

/* ---------- поездка для компании ---------- */
function installerDayTripHtml(user) {
  const box = installerDayBox(), going = box.day.day.activity === 'trip';
  if (!box.day.day.open) return `${installerDayBack('Поездка')}<div class="iday-card">Сначала начни день.</div>`;
  const miles = Number(box.form.miles) || 0;
  const rate = box.cabinet?.pay?.pay?.trips?.rate || 0.75;
  return `${going ? '' : installerDayBack('Поездка для компании')}
    ${installerDayTile('drive', `<div class="iday-k"><i class="iday-dot iday-drive"></i>Дорога</div><h2>${going ? 'Поездка для компании идёт' : 'Поездка для компании'}</h2>${going ? `<div class="iday-big" data-iday-clock>${installerDayHours(installerDayPaidNow())}</div>` : ''}<div>Время идёт в смену, мили оплатят отдельно.</div>`)}
    <div class="iday-card"><h3>Что делаю</h3>${installerDayPick('purpose', [['Забираю', 'Забираю'], ['Отвожу', 'Отвожу'], ['Другое', 'Другое']], 'Забираю')}
      <label class="iday-field">Откуда, куда, зачем<input type="text" maxlength="280" value="${academyEsc(box.form.note || '')}" oninput="installerDayForm('note', this.value)" placeholder="Со склада к поставщику за плёнкой"></label></div>
    ${going ? `<div class="iday-row">${installerDayTile('drive', `<label class="iday-field iday-k">Мили, туда и обратно<input type="number" inputmode="decimal" min="0" max="1000" step="0.1" value="${academyEsc(box.form.miles || '')}" oninput="installerDayMiles(this.value)"></label>`, { lit: false })}${installerDayTile('money', `<div class="iday-k">К зарплате</div><div class="iday-mid" data-iday-trip>${installerDayMoney(miles * rate)}</div><div>по $${rate.toFixed(2)} за милю</div>`)}</div>
      ${installerDayButton('Закончить поездку', 'installerDayTripEnd()', installerDaySaved())}`
      : installerDayButton('Начать поездку', 'installerDayTripStart()', installerDaySaved())}`;
}
function installerDayMiles(value) {
  const box = installerDayBox();
  box.form.miles = value;
  const node = document.querySelector('[data-iday-trip]');
  if (node) node.textContent = installerDayMoney((Number(value) || 0) * (box.cabinet?.pay?.pay?.trips?.rate || 0.75));
}
async function installerDayTripStart() {
  const box = installerDayBox(), form = { ...box.form };
  if (await installerDayPress({ action: 'switch', activity: 'trip', purpose: form.purpose || 'Забираю', note: form.note || '' })) { box.sub = ''; box.form = form; render(); }
}
async function installerDayTripEnd() {
  const box = installerDayBox(), user = currentUser(), order = installerDayOrders(user)[0];
  const miles = Number(box.form.miles) || 0;
  if (!(miles > 0)) return alert('Впиши мили по спидометру или карте.');
  const back = order && installerDayArrived(order, user);
  const started = box.day.marks.filter(mark => mark.activity === 'trip').at(-1);
  if (await installerDayPress({ action: 'switch', activity: back ? 'film' : 'other', miles, purpose: box.form.purpose || started?.purpose || 'Забираю', note: box.form.note || started?.note || '', ...(back ? { order_id: order.id } : {}) })) { box.form = {}; box.sub = ''; render(); }
}

/* ---------- итог дня и исправление времени ---------- */
function installerDayBar(minutes) {
  const parts = [['other', minutes.other], ['drive', (minutes.drive || 0) + (minutes.trip || 0)], ['film', minutes.film], ['rest', minutes.rest]].filter(([, value]) => value > 0);
  const total = parts.reduce((sum, [, value]) => sum + value, 0) || 1;
  return `<div class="iday-bar">${parts.map(([tone, value]) => `<i class="iday-${tone}" style="flex:${(value / total).toFixed(3)}"></i>`).join('')}</div>`;
}
function installerDayLines(minutes) {
  return [
    installerDayLine('Плёнка', installerDayShort(minutes.film), '', 'film'),
    installerDayLine('Склад, подготовка, уборка', installerDayShort(minutes.other), '', 'other'),
    installerDayLine('Отдых', installerDayShort(minutes.rest), 'Оплачивается', 'rest'),
    installerDayLine('Дорога', installerDayShort((minutes.drive || 0) + (minutes.trip || 0)), '', 'drive'),
    installerDayLine('Обед', minutes.meal ? installerDayShort(minutes.meal) : 'не было', 'Не оплачивается, если был свободен', 'meal'),
  ].join('');
}
function installerDayEndHtml(user) {
  const box = installerDayBox(), day = box.day.day, today = box.day.date;
  const orders = installerVisibleOrders(user.id).filter(order => { const site = order.siteSessions?.[user.id]; return site?.startedAt && localDateKey(site.startedAt) === today; });
  const photos = orders.reduce((sum, order) => sum + (order.photos || []).filter(photo => photo.category === 'after' && photo.uploadedAt && localDateKey(photo.uploadedAt) === today).length, 0);
  const open = installerDayOrders(user).filter(order => installerDayArrived(order, user));
  return `${installerDayBack('Итог дня')}
    <div class="iday-card"><small>${installerDayDate(today, 'long')}</small><div class="iday-big" data-iday-clock>${installerDayHours(installerDayPaidNow())}</div>${installerDayBar(day.minutes)}${installerDayLines(day.minutes)}</div>
    <div class="iday-card"><h3>Работа за сегодня</h3>${installerDayLine('Фото после работы', String(photos), '', photos ? 'film' : 'meal')}${installerDayLine('Готово окон', String(day.windows || 0), '', day.windows ? 'film' : 'meal')}${open.length ? installerDayLine('Объект ещё не закончен', '', `${academyEsc(installerFirstName(getClient(open[0].clientId)))}: завтра продолжишь с того же окна`, 'warn') : ''}</div>
    ${day.minutes.meal ? `<div class="iday-card"><h3>В обед ты был свободен?</h3>${installerDayPick('mealFree', [['yes', 'Да'], ['no', 'Нет, работал']], '')}</div>` : ''}
    <button type="button" class="iday-gh" onclick="installerDayGo('fix:${today}')">Исправить время</button>
    ${installerDayButton('Закончить день', 'installerDayFinish()', installerDaySaved())}`;
}
async function installerDayFinish() {
  const box = installerDayBox();
  if (box.day.day.minutes.meal && !box.form.mealFree) return alert('Ответь: в обед ты был свободен?');
  const user = currentUser(), order = installerDayOrders(user)[0];
  if (await installerDayPress({ action: 'end', ...(box.form.mealFree ? { meal_free: box.form.mealFree === 'yes' } : {}), ...(order && installerDayArrived(order, user) ? { order_id: order.id } : {}) })) installerDayGo('');
}
function installerDayClosedHtml(user) {
  const box = installerDayBox(), day = box.day.day;
  return `${installerDayForgottenTile()}${installerDayTimeline(day)}${installerDayTile('film', `<div class="iday-k"><i class="iday-dot iday-film"></i>День закрыт</div><div class="iday-big">${installerDayHours(day.paidMinutes)}</div><div>Начал ${installerDayClock(day.startedAt)}. Закончил ${installerDayClock(day.endedAt)}. Место больше не сохраняется.</div>`)}
    <div class="iday-card">${installerDayBar(day.minutes)}${installerDayLines(day.minutes)}</div>
    ${installerDayAheadHtml(user, false)}
    ${installerDayWeekCard()}<button type="button" class="iday-gh" onclick="installerDayGo('fix:${box.day.date}')">Исправить время</button>${installerDayGenaCard()}`;
}
function installerDayFixHtml(date) {
  const box = installerDayBox(), forgotten = box.day.forgotten.includes(date) || (box.day.autoClosed || []).includes(date);
  const kind = box.form.kind || (forgotten || box.day.day.endedAt ? 'end' : 'start');
  const marks = { pending: ['ждёт Зуфара', 'warn'], approved: ['согласен', 'film'], declined: ['не согласовано', 'meal'] };
  const names = { start: 'начало', end: 'конец', meal: 'обед', pay_question: 'вопрос по сумме' };
  return `${installerDayBack('Исправить время')}
    ${forgotten ? installerDayTile('warn', `<div class="iday-k"><i class="iday-dot iday-warn"></i>Нужно твоё действие</div><h2>Смена не закрыта</h2><div>${installerDayDate(date, 'long')}. Во сколько ты закончил?</div>`) : `<div class="iday-card"><h3>${installerDayDate(date, 'long')}</h3>${installerDayPick('kind', [['start', 'Начало'], ['end', 'Конец'], ['meal', 'Обед']], kind)}</div>`}
    <div class="iday-card"><label class="iday-field">${kind === 'start' ? 'Начал в' : kind === 'end' ? 'Закончил в' : 'Обед начал в'}<input type="time" value="${academyEsc(box.form.at || '')}" onchange="installerDayForm('at', this.value)"></label>${kind === 'meal' ? `<label class="iday-field">Обед закончил в<input type="time" value="${academyEsc(box.form.until || '')}" onchange="installerDayForm('until', this.value)"></label>` : ''}</div>
    <div class="iday-card"><h3>Почему</h3>${installerDayPick('reason', [['Забыл нажать', 'Забыл'], ['Не было связи', 'Нет связи'], ['Другое', 'Другое']], '')}${box.form.reason === 'Другое' ? `<label class="iday-field">Что случилось<input type="text" maxlength="280" value="${academyEsc(box.form.note || '')}" oninput="installerDayForm('note', this.value)"></label>` : ''}</div>
    ${box.day.corrections.length ? `<div class="iday-card"><h3>Исправления</h3>${box.day.corrections.map(item => installerDayLine(`${installerDayDate(item.date)}, ${names[item.kind] || ''}`, (marks[item.status] || marks.pending)[0], [item.oldAt ? `Было ${installerDayClock(item.oldAt)}` : '', item.at ? `стало ${installerDayClock(item.at)}` : '', academyEsc(item.reason || '')].filter(Boolean).join(', '), (marks[item.status] || marks.pending)[1])).join('')}</div>` : ''}
    ${installerDayButton('Отправить Зуфару', `installerDaySendFix('${date}','${kind}')`)}`;
}
async function installerDaySendFix(date, kind) {
  const box = installerDayBox(), form = box.form;
  const reason = form.reason === 'Другое' ? String(form.note || '').trim() : form.reason;
  if (!form.at) return alert('Укажи время.');
  if (!reason) return alert('Выбери, почему.');
  await installerDayReview({ date, kind, at: form.at, until: form.until, reason }, 'Отправлено Зуфару. Старое время тоже сохранено.');
}
async function installerDayReview(body, answer) {
  const box = installerDayBox();
  if (box.busy) return;
  box.busy = true; render();
  try {
    installerDayTake(await installerDayFetch('/api/v1/installer-day', { action: 'review', ...body }));
    box.busy = false; box.cabinetKey = '';
    installerDayGo('');
    alert(answer);
  } catch (error) { box.busy = false; render(); alert(error?.message || 'Нет связи. Нажми ещё раз.'); }
}

/* ---------- Зарплата ---------- */
/** Pay is counted by the week, so its filter has the arrows of the CRM's one period filter and no units. */
function installerDayWeekBar(week, today, label, call) {
  const monday = installerDayMoveDate(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7));
  const shift = Math.round((Date.parse(week) - Date.parse(monday)) / 604800000);
  const [year, month, day] = today.split('-').map(Number);
  const arrow = (name, path, days, off) => `<button type="button" class="rp-period-arrow" aria-label="${name}"${off ? ' disabled' : ''} onclick="${call}(${days})"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"></path></svg></button>`;
  return `<div class="rp-period" data-rp-period="installer-week" role="group" aria-label="${label}"><span class="rp-period-label">${label}</span>
    <div class="rp-period-step">${arrow('Назад', 'M15 5l-7 7 7 7', -7)}<span class="rp-period-range" aria-live="polite"><b data-period-label>${crmPeriodLabel('week', shift, new Date(year, month - 1, day, 12))}</b></span>${arrow('Вперёд', 'M9 5l7 7-7 7', 7, shift >= 0)}</div>
    <button type="button" class="rp-period-today"${shift ? '' : ' data-off'} onclick="${call}(${-shift * 7})">Сегодня</button></div>`;
}
function installerDayWeek(days) {
  const box = installerDayBox();
  box.week = installerDayMoveDate(box.week || box.cabinet.week, days);
  box.error = '';
  render();
}
function installerDaySpan(from, to) {
  return from === to ? installerDayDate(from) : from.slice(0, 7) === to.slice(0, 7) ? `${Number(from.slice(8))}–${installerDayDate(to)}` : `${installerDayDate(from)} – ${installerDayDate(to)}`;
}
/** How one row was counted, in the words of the row: 96.9 ft² × $5.00 × 1.2 за сложность ÷ 2 монтажника. */
function installerDayShare(line) {
  if (line.rate == null) return academyEsc(line.note || '');
  const unit = line.unit === 'sq ft' ? 'ft²' : academyEsc(line.unit), crew = Number(line.crew) || 1;
  const split = crew > 1 ? ` ÷ ${installerDayCount(crew, 'монтажник', 'монтажника', 'монтажников')}` : '';
  if (line.manual) return `${line.qty ? `${line.qty} ${unit}. ` : ''}${crew > 1 ? 'Сумма за услугу на бригаду' : 'Сумма за услугу'} ${installerDayMoney(line.total)}${split}`;
  return `${line.qty} ${unit} × ${installerDayMoney(line.rate)}${line.coef && Number(line.coef) !== 1 ? ` × ${line.coef} за сложность` : ''}${split}`;
}
function installerDayObjectTime(item) {
  const rows = (installerDayBox().cabinet?.pay.time || []).filter(row => row.orderId ? row.orderId === item.id : item.number && row.label.includes(item.number));
  const sum = key => rows.reduce((total, row) => total + (Number(row[key]) || 0), 0);
  return { minutes: sum('minutes'), film: sum('film'), drive: sum('drive') };
}
function installerDayTimeSub(row) {
  return [row.film ? `плёнка ${installerDayShort(row.film)}` : '', row.drive ? `дорога ${installerDayShort(row.drive)}` : ''].filter(Boolean).join(', ');
}
function installerDayObjectCard(item) {
  const time = installerDayObjectTime(item);
  return `<div class="iday-card"><h3>${academyEsc(item.client)}${item.number ? `, ${academyEsc(item.number)}` : ''}</h3>${item.address ? `<div class="iday-muted">${academyEsc(item.address)}</div>` : ''}${(item.lines || []).map(line => installerDayLine(academyEsc([line.name, ...(line.films || [])].join(', ')), installerDayMoney(line.amount), installerDayShare(line), 'film')).join('')}${installerDayLine('Твоё время за неделю', time.minutes ? installerDayShort(time.minutes) : 'не отмечено', installerDayTimeSub(time), 'hours')}${installerDayLine('<b>Тебе за объект</b>', installerDayMoney(item.amount), item.closed ? 'Объект закрыт' : 'Работа сделана, ждём закрытия объекта', item.closed ? 'money' : 'warn')}</div>`;
}
/** The rows of a salary: which days of which month, and the count. */
function installerDaySalaryCard(item, running) {
  return `<div class="iday-card"><h3>Оклад</h3>${(item.parts || []).map(part => installerDayLine(installerDaySpan(part.from, part.to), installerDayMoney(part.amount), `${installerDayMoney(part.monthly)} в месяц ÷ ${installerDayCount(part.monthDays, 'день', 'дня', 'дней')} × ${installerDayCount(part.days, 'день', 'дня', 'дней')}`, 'money')).join('')}${installerDayLine('<b>Оклад за неделю</b>', installerDayMoney(item.amount), `Идёт по дням календаря и не зависит от объектов и часов${running ? '. Неделя ещё идёт, оклад посчитан сразу за все дни' : ''}`, 'money')}</div>`;
}
/** Why an extra amount is there: the reason, the object, the day and what it still waits for. */
function installerDayExtraLine(item) {
  const how = item.minimum ? (item.soon ? `Минимум ${installerDayMoney(item.minimum)} в неделю. Пока не хватает ${installerDayMoney(item.soon)}, доплата посчитается после воскресенья` : `Минимум ${installerDayMoney(item.minimum)} в неделю, по сделке вышло ${installerDayMoney(item.piece)}`) : '';
  const written = ['bonus', 'adjustment'].includes(item.kind);
  const sub = [item.why ? `За что: ${academyEsc(item.why)}` : how || (written ? 'Причина не записана, спроси Зуфара' : ''), [academyEsc(item.object), academyEsc(item.address), item.date && !item.minimum ? installerDayDate(item.date) : ''].filter(Boolean).join(', '), item.cash ? 'Уже выдано наличными' : '', item.waits ? 'Ждёт закрытия объекта' : ''].filter(Boolean).join('. ');
  return installerDayLine(academyEsc(item.label), item.soon ? 'пока нет' : installerDayMoney(item.amount), sub, item.waits || item.amount < 0 ? 'warn' : 'money');
}
/** A week without piecework says so. On a salary the objects he worked on are still named, each without a sum. */
function installerDayWorkedCard(pay, onSalary) {
  const worked = pay.worked || [];
  if (!onSalary || !worked.length) return `<div class="iday-card"><h3>Объекты</h3><div class="iday-muted">${onSalary ? 'На этой неделе законченных объектов нет. Сумма за неделю: твой оклад.' : 'На этой неделе законченных объектов нет, сделки в сумме нет.'}</div></div>`;
  return `<div class="iday-card"><h3>Объекты недели</h3>${worked.map(item => {
    const time = installerDayObjectTime(item);
    const works = [...new Set((item.lines || []).map(line => [line.name, ...(line.films || [])].filter(Boolean).join(', ')))];
    return installerDayLine(`${academyEsc(item.client)}${item.number ? `, ${academyEsc(item.number)}` : ''}`, time.minutes ? installerDayShort(time.minutes) : '', [academyEsc(item.address), academyEsc(works.join('; ') || (item.services || []).join(', '))].filter(Boolean).join('. '), 'film', item.id ? `openOrder('${item.id}')` : '');
  }).join('')}<div class="iday-muted">Отдельной суммы за объект нет: у тебя оклад.</div></div>`;
}
function installerDayPayCards(pay) {
  const salary = pay.extras.filter(item => item.kind === 'salary'), extras = pay.extras.filter(item => item.kind !== 'salary');
  const time = pay.time || [], total = time.reduce((sum, row) => sum + row.minutes, 0);
  return `${salary.map(item => installerDaySalaryCard(item, pay.running)).join('')}
    ${pay.objects.map(installerDayObjectCard).join('') || installerDayWorkedCard(pay, salary.length > 0)}
    <div class="iday-card"><h3>Доплаты и вычеты</h3>${extras.map(installerDayExtraLine).join('') || '<div class="iday-muted">На этой неделе доплат и вычетов нет.</div>'}</div>
    <div class="iday-card"><h3>Часы по объектам</h3>${time.length ? time.map(row => installerDayLine(academyEsc(row.label || 'Без объекта: склад, дорога, подготовка'), installerDayShort(row.minutes), installerDayTimeSub(row), row.label ? 'hours' : 'other')).join('') + installerDayLine('<b>Всего за неделю</b>', installerDayShort(total), 'Без обеда', 'hours') : '<div class="iday-muted">Часы на этой неделе не отмечены. Они считаются с кнопки «Начать рабочий день», объект выбираешь, когда выезжаешь на него.</div>'}</div>`;
}
/** What the big sum is made of. It names finished objects only when there are some. */
function installerDayPayMadeOf(pay) {
  const extras = pay.extras.filter(item => item.kind !== 'salary' && !item.waits && item.amount);
  const parts = [pay.extras.some(item => item.kind === 'salary' && item.amount) ? 'оклад' : '', pay.objects.some(item => item.closed) ? 'законченные объекты' : '', extras.some(item => item.amount > 0) ? 'доплаты' : '', extras.some(item => item.amount < 0) ? 'вычеты' : ''].filter(Boolean);
  const text = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} и ${parts.at(-1)}` : parts[0] || '';
  const waits = pay.pending ? `Ещё ${installerDayMoney(pay.pending)} ждёт закрытия объекта` : '';
  return [text ? `${text[0].toUpperCase()}${text.slice(1)}` : waits ? '' : 'На этой неделе начислений нет', waits].filter(Boolean).join('. ');
}
function installerDayPaySum(pay) {
  const sum = list => list.reduce((total, item) => total + (Number(item.amount) || 0), 0);
  const salary = sum(pay.extras.filter(item => item.kind === 'salary')), other = pay.extras.filter(item => item.kind !== 'salary');
  const plus = sum(other.filter(item => item.amount > 0)), minus = sum(other.filter(item => item.amount < 0));
  return `<div class="iday-card"><h3>Из чего сумма</h3>${salary ? installerDayLine('Оклад', installerDayMoney(salary), '', 'money') : ''}${installerDayLine('Сделка по объектам', installerDayMoney(sum(pay.objects)), pay.objects.length ? installerDayCount(pay.objects.length, 'объект', 'объекта', 'объектов') : 'Законченных объектов нет', 'film')}${installerDayLine('Доплаты', installerDayMoney(plus), '', 'money')}${minus ? installerDayLine('Вычеты', installerDayMoney(minus), '', 'warn') : ''}${installerDayLine('<b>Начислено за неделю</b>', installerDayMoney(pay.share))}${pay.pending ? installerDayLine('Из них ждёт закрытия объекта', installerDayMoney(pay.pending), 'Попадёт в выплату, когда объект закроют', 'warn') : ''}${pay.carry ? installerDayLine('Долг с прошлых недель', installerDayMoney(pay.carry), '', 'warn') : ''}${installerDayLine('Выплачено', installerDayMoney(pay.paid), '', 'meal')}${pay.paid ? installerDayLine('<b>Осталось выплатить</b>', installerDayMoney(pay.balance), '', 'money') : ''}</div>`;
}
function renderInstallerDayPay() {
  const box = installerDayBox();
  const wait = installerDayNeed('cabinet');
  const bar = box.cabinet ? installerDayWeekBar(box.week || box.cabinet.week, box.cabinet.today, 'Неделя выплаты', 'installerDayWeek') : '';
  if (wait) return installerDayPage(bar + wait);
  const cabinet = box.cabinet, pay = cabinet.pay, week = pay.pay, hourly = week.hourly;
  if (box.sub === 'question') return installerDayPage(`${installerDayBack('Не согласен с суммой')}<div class="iday-card"><label class="iday-field">Что не так<textarea rows="4" maxlength="280" oninput="installerDayForm('note', this.value)">${academyEsc(box.form.note || '')}</textarea></label></div>${installerDayButton('Отправить Зуфару', 'installerDayAskPay()')}`);
  const soon = (date) => `${installerDayDate(date, 'short')}`;
  // The tile names a payday, so extra pay that still waits for its object stays out of it.
  const extras = pay.extras.filter(item => !item.waits).reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  const second = (week.piece?.topUp || 0) + (week.trips?.total || 0) + extras;
  return installerDayPage(`${bar}
    ${hourly ? `<div class="iday-k iday-over">К выплате${pay.running ? ', неделя ещё идёт' : ''}</div><div class="iday-row">${installerDayTile('money', `<div class="iday-k">${soon(pay.hourlyPaidOn)}</div><div class="iday-mid">${installerDayMoney(hourly.total)}</div><div>за часы</div>`)}${installerDayTile('money', `<div class="iday-k">${soon(pay.piecePaidOn)}</div><div class="iday-mid">${installerDayMoney(second)}</div><div>${extras ? 'сделка, доплаты и поездки' : 'сделка и поездки'}</div>`)}</div>
      <div class="iday-card"><h3>За часы</h3>${installerDayLine(`${hourly.paidHours} ч × ${installerDayMoney(hourly.rate)}`, installerDayMoney(hourly.plain), pay.running ? `Гарантия за неделю ${hourly.guaranteeHours} ч` : 'Гарантия за неделю', 'hours')}${hourly.overtime ? installerDayLine('Сверхурочные', installerDayMoney(hourly.overtime), `${pay.hours.overtime} ч × 1.5${pay.hours.double ? ` и ${pay.hours.double} ч × 2` : ''}`, 'hours') : ''}</div>
      <div class="iday-card"><h3>Сделка</h3>${installerDayLine('Твоя доля за неделю', installerDayMoney(week.piece.share), 'Строки по каждому объекту ниже', 'film')}${week.piece.alreadyByHours ? installerDayLine('Уже оплачено часами', installerDayMoney(-week.piece.alreadyByHours), `${pay.hours.film} ч на плёнке × ${installerDayMoney(hourly.rate)}`) : ''}${week.piece.rest ? installerDayLine('Доплата за отдых', installerDayMoney(week.piece.rest), `${installerDayShort(pay.hours.rest * 60)} по средней ставке`, 'rest') : ''}${installerDayLine('<b>Сверху к часам</b>', installerDayMoney(week.piece.topUp), '', 'money')}</div>`
    : `${installerDayTile('money', `<div class="iday-k">К выплате</div><div class="iday-big">${installerDayMoney(pay.balance)}</div><div>${installerDayPayMadeOf(pay)}</div>`)}
      ${installerDayPaySum(pay)}`}
    ${installerDayPayCards(pay)}
    ${week.trips?.miles ? `<div class="iday-card"><h3>Поездки для компании</h3>${installerDayLine(`${week.trips.miles} миль × ${installerDayMoney(week.trips.rate)}`, installerDayMoney(week.trips.total), 'Возврат расходов на машину', 'drive')}${cabinet.weekDays.flatMap(day => day.trips.map(trip => installerDayLine(installerDayDate(day.date), `${trip.miles} миль`, academyEsc([trip.purpose, trip.note].filter(Boolean).join(', '))))).join('')}</div>` : ''}
    <div class="iday-card iday-muted">Суммы до налогов. Точный расчётный листок выдаёт бухгалтер.</div>
    <button type="button" class="iday-gh" onclick="installerDayGo('question')">Не согласен с суммой</button>`);
}
async function installerDayAskPay() {
  const box = installerDayBox(), note = String(box.form.note || '').trim();
  if (!note) return alert('Напиши, что не так.');
  await installerDayReview({ date: box.cabinet.week, kind: 'pay_question', reason: note }, 'Вопрос ушёл Зуфару.');
}

/* ---------- Аналитика ---------- */
function installerDayPeriodSet(screen, unit, offset) {
  crmPeriodKeep(screen, unit, offset);
  installerDayBox().error = '';
  render();
}
function installerDayBars(cabinet) {
  const days = cabinet.stats.days;
  const sums = (keyOf) => {
    const groups = new Map();
    days.forEach(day => {
      const key = keyOf(day.date), sum = groups.get(key) || {};
      Object.entries(day.minutes).forEach(([name, value]) => { sum[name] = (sum[name] || 0) + value; });
      groups.set(key, sum);
    });
    return groups;
  };
  let columns;
  if (cabinet.range === 'week') {
    const groups = sums(date => date);
    columns = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((label, index) => ({ label, minutes: groups.get(installerDayMoveDate(cabinet.period.from, index)) }));
  } else if (cabinet.range === 'month') {
    const groups = sums(date => Math.floor((Number(date.slice(8)) - 1) / 7));
    columns = ['1–7', '8–14', '15–21', '22–28', '29–31'].slice(0, cabinet.period.to.endsWith('-28') ? 4 : 5).map((label, index) => ({ label, minutes: groups.get(index) }));
  } else if (cabinet.range === 'year') {
    const groups = sums(date => Number(date.slice(5, 7)));
    columns = ['Я', 'Ф', 'М', 'А', 'М', 'И', 'И', 'А', 'С', 'О', 'Н', 'Д'].map((label, index) => ({ label, minutes: groups.get(index + 1) }));
  } else if (cabinet.range === 'all') {
    const groups = sums(date => date.slice(0, 4));
    if (!groups.size) groups.set(cabinet.today.slice(0, 4), {});
    columns = [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([label, minutes]) => ({ label, minutes }));
  } else {
    // One day has nothing to compare with: its hours by the kind of work.
    const minutes = sums(() => 'day').get('day') || {};
    const rows = [['film', minutes.film], ['other', minutes.other], ['drive', (minutes.drive || 0) + (minutes.trip || 0)], ['rest', minutes.rest]].filter(([, value]) => value > 0);
    return rows.map(([tone, value]) => installerDayLine(installerDayActivity(tone).name, `${Math.round(value / 6) / 10} ч`, '', tone)).join('') || '<div class="iday-muted">В этот день часов нет.</div>';
  }
  const parts = (minutes = {}) => [['rest', minutes.rest], ['drive', (minutes.drive || 0) + (minutes.trip || 0)], ['other', minutes.other], ['film', minutes.film]].filter(([, value]) => value > 0);
  const top = Math.max(60, ...columns.map(column => parts(column.minutes).reduce((sum, [, value]) => sum + value, 0)));
  return `<div class="iday-bars" role="img" aria-label="Часы">${columns.map(column => `<div><span>${parts(column.minutes).map(([tone, value]) => `<i class="iday-${tone}" style="height:${Math.max(3, Math.round(value / top * 84))}px"></i>`).join('')}</span><small>${column.label}</small></div>`).join('')}</div>
    <div class="iday-chips">${['film', 'other', 'drive', 'rest'].map(tone => `<span><i class="iday-dot iday-${tone}"></i>${installerDayActivity(tone).name.toLowerCase()}</span>`).join('')}</div>`;
}
function renderInstallerDayStats() {
  const wait = installerDayNeed('cabinet');
  const bar = crmPeriodBar('installer-stats', { label: 'Аналитика за', fallback: 'week', call: 'installerDayPeriodSet', now: payrollLaToday() });
  // The bar stays under the finger while the numbers of the new period are on their way.
  if (wait) return installerDayPage(bar + wait);
  const cabinet = installerDayBox().cabinet, stats = cabinet.stats, rating = cabinet.rating;
  const guarantee = cabinet.pay.pay.hourly?.guaranteeHours;
  const hours = Math.round(stats.paidMinutes / 6) / 10;
  const cell = (tone, name, value, sub) => installerDayTile(tone, `<div class="iday-k">${name}</div><div class="iday-mid">${value}</div><div>${sub}</div>`);
  return installerDayPage(`${bar}
    <div class="iday-row">${cell('hours', 'Часы', `${hours} ч`, cabinet.range === 'week' && cabinet.period.from === cabinet.week && guarantee ? `из ${guarantee} по гарантии` : installerDayCount(stats.days.filter(day => day.paidMinutes > 0).length, 'день', 'дня', 'дней'))}${cell('money', 'Сделка', installerDayMoney(stats.earned), stats.perHour ? `${installerDayMoney(stats.perHour)} за час` : 'до налогов')}</div>
    <div class="iday-row">${cell('film', 'Объекты', String(stats.objects), `${stats.sqft.toLocaleString('en-US')} ft² плёнки`)}${cell('rating', 'Рейтинг', rating.count ? `${Number(rating.average).toFixed(1)} ★` : '—', rating.count ? `${installerDayCount(rating.count, 'отзыв', 'отзыва', 'отзывов')}, переделок ${rating.redone || 0}` : 'Отзывов пока нет')}</div>
    <div class="iday-card"><h3>${{ day: 'Часы за день', week: 'Часы по дням', month: 'Часы по неделям', year: 'Часы по месяцам' }[cabinet.range] || 'Часы по годам'}</h3>${installerDayBars(cabinet)}</div>
    <div class="iday-card"><h3>История заказов</h3>${cabinet.history.map(item => installerDayLine(`${academyEsc(item.client)}, ${academyEsc(item.services[0] || 'монтаж')}`, installerDayMoney(item.amount), [item.doneAt ? installerDayDate(localDateKey(item.doneAt)) : '', item.sqft ? `${item.sqft} ft²` : '', item.services.length > 1 ? `услуг ${item.services.length}` : '', item.closed ? '' : 'ждём закрытия объекта'].filter(Boolean).join(', '), item.closed ? 'film' : 'warn', `openOrder('${item.id}')`)).join('') || '<div class="iday-muted">За это время заказов нет.</div>'}</div>
    <div class="iday-card iday-muted">Рейтинг не меняет зарплату.</div>`);
}

/* ---------- Документы, налоги, академия, Гена, профиль ---------- */
function renderInstallerDayProfile() {
  return `${installerDayPage(`${installerDayTitle('Профиль')}
    <button type="button" class="iday-gh iday-alarm" onclick="installerOpenProblem()">Сообщить о проблеме</button>`)}${renderInstallerProfile()}`;
}
function installerDayPaper(code) {
  return ({
    w4: ['Форма W-4', 'По ней считают налог с твоей зарплаты.', 'Заполни форму W-4 на сайте налоговой (IRS) или возьми бланк у Зуфара и отдай бухгалтеру. Когда бухгалтер её получит, здесь появится отметка.'],
    de4: ['DE 4', 'То же самое для Калифорнии.', 'Заполни форму DE 4 на сайте EDD или возьми бланк у Зуфара и отдай бухгалтеру.'],
    contract: ['Договор', 'Условия работы и оплаты.', 'Договор даёт Зуфар. Прочитай, задай вопросы и подпиши.'],
    i9: ['Право на работу, I-9', 'Документы показывают лично, фото в CRM не нужно.', 'Покажи документы Зуфару лично. Фото в CRM не загружай.'],
    w2: ['W-2', 'Итог за год для твоей декларации.', 'Компания выдаёт W-2 до 31 января. Делать ничего не нужно.'],
  })[code] || [code, '', ''];
}
/** The papers of one section: what is missing stands on top, each line says how to hand it in. */
function installerDayPapersPage(title, codes, extra) {
  const wait = installerDayNeed('cabinet');
  if (wait) return installerDayPage(`${installerDayTitle(title)}${wait}`);
  const cabinet = installerDayBox().cabinet;
  const papers = codes.map(code => cabinet.papers.find(paper => paper.code === code)).filter(Boolean);
  const need = papers.filter(paper => paper.status === 'missing' && paper.code !== 'w2');
  const words = { w4: ['сдан', 'нужно сдать'], de4: ['сдан', 'нужно сдать'], w2: ['выдан', 'ещё не выдан'], contract: ['подписан', 'не подписан'], i9: ['проверено', 'нужно показать'] };
  const line = (paper) => {
    const [name, about] = installerDayPaper(paper.code), done = paper.status === 'done';
    return installerDayLine(`${name}${paper.year ? ` за ${paper.year} год` : ''}`, words[paper.code][done ? 0 : 1], about, done ? 'film' : paper.code === 'w2' ? 'meal' : 'warn', `installerDayPaperHelp('${paper.code}')`);
  };
  const first = need[0] && installerDayPaper(need[0].code);
  return installerDayPage(`${installerDayTitle(title)}
    ${first ? installerDayTile('warn', `<div class="iday-k"><i class="iday-dot iday-warn"></i>Нужно от тебя: ${need.length}</div><h2>${first[0]}</h2><div>${first[1]}</div><button type="button" class="iday-gh" onclick="installerDayPaperHelp('${need[0].code}')">Как сдать</button>`) : installerDayTile('film', `<div class="iday-k"><i class="iday-dot iday-film"></i>${title}</div><h2>Всё сдано</h2><div>От тебя ничего не нужно.</div>`)}
    <div class="iday-card">${papers.map(line).join('')}</div>
    ${extra(cabinet)}`);
}
function renderInstallerDayDocuments() {
  return installerDayPapersPage('Документы', ['contract', 'i9'], cabinet => `<div class="iday-card"><h3>Зарплата</h3>${installerDayLine('Расчёт за неделю', 'открыть ›', `${installerDayDate(cabinet.week)} – ${installerDayDate(installerDayMoveDate(cabinet.week, 6))}, до налогов`, 'money', "selectAppView('payroll')")}</div>
    <div class="iday-card iday-muted">Фото удостоверения в CRM не хранится. Страховку и сертификаты добавляй в профиле.</div>`);
}
function renderInstallerDayTaxes() {
  return installerDayPapersPage('Налоги', ['w4', 'de4', 'w2'], () => '<div class="iday-card iday-muted">Номер SSN в CRM не хранится.</div>');
}
function installerDayPaperHelp(code) {
  alert(installerDayPaper(code)[2]);
}
/** One Academy: the lesson for his nearest object on top, the company's whole Academy under it. */
function renderInstallerDayAcademy() {
  const user = currentUser();
  if (!state.academyRole) state.academyRole = 'installer';
  const orders = installerDayOrders(user);
  const next = orders[0] || installerVisibleOrders(user.id).filter(order => INSTALLER_OPEN_STATUSES.includes(order.status) && order.installationAt).sort((a, b) => String(a.installationAt).localeCompare(String(b.installationAt)))[0];
  const lessons = academyLessons();
  const names = next ? installerDayWork(next, user).toLowerCase() : '';
  const direction = /смарт|smart/.test(names) ? 'smart' : /(^|[^а-яё])защит|safety|security/.test(names) ? 'protective' : '';
  const today = lessons.find(item => item.direction === direction) || lessons[0];
  const video = today ? academyVideoLinks()[today.id] || '' : '';
  return `${installerDayPage(`${today ? installerDayTile('hours', `<div class="iday-k"><i class="iday-dot iday-hours"></i>${next ? 'К ближайшему объекту' : 'Начни с этого'}</div><h2>${academyEsc(today.title)}</h2><div>${academyEsc(today.outcome)}</div><ul>${today.checklist.map(text => `<li>${academyEsc(text)}</li>`).join('')}</ul>${/^https:\/\//.test(video) ? `<a class="iday-gh" href="${academyEsc(video)}" target="_blank" rel="noopener">Смотреть видео</a>` : ''}`) : ''}
    <div class="iday-card iday-muted">Учёба по заданию компании идёт в рабочие часы и оплачивается.</div>`)}${renderAcademy()}`;
}
function renderInstallerDayGena() {
  const box = installerDayBox();
  const start = ['Как снять плёнку без следов?', 'Что взять на ближайший объект?', 'Сколько у меня часов на этой неделе?', 'Какие документы я ещё не сдал?'];
  return installerDayPage(`${installerDayTitle('Гена')}
    <div class="iday-card iday-side"><img class="iday-gena" src="/landing/rolan-mascot.webp" alt="" width="64" height="64"><span><b>Помогу с работой</b><small>Резка и монтаж, твои заказы, часы, зарплата и документы. Цены клиентов и дела компании знает Зуфар.</small></span></div>
    <div class="iday-chat" role="log">${box.chat.map(item => `<div class="iday-say${item.role === 'user' ? ' iday-mine' : ''}">${academyEsc(item.text).replace(/\n/g, '<br>')}</div>`).join('')}${box.asking ? '<div class="iday-say" role="status">Думаю…</div>' : ''}</div>
    ${box.chat.length ? '' : `<div class="iday-start">${start.map(text => `<button type="button" class="iday-gh" onclick="installerDayAsk('${text}')">${text}</button>`).join('')}</div>`}
    <form class="iday-ask" onsubmit="event.preventDefault();installerDayAsk(this.elements.question.value)"><input name="question" type="text" maxlength="500" autocomplete="off" value="${academyEsc(box.form.question || '')}" oninput="installerDayForm('question', this.value)" placeholder="Спроси Гену" aria-label="Вопрос Гене" style="${document.documentElement.getAttribute('data-rp-crm-theme') === 'emerald' ? 'background:#0d3a32;color:#f4fff9' : 'background:#fff;color:#004d4f'}"><button type="submit" class="iday-btn"${box.asking ? ' disabled' : ''}>Спросить</button></form>`);
}
async function installerDayAsk(question) {
  const box = installerDayBox(), text = String(question || '').trim();
  if (!text || box.asking) return;
  const history = box.chat.slice(-8);
  box.chat.push({ role: 'user', text });
  box.form.question = ''; box.asking = true; render();
  try {
    const data = await installerDayFetch('/api/v1/ai/installer', { question: text, history });
    box.chat.push({ role: 'assistant', text: data.answer });
  } catch (error) { box.chat.push({ role: 'assistant', text: error?.message || 'Нет связи. Спроси ещё раз.' }); }
  box.asking = false; render();
  try { document.querySelector('.iday-chat')?.lastElementChild?.scrollIntoView({ block: 'nearest' }); } catch (error) { /* the place on the page only */ }
}

/* ---------- the owner's side: who works now, the days that need his word, hours and money of the week ---------- */
function installerDayTeamBox() {
  if (!state.installerDayTeam) state.installerDayTeam = { data: null, week: '', loading: false, error: '', busy: false, sub: '', form: {} };
  return state.installerDayTeam;
}
async function installerDayTeamLoad() {
  const box = installerDayTeamBox(), week = box.week;
  if (box.loading) return;
  box.loading = true;
  try {
    const data = await installerDayFetch(`/api/v1/installer-day/team${week ? `?week=${encodeURIComponent(week)}` : ''}`);
    if (box.week === week) { box.data = data; box.week = data.week; }
    box.error = '';
  } catch (error) { box.error = error?.message || 'Нет связи. Нажми ещё раз.'; }
  box.loading = false;
  // He went on to another week while this one was loading.
  if (!box.error && box.week !== week && box.week !== box.data?.week) return installerDayTeamLoad();
  render();
}
function installerDayTeamGo(sub) {
  const box = installerDayTeamBox();
  box.sub = sub; box.form = {};
  installerDayTop();
  render();
}
function installerDayTeamSet(key, value, redraw) {
  installerDayTeamBox().form[key] = value;
  if (redraw) render();
}
function installerDayTeamWeek(days) {
  const box = installerDayTeamBox();
  box.week = installerDayMoveDate(box.week || box.data.week, days); box.error = '';
  installerDayTeamLoad();
  render();
}
async function installerDayTeamSend(body, back) {
  const box = installerDayTeamBox();
  if (box.busy) return;
  box.busy = true; render();
  try {
    await installerDayFetch('/api/v1/installer-day/team', body);
    if (back) { box.sub = ''; box.form = {}; }
    box.busy = false;
    await installerDayTeamLoad();
  } catch (error) { box.busy = false; render(); alert(error?.message || 'Нет связи. Нажми ещё раз.'); }
}
function installerDayTeamMan(userId) {
  return installerDayTeamBox().data?.installers.find(item => item.userId === userId);
}
function installerDayTeamAsk(review) {
  const what = { start: 'начал', end: 'закончил', meal: 'обед' }[review.kind];
  if (review.kind === 'pay_question') return `Вопрос по сумме: ${academyEsc(review.reason || '')}`;
  return `Просит исправить: ${what} ${review.oldAt ? `не в ${installerDayClock(review.oldAt)}, а ` : ''}в ${installerDayClock(review.at)}${review.until ? ` до ${installerDayClock(review.until)}` : ''}. ${academyEsc(review.reason || '')}`;
}
function installerDayTeamButtons(man, day) {
  const busy = installerDayTeamBox().busy ? ' disabled' : '';
  const act = (label, body, on) => `<button type="button" class="iday-gh${on ? ' iday-on' : ''}"${busy} onclick="installerDayTeamSend(${academyEsc(JSON.stringify(body))}, true)">${label}</button>`;
  const review = day.reviews[0];
  if (review) return `<div class="iday-row">${act(review.kind === 'pay_question' ? 'Разобрался' : 'Согласен', { action: 'decide', review_id: review.id, decision: 'approved' }, true)}${review.kind === 'pay_question' ? '' : act('Не согласен', { action: 'decide', review_id: review.id, decision: 'declined' })}</div>`;
  const fix = `<button type="button" class="iday-gh" onclick="installerDayTeamGo('fix|${man.userId}|${day.date}')">Исправить</button>`;
  return `<div class="iday-row">${day.forgotten ? '' : act('Подтвердить', { action: 'review', user_id: man.userId, date: day.date, kind: 'confirm' }, true)}${fix}</div>`;
}
function installerDayTeamReasons(day) {
  const lines = [...day.reviews.map(installerDayTeamAsk), ...day.warnings.filter(item => item.code !== 'correction_waiting').map(item => academyEsc(item.text))];
  return lines.length ? lines : [day.forgotten ? 'Не нажал «Закончить день»' : ''];
}
function installerDayMarkName(mark) {
  if (mark.kind === 'start') return 'Начал день';
  if (mark.kind === 'end') return 'Закончил день';
  if (mark.kind === 'switch') return installerDayActivity(mark.activity).now;
  return 'Отметка на объекте';
}
function installerDayTeamRouteHtml(man, day) {
  const back = `<div class="iday-head"><button type="button" class="iday-gh iday-back" onclick="installerDayTeamGo('')" aria-label="Назад">‹</button><h2>Маршрут дня</h2></div>`;
  const reasons = installerDayTeamReasons(day);
  const marks = day.marks.map((mark) => {
    const where = [mark.order, mark.purpose, mark.note].filter(Boolean).map(academyEsc).join(', ');
    const place = mark.placed ? (mark.awayMiles > 1 ? `В ${Math.round(mark.awayMiles * 10) / 10} милях от места` : 'На месте') : 'Место телефон не передал';
    const click = mark.placed ? `window.open('https://www.google.com/maps?q=${Number(mark.latitude)},${Number(mark.longitude)}','_blank','noopener')` : '';
    return installerDayLine(`<b class="iday-at">${installerDayClock(mark.at)}</b> ${installerDayMarkName(mark)}`, click ? 'карта ›' : '', [where, place].filter(Boolean).join('. '), mark.activity ? installerDayActivity(mark.activity).tone : 'other', click);
  }).join('');
  return `${back}
    ${installerDayTile('warn', `<div class="iday-k"><i class="iday-dot iday-warn"></i>${installerDayDate(day.date, 'long')}, ${academyEsc(installerFirstName({ name: man.name }))}</div>${reasons.map((text, index) => index ? `<div>${text}</div>` : `<h2>${text}</h2>`).join('')}<div>Часы идут как обычно, CRM сама их не убирает.</div>`)}
    <div class="iday-card"><h3>Отметки</h3>${marks || '<div class="iday-muted">Отметок в этот день нет.</div>'}</div>
    <div class="iday-card"><h3>Часы: ${installerDayShort(day.row.paidMinutes)}</h3>${installerDayBar(day.row.minutes)}${installerDayLines(day.row.minutes)}</div>
    <div class="iday-card iday-muted">Место сохраняется только при нажатии кнопки. После «Закончить день» ничего не сохраняется.</div>
    ${installerDayTeamButtons(man, day)}`;
}
function installerDayTeamFixHtml(man, date) {
  const box = installerDayTeamBox(), form = box.form, kind = form.kind || 'end';
  const pick = (key, options, current) => `<div class="iday-row">${options.map(([value, label]) => `<button type="button" class="iday-gh${current === value ? ' iday-on' : ''}" aria-pressed="${current === value}" onclick="installerDayTeamSet('${key}','${value}',true)">${label}</button>`).join('')}</div>`;
  return `<div class="iday-head"><button type="button" class="iday-gh iday-back" onclick="installerDayTeamGo('day|${man.userId}|${date}')" aria-label="Назад">‹</button><h2>Исправить день</h2></div>
    <div class="iday-card"><h3>${academyEsc(man.name)}, ${installerDayDate(date)}</h3>${pick('kind', [['start', 'Начало'], ['end', 'Конец'], ['meal', 'Обед']], kind)}
      <label class="iday-field">${kind === 'start' ? 'Начал в' : kind === 'end' ? 'Закончил в' : 'Обед начал в'}<input type="time" value="${academyEsc(form.at || '')}" onchange="installerDayTeamSet('at', this.value)"></label>
      ${kind === 'meal' ? `<label class="iday-field">Обед закончил в<input type="time" value="${academyEsc(form.until || '')}" onchange="installerDayTeamSet('until', this.value)"></label>` : ''}
      <label class="iday-field">Почему<input type="text" maxlength="280" value="${academyEsc(form.reason || '')}" oninput="installerDayTeamSet('reason', this.value)"></label></div>
    <div class="iday-card iday-muted">Старое время останется в записи, монтажник увидит обе цифры и причину.</div>
    <button type="button" class="iday-btn"${box.busy ? ' disabled' : ''} onclick="installerDayTeamFix('${man.userId}','${date}','${kind}')">Сохранить</button>`;
}
function installerDayTeamFix(userId, date, kind) {
  const form = installerDayTeamBox().form;
  if (!form.at) return alert('Укажи время.');
  if (!String(form.reason || '').trim()) return alert('Напиши причину: монтажник её увидит.');
  installerDayTeamSend({ action: 'review', user_id: userId, date, kind, at: form.at, until: form.until, reason: form.reason }, true);
}
function installerDayTeamTermsHtml(man) {
  const box = installerDayTeamBox(), form = box.form, last = man.terms.at(-1);
  const weeks = [0, 7].map(days => installerDayMoveDate(box.data.today, days)).map((date) => { const day = new Date(`${date}T12:00:00Z`).getUTCDay(); return installerDayMoveDate(date, -((day + 6) % 7)); });
  const start = form.startsOn || weeks[1];
  return `<div class="iday-head"><button type="button" class="iday-gh iday-back" onclick="installerDayTeamGo('')" aria-label="Назад">‹</button><h2>Условия: ${academyEsc(installerFirstName({ name: man.name }))}</h2></div>
    <div class="iday-card"><label class="iday-field">Ставка за час, $<input type="number" inputmode="decimal" min="1" step="0.5" value="${academyEsc(form.rate ?? (last ? last.hourlyRate : ''))}" oninput="installerDayTeamSet('rate', this.value)"></label>
      <label class="iday-field">Гарантия, часов в неделю<input type="number" inputmode="decimal" min="0" max="40" step="1" value="${academyEsc(form.hours ?? (last ? last.weeklyHours : 40))}" oninput="installerDayTeamSet('hours', this.value)"></label>
      <div class="iday-field">С какой недели</div><div class="iday-row">${weeks.map(date => `<button type="button" class="iday-gh${start === date ? ' iday-on' : ''}" aria-pressed="${start === date}" onclick="installerDayTeamSet('startsOn','${date}',true)">${installerDayDate(date)}</button>`).join('')}</div></div>
    ${man.terms.length ? `<div class="iday-card"><h3>Было</h3>${man.terms.map(item => installerDayLine(`С ${installerDayDate(item.startsOn)}`, `${installerDayMoney(item.hourlyRate)} в час`, `${item.weeklyHours} ч в неделю`)).join('')}</div>` : '<div class="iday-card iday-muted">Пока ставки нет, монтажник получает сделку, как сейчас.</div>'}
    <button type="button" class="iday-btn"${box.busy ? ' disabled' : ''} onclick="installerDayTeamTerms('${man.userId}','${start}')">Сохранить</button>`;
}
function installerDayTeamTerms(userId, startsOn) {
  const form = installerDayTeamBox().form, last = installerDayTeamMan(userId).terms.at(-1);
  installerDayTeamSend({ action: 'terms', user_id: userId, hourly_rate: form.rate ?? last?.hourlyRate, weekly_hours: form.hours ?? last?.weeklyHours ?? 40, starts_on: startsOn }, true);
}
function installerDayTeamPapersHtml(man) {
  const busy = installerDayTeamBox().busy ? ' disabled' : '';
  return `<div class="iday-head"><button type="button" class="iday-gh iday-back" onclick="installerDayTeamGo('')" aria-label="Назад">‹</button><h2>Документы: ${academyEsc(installerFirstName({ name: man.name }))}</h2></div>
    <div class="iday-card">${man.papers.map(paper => `<label class="iday-line"><span class="iday-line-main"><span>${installerDayPaper(paper.code)[0]}${paper.year ? ` за ${paper.year} год` : ''}</span><small>${paper.markedOn ? `Отмечено ${installerDayDate(paper.markedOn)}` : 'Ещё нет'}</small></span><input type="checkbox"${paper.status === 'done' ? ' checked' : ''}${busy} onchange="installerDayTeamSend({ action: 'paper', user_id: '${man.userId}', paper: '${paper.code}', done: this.checked })"></label>`).join('')}</div>
    <div class="iday-card iday-muted">Здесь только отметка. Номер SSN, удостоверение и сам I-9 держи у себя или у бухгалтера, в CRM их не загружай.</div>`;
}
function installerDayTeamCsv() {
  const data = installerDayTeamBox().data;
  const cell = value => { const text = String(value ?? ''); return `"${(/^[=+\-@]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`; };
  const hours = minutes => (Number(minutes || 0) / 60).toFixed(2);
  const lines = [['Имя', 'Дата', 'Начал', 'Закончил', 'К оплате, ч', 'Плёнка, ч', 'Другая работа, ч', 'Дорога, ч', 'Отдых, ч', 'Обед, ч', 'Мили для компании', 'Проверено']];
  data.installers.forEach((man) => {
    man.weekDays.forEach(day => lines.push([man.name, day.date, installerDayClock(day.startedAt), installerDayClock(day.endedAt), hours(day.paidMinutes), hours(day.minutes.film), hours(day.minutes.other), hours(day.minutes.drive + day.minutes.trip), hours(day.minutes.rest), hours(day.minutes.meal), day.tripMiles, day.confirmed ? 'да' : '']));
    lines.push([man.name, `Неделя с ${data.week}`, '', '', man.money.hours.paid, `обычных ${man.money.hours.regular}`, `по 1.5: ${man.money.hours.overtime}`, `по 2: ${man.money.hours.double}`]);
  });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([`\uFEFF${lines.map(line => line.map(cell).join(',')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' }));
  link.download = `chasy-${data.week}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
function installerDayTeamStatus(man) {
  const now = man.status, activity = now.activity ? installerDayActivity(now.activity) : null;
  const text = now.open ? [activity?.now, now.order].filter(Boolean).map(academyEsc).join(', ') : now.endedAt ? `Закончил в ${installerDayClock(now.endedAt)}` : 'День ещё не начат';
  const span = now.startedAt ? `Начал ${installerDayClock(now.startedAt)} · Закончил ${now.endedAt ? installerDayClock(now.endedAt) : now.open ? 'идёт' : '—'}` : '';
  return installerDayTile(now.open ? activity?.tone || 'other' : 'rest', `<div class="iday-k">${academyEsc(man.name)}</div><div class="iday-mid">${now.startedAt ? installerDayHours(now.minutes) : 'Не на смене'}</div><div>${text}</div>${span ? `<small>${span}${now.windows ? `, готово: ${installerDayCount(now.windows, 'окно', 'окна', 'окон')}` : ''}</small>` : ''}`, { lit: now.open });
}
function installerDayTeamManHtml(man) {
  const money = man.money, hourly = money.pay.hourly, extras = Number(man.extras) || 0, waits = Number(man.extrasWait) || 0, second = (money.pay.piece?.topUp || 0) + (money.pay.trips?.total || 0);
  const minutes = man.weekDays.reduce((sum, day) => { Object.keys(day.minutes).forEach((key) => { sum[key] = (sum[key] || 0) + day.minutes[key]; }); return sum; }, { film: 0, other: 0, drive: 0, trip: 0, rest: 0, meal: 0 });
  const missing = man.papers.filter(paper => paper.status === 'missing' && paper.code !== 'w2').length;
  return `<div class="iday-card"><h3>${academyEsc(man.name)}</h3>
    <div class="iday-side">${installerDayRing('hours', hourly?.guaranteeHours ? money.hours.paid / hourly.guaranteeHours : money.hours.paid / 40, `${money.hours.paid} ч`)}<span><b>Неделя: ${money.hours.paid} ч</b><small>${money.hours.overtime || money.hours.double ? `Сверхурочных ${money.hours.overtime + money.hours.double} ч` : 'Без сверхурочных'}. ${man.rating.count ? `Оценка клиентов ${man.rating.average} из 5, отзывов: ${man.rating.count}` : 'Оценок пока нет'}</small></span></div>
    ${installerDayBar(minutes)}
    ${hourly ? installerDayLine('За часы', installerDayMoney(hourly.total), `К выплате ${installerDayDate(money.hourlyPaidOn, 'short')}`, 'hours') + installerDayLine('Сделка сверху и поездки', installerDayMoney(second), `К выплате ${installerDayDate(money.piecePaidOn, 'short')}`, 'money') : installerDayLine('Начислено за неделю', installerDayMoney(man.share), extras ? `Объекты ${installerDayMoney(man.share - extras)}, доплаты ${installerDayMoney(extras)}. Ставка за час не задана` : 'Ставка за час ещё не задана', 'money')}
    ${hourly && extras - waits > 0.004 ? installerDayLine('Доплаты', installerDayMoney(extras - waits), `К выплате ${installerDayDate(money.piecePaidOn, 'short')}`, 'money') : ''}
    ${hourly && waits ? installerDayLine('Доплаты', installerDayMoney(waits), 'Ждёт закрытия объекта', 'warn') : ''}
    ${installerDayLine('Условия', hourly ? `${installerDayMoney(hourly.rate)} в час` : 'задать ›', '', '', `installerDayTeamGo('terms|${man.userId}')`)}
    ${installerDayLine('Документы', missing ? `не хватает: ${missing}` : 'всё есть', '', missing ? 'warn' : 'film', `installerDayTeamGo('papers|${man.userId}')`)}</div>`;
}
/** The client was not there and has not signed yet: the owner looks at the photos. It is a note for him, it holds no pay. */
function installerDaySiteWaits(site) {
  return site.steps.some(item => item.step === 'show' && item.answer === 'absent') && !getOrder(site.orderId)?.actSignedAt;
}
/** How the crew goes by the order on each object of the week. Marks on the glass and the client's remarks come first. */
function installerDayTeamSitesHtml(data) {
  const steps = installerDaySiteSteps(), alarm = site => site.steps.some(item => ['marked', 'remarks'].includes(item.answer)) || installerDaySiteWaits(site);
  const sites = [...(data.sites || [])].sort((a, b) => Number(alarm(b)) - Number(alarm(a)));
  if (!sites.length) return '';
  return `<h2 class="iday-title">Порядок на объектах</h2><div class="iday-grid">${sites.map(site => `<div class="iday-card" data-iday-sites><h3>${academyEsc(site.order || 'Объект')}</h3><small>${academyEsc(site.by)}, ${installerDayDate(localDateKey(site.steps.at(-1).at))}. Сделано ${site.steps.length} из ${steps.length}</small>${installerDaySiteWaits(site) ? installerDayLine('Ждёт подтверждения', 'по фото', 'Клиента не было, акт не подписан. Посмотри фото готовой работы в проекте. Сделка за работу считается и без акта.', 'warn') : ''}${steps.map((step) => {
    const done = site.steps.find(item => item.step === step.code);
    return installerDayLine(step.name, done ? installerDayClock(done.at) : 'нет', done ? installerDaySiteAnswer(step, done) : '', done ? (['marked', 'remarks'].includes(done.answer) ? 'warn' : 'film') : 'meal');
  }).join('')}<button type="button" class="iday-gh" onclick="openOrder('${academyEsc(site.orderId)}')">Открыть проект</button></div>`).join('')}</div>`;
}
function renderInstallerDayTeam() {
  const box = installerDayTeamBox(), data = box.data;
  const wide = body => `<section id="iday" class="iday iday-wide">${body}</section>`;
  if (box.error) return wide(`<div class="iday-card"><h3>${academyEsc(box.error)}</h3><button type="button" class="iday-gh" onclick="installerDayTeamBox().error='';installerDayTeamLoad()">Попробовать ещё раз</button></div>`);
  if (!data) { if (!box.loading) setTimeout(() => installerDayTeamLoad(), 0); return wide('<div class="iday-card iday-muted" role="status">Загружаю дни монтажников…</div>'); }
  const now = `<div class="iday-grid">${data.installers.map(installerDayTeamStatus).join('') || '<div class="iday-card iday-muted">Монтажников пока нет.</div>'}</div>`;
  if (!data.owner) return wide(`${now}${installerDayTeamSitesHtml(data)}`);
  const [sub, userId, date] = box.sub.split('|'), man = userId && installerDayTeamMan(userId);
  const day = man && man.disputed.find(item => item.date === date);
  if (sub === 'day' && day) return installerDayPage(installerDayTeamRouteHtml(man, day));
  if (sub === 'fix' && man) return installerDayPage(installerDayTeamFixHtml(man, date));
  if (sub === 'terms' && man) return installerDayPage(installerDayTeamTermsHtml(man));
  if (sub === 'papers' && man) return installerDayPage(installerDayTeamPapersHtml(man));
  const disputed = data.installers.flatMap(item => item.disputed.map(one => ({ man: item, day: one }))).sort((a, b) => b.day.date.localeCompare(a.day.date));
  const auto = data.owner ? `<div class="iday-card"><h3>Автозакрытие дня</h3><div>Если день не закрыт, с 8:00 следующего утра он закрывается по последней отметке. Оплата от этого сама не меняется.</div><button type="button" class="iday-gh${data.autoClose ? ' iday-on' : ''}" onclick="installerDayTeamSend({ action: 'auto_close', on: ${data.autoClose ? 'false' : 'true'} })">${data.autoClose ? 'Включено' : 'Выключено'}</button></div>` : '';
  return wide(`${now}${auto}
    ${installerDayTeamSitesHtml(data)}
    ${disputed.length ? `<h2 class="iday-title">Спорные дни: ${disputed.length}</h2><div class="iday-grid">${disputed.map(item => `<div class="iday-card" data-iday-disputed><button type="button" class="iday-line" onclick="installerDayTeamGo('day|${item.man.userId}|${item.day.date}')"><i class="iday-dot iday-warn"></i><span class="iday-line-main"><span><b>${academyEsc(installerFirstName({ name: item.man.name }))}, ${installerDayDate(item.day.date, 'short')}</b></span><small>${installerDayTeamReasons(item.day).join('. ')}</small></span><b>маршрут ›</b></button>${installerDayTeamButtons(item.man, item.day)}</div>`).join('')}</div><div class="iday-card iday-muted">Остальные дни в порядке. CRM сама часы не убирает.</div>`
      : installerDayTile('film', '<div class="iday-k"><i class="iday-dot iday-film"></i>Дни монтажников</div><h2>Всё в порядке</h2><div>Спорных дней нет.</div>')}
    ${installerDayWeekBar(box.week || data.week, data.today, 'Дни и выплаты за неделю', 'installerDayTeamWeek')}
    ${box.week && box.week !== data.week ? '<div class="iday-card iday-muted" role="status">Загружаю…</div>' : `<div class="iday-grid">${data.installers.map(installerDayTeamManHtml).join('')}</div>`}
    <button type="button" class="iday-gh" onclick="installerDayTeamCsv()">Часы для бухгалтера, файл</button>
    <div class="iday-card iday-muted">Суммы до налогов. Перед первой выплатой расчёт сверяет бухгалтер.</div>`);
}
