/*
 * «Задание подрядчику» (owner, 2026-12-27: «почему мы из СРМ не можем уведомления отправить, это ведь должно
 * быть предусмотрено»). The office fills in the job, sees the exact SMS and the contractor's page, and only then
 * presses «Отправить SMS». The bar on the project shows what the operator answered, not that a button was pressed.
 * Only functions live here: the file is glued into the CRM page and into the server engine.
 */
function contractorJobBox() {
  if (!state.contractorJob) state.contractorJob = { window: null, byOrder: {}, loading: '' };
  return state.contractorJob;
}
function contractorJobCanSend() {
  const role = currentUser()?.role;
  return role === 'owner' || role === 'manager';
}
async function contractorJobFetch(path, body) {
  let response;
  try {
    response = await fetch(path, body
      ? { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : { credentials: 'same-origin', cache: 'no-store' });
  } catch (error) { throw new Error('Нет связи. Проверьте интернет и нажмите ещё раз.'); }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.errors?.[0]?.message || 'Не получилось. Нажмите ещё раз.');
  return payload.data;
}
/** People hired on the project: from its costs and from the planned crews. */
function contractorJobHired(o) {
  const names = [
    ...(typeof historyHiredOnProject === 'function' ? historyHiredOnProject(o).map(item => item.name) : []),
    ...(o?.serviceSchedules || []).flatMap(item => item.hiredNames || []),
    ...(o?.hiredNames || []),
  ].map(name => String(name || '').trim()).filter(name => name && name !== 'Наёмный');
  return [...new Set(names)];
}
function contractorJobSameName(left, right) {
  const clean = value => String(value || '').trim().toLowerCase();
  return !!clean(left) && clean(left) === clean(right);
}
/** The date planned for this very person. Somebody else's date is not a guess for him. */
function contractorJobPlannedAt(o, name) {
  const plan = (o?.serviceSchedules || []).find(item => item.installationAt && (item.hiredNames || []).some(hired => contractorJobSameName(hired, name)));
  return plan?.installationAt || '';
}
function contractorJobSmartRooms(o) {
  return (o?.measurements?.rooms || [])
    .map(room => ({ room, windows: (room.windows || []).filter(win => win.measureScope === 'smart_film') }))
    .filter(item => item.windows.length);
}
/**
 * The edge that is connected, as the measurement has it. «Сверху» is what the program itself writes into every
 * new smart window, so without a note beside it nobody has decided it yet: it starts empty and goes as «уточнить».
 */
function contractorJobSide(win) {
  const side = String(win?.smart?.connectionPointSide || '');
  const known = ['bottom', 'left', 'right', 'custom'].includes(side) || (side === 'top' && String(win?.smart?.connectionPointDetail || '').trim());
  return known ? side : '';
}
/** A place or a route the office has written. The ready-made phrases of the Smart templates are not a decision. */
function contractorJobWritten(room, windows, field, template) {
  const value = String(room.smartSystem?.[field] || windows.map(win => win.smart?.[field]).find(Boolean) || '').trim();
  return SMART_CONNECTION_TEMPLATES.some(item => item[template] === value) ? '' : value;
}
function contractorJobScheme(o) {
  const unit = db.settings?.inputUnits === 'inches' ? 'in' : 'мм';
  const rooms = contractorJobSmartRooms(o).map(({ room, windows }) => ({
    name: room.name || '',
    box: contractorJobWritten(room, windows, 'powerSupplyLocation', 'blockLocation'),
    // One measured row can stand for several equal windows; each of them needs its own cable.
    windows: windows.flatMap((win, index) => {
      const count = Math.max(1, parseInt(win.qty) || 1);
      return Array.from({ length: count }, (_, copy) => ({
        name: `${win.name || `Окно ${index + 1}`}${count > 1 ? ` · ${copy + 1}` : ''}`,
        size: win.width && win.height && windowSizeEntered(win) ? `${measureMmToInput(win.width)} × ${measureMmToInput(win.height)} ${unit}` : '',
        side: contractorJobSide(win),
        cable: contractorJobWritten(room, windows, 'wirePath', 'wirePath'),
      }));
    }),
  }));
  return rooms.length ? { outlet: '', rooms } : null;
}
function contractorJobPeople() {
  return (globalThis.__histContractors || []).filter(item => item.active !== false && (item.name || item.company));
}
function contractorJobPerson(id) {
  return (globalThis.__histContractors || []).find(item => item.id === id) || null;
}
/** The first list of works for this person. It is only a start: every line can be changed before sending. */
function contractorJobWorks(o, person, scheme) {
  if (scheme && (person?.trades || []).includes('electrician')) {
    const windows = scheme.rooms.reduce((sum, room) => sum + room.windows.length, 0);
    return [
      scheme.rooms.length > 1 ? `Установить монтажные боксы: ${scheme.rooms.map(room => room.name).filter(Boolean).join(', ')}` : 'Установить монтажный бокс',
      `Провести слаботочный кабель от бокса до окон: ${windows} ${projectWindowsWord(windows)}`,
      'Установить розетку для блока питания',
    ];
  }
  return projectLines(o)
    .filter(line => !line.excluded && (line.hiredNames || []).some(name => contractorJobSameName(name, person?.name)))
    .map(line => [line.name, projectLineQtyText(line)].filter(Boolean).join(', '));
}
/** What the program itself fills in for the chosen person. Text the office has typed by hand is never replaced. */
function contractorJobFill(o, d) {
  const person = contractorJobPerson(d.contractorId);
  const last = (contractorJobBox().byOrder[o.id]?.jobs || []).find(job => job.contractorId === d.contractorId);
  if (!d.typed.startsAt) {
    // The project's own date comes first: a job is sent again exactly when that date has moved.
    const planned = contractorJobPlannedAt(o, person?.name);
    const ahead = [planned, last?.startsAt].find(date => date && new Date(date) > new Date());
    d.startsAt = ahead || planned;
  }
  if (!d.typed.scheme) {
    d.scheme = contractorJobMergeScheme(contractorJobScheme(o), last?.details?.scheme);
    d.withScheme = !!d.scheme && (last ? !!last.details?.scheme : (person?.trades || []).includes('electrician'));
  }
  if (!d.typed.works) d.works = (last?.details?.works || contractorJobWorks(o, person, d.scheme)).join('\n');
  if (!d.typed.note) d.note = last?.details?.note || '';
}
/** Sending again starts from what was already decided for the same rooms and windows. */
function contractorJobMergeScheme(scheme, before) {
  if (!scheme || !before) return scheme;
  scheme.outlet = before.outlet || '';
  scheme.rooms.forEach(room => {
    const old = (before.rooms || []).find(item => item.name === room.name);
    if (!old) return;
    room.box = old.box || room.box;
    room.windows.forEach(win => {
      const known = (old.windows || []).find(item => item.name === win.name);
      if (!known) return;
      win.side = known.side || win.side;
      win.cable = known.cable || win.cable;
    });
  });
  return scheme;
}
async function openContractorJob(oid, contractorId = '') {
  const o = getOrder(oid);
  if (!o || !contractorJobCanSend()) return;
  const box = contractorJobBox();
  const w = { oid, step: 'edit', busy: true, error: '', preview: null, draft: { contractorId: '', address: orderAddress(o), startsAt: '', works: '', note: '', scheme: null, withScheme: false, typed: {} } };
  box.window = w;
  contractorJobShow();
  try {
    const [people, jobs] = await Promise.all([contractorJobFetch('/api/v1/contractors'), contractorJobFetch(`/api/v1/contractor-jobs?order=${encodeURIComponent(oid)}`)]);
    globalThis.__histContractors = people?.items || [];
    box.byOrder[oid] = { ...jobs, at: Date.now() };
    const hired = contractorJobHired(o);
    w.draft.contractorId = contractorId || contractorJobPeople().find(item => hired.some(name => contractorJobSameName(name, item.name)))?.id || '';
    contractorJobFill(o, w.draft);
  } catch (error) { w.error = error.message; }
  w.busy = false;
  if (box.window === w) contractorJobShow();
}
function closeContractorJob() {
  contractorJobBox().window = null;
  closeModal();
}
function contractorJobShow() {
  if (!contractorJobBox().window) return;
  preservePositionForNextRender();
  state.modal = contractorJobWindowHtml();
  render();
}
/** Typing only keeps the value; the window is drawn again when the choice changes what is on it. */
function contractorJobSet(field, value) {
  const w = contractorJobBox().window;
  if (!w) return;
  w.draft[field] = value;
  w.draft.typed[field] = true;
}
function contractorJobPick(id) {
  const w = contractorJobBox().window;
  if (!w) return;
  w.draft.contractorId = id;
  w.error = '';
  contractorJobFill(getOrder(w.oid), w.draft);
  contractorJobShow();
}
function contractorJobWhen(part, value) {
  const w = contractorJobBox().window;
  if (!w) return;
  const d = w.draft;
  d.when = { ...officeWallParts(d.startsAt), ...(d.when || {}), [part]: value };
  d.startsAt = officeWallIso(d.when.date, d.when.time);
  d.typed.startsAt = true;
}
function contractorJobToggleScheme(on) {
  const w = contractorJobBox().window;
  if (!w) return;
  w.draft.withScheme = !!on;
  w.draft.typed.scheme = true;
  contractorJobShow();
}
function contractorJobSetScheme(roomIndex, winIndex, field, value) {
  const d = contractorJobBox().window?.draft;
  if (!d?.scheme) return;
  d.typed.scheme = true;
  if (roomIndex < 0) { d.scheme[field] = value; return; }
  const room = d.scheme.rooms[roomIndex];
  if (!room) return;
  if (winIndex === 'all') {
    if (!value) return;
    room.windows.forEach(win => { win[field] = value; });
    contractorJobShow();
    return;
  }
  if (winIndex < 0) room[field] = value;
  else if (room.windows[winIndex]) room.windows[winIndex][field] = value;
}
function contractorJobBody(w) {
  const d = w.draft;
  return {
    orderId: w.oid, contractorId: d.contractorId, address: d.address, startsAt: d.startsAt, note: d.note,
    works: String(d.works || '').split('\n').map(line => line.replace(/^\s*(\d+[.)]|[-•])\s*/, '').trim()).filter(Boolean),
    scheme: d.withScheme ? d.scheme : null,
  };
}
async function contractorJobPreview() {
  const w = contractorJobBox().window;
  if (!w || w.busy) return;
  w.busy = true; w.error = '';
  contractorJobShow();
  try {
    w.preview = await contractorJobFetch('/api/v1/contractor-jobs/preview', contractorJobBody(w));
    w.step = 'preview';
    w.failed = false;
  } catch (error) { w.error = error.message; }
  w.busy = false;
  if (contractorJobBox().window === w) contractorJobShow();
}
function contractorJobBack() {
  const w = contractorJobBox().window;
  if (!w) return;
  w.step = 'edit'; w.error = ''; w.preview = null;
  contractorJobShow();
}
async function contractorJobSend() {
  const box = contractorJobBox();
  const w = box.window;
  if (!w?.preview || w.busy) return;
  w.busy = true; w.error = '';
  contractorJobShow();
  try {
    const data = await contractorJobFetch('/api/v1/contractor-jobs', { jobId: w.preview.jobId, phone: w.preview.to.phone, text: w.preview.text, draft: contractorJobBody(w) });
    box.byOrder[w.oid] = { ...data, at: Date.now() };
    w.step = 'sent';
    // The operator answers in seconds, sometimes in a minute: the office sees it without reloading.
    [4000, 15000, 45000, 120000].forEach(delay => setTimeout(() => contractorJobLoad(w.oid, true), delay));
  } catch (error) {
    // The attempt stays in the history as «Не отправлено», and another one needs a fresh preview.
    w.error = error.message;
    w.failed = true;
    contractorJobLoad(w.oid, true);
  }
  w.busy = false;
  if (box.window === w) contractorJobShow();
}
async function contractorJobLoad(oid, force = false) {
  const box = contractorJobBox();
  const known = box.byOrder[oid];
  if (typeof fetch !== 'function' || box.loading === oid || (!force && known && Date.now() - known.at < 60000)) return;
  box.loading = oid;
  let data = null;
  try { data = await contractorJobFetch(`/api/v1/contractor-jobs?order=${encodeURIComponent(oid)}`); } catch (error) { data = null; }
  if (box.loading === oid) box.loading = '';
  const changed = !!data && JSON.stringify(data.jobs) !== JSON.stringify(known?.jobs || []);
  box.byOrder[oid] = { ...(data || known || { jobs: [] }), at: Date.now() };
  if (!changed) return;
  if (box.window?.oid === oid) { if (box.window.step === 'sent') contractorJobShow(); return; }
  projectRefreshWhenTyped(() => render());
}
function contractorJobMark(job) {
  const chips = [`<span class="cjw-chip cjw-${job.delivery.tone}">${academyEsc(job.delivery.label)}</span>`];
  if (job.confirmedAt) chips.push('<span class="cjw-chip cjw-good">Приезд подтверждён</span>');
  else if (job.openedAt) chips.push('<span class="cjw-chip cjw-wait">Задание открыто</span>');
  return chips.join('');
}
/** One line per contractor above «Состав проекта»: what was sent and what came back, or that nothing was sent yet. */
function contractorJobBarHtml(o) {
  if (!o || !contractorJobCanSend()) return '';
  contractorJobEnsureCss();
  setTimeout(() => contractorJobLoad(o.id), 0);
  const jobs = contractorJobBox().byOrder[o.id]?.jobs;
  if (!jobs) return '';
  const newest = jobs.filter((job, index) => jobs.findIndex(item => item.contractorId === job.contractorId) === index);
  const rows = newest.map(job => {
    const planned = contractorJobPlannedAt(o, job.name);
    const moved = planned && new Date(planned).getTime() !== new Date(job.startsAt).getTime();
    return `<button type="button" class="cjw-line" data-contractor-job="${academyEsc(job.id)}" onclick="openContractorJob('${o.id}','${academyEsc(job.contractorId)}')">
      <span class="cjw-line-main"><b>Задание: ${academyEsc(job.name)}</b><span class="cjw-muted">${academyEsc(job.when)}</span></span>
      <span class="cjw-chips">${contractorJobMark(job)}</span>
      ${moved ? '<span class="cjw-line-note">Дата в проекте изменилась, отправьте новое задание</span>' : job.delivery.reason ? `<span class="cjw-line-note">${academyEsc(job.delivery.reason)}</span>` : ''}
    </button>`;
  });
  if (!CLOSED_PROJECT_STATUSES.includes(o.status)) contractorJobHired(o)
    .filter(name => !jobs.some(job => contractorJobSameName(job.name, name)))
    .forEach(name => rows.push(`<button type="button" class="cjw-line" data-contractor-job="none" onclick="openContractorJob('${o.id}')">
      <span class="cjw-line-main"><b>Подрядчик: ${academyEsc(name)}</b><span class="cjw-muted">Задание ещё не отправлено</span></span><b class="cjw-line-go">Отправить задание</b></button>`));
  return rows.length ? `<div class="cjw-bar">${rows.join('')}</div>` : '';
}
function contractorJobSelect(options, value, onchange, label) {
  return `<select aria-label="${academyEsc(label)}" onchange="${onchange}">${options.map(([id, text]) => `<option value="${id}" ${id === value ? 'selected' : ''}>${text}</option>`).join('')}</select>`;
}
function contractorJobSchemeHtml(d) {
  if (!d.scheme) return '';
  const sides = [['', 'уточнить'], ['top', 'сверху'], ['bottom', 'снизу'], ['left', 'слева'], ['right', 'справа'], ['custom', 'особая точка']];
  const rooms = d.scheme.rooms.map((room, r) => `<fieldset class="cjw-room"><legend>${academyEsc(room.name || `Комната ${r + 1}`)}</legend>
      <label class="cjw-field">Где монтажный бокс<input value="${academyEsc(room.box)}" maxlength="160" placeholder="уточнить" oninput="contractorJobSetScheme(${r},-1,'box',this.value)"></label>
      ${room.windows.length > 1 ? `<div class="cjw-win cjw-win-all"><b>Все окна комнаты</b>${contractorJobSelect([['', 'край'], ...sides.slice(1)], '', `contractorJobSetScheme(${r},'all','side',this.value)`, 'Край подключения для всех окон')}<input aria-label="Кабель для всех окон" maxlength="160" placeholder="как идёт кабель" onchange="contractorJobSetScheme(${r},'all','cable',this.value)"></div>` : ''}
      ${room.windows.map((win, i) => `<div class="cjw-win"><span><b>${academyEsc(win.name)}</b>${win.size ? ` <span class="cjw-muted">${academyEsc(win.size)}</span>` : ''}</span>${contractorJobSelect(sides, win.side, `contractorJobSetScheme(${r},${i},'side',this.value)`, `Край подключения: ${win.name}`)}<input aria-label="${academyEsc(`Кабель: ${win.name}`)}" value="${academyEsc(win.cable)}" maxlength="160" placeholder="кабель: уточнить" oninput="contractorJobSetScheme(${r},${i},'cable',this.value)"></div>`).join('')}
    </fieldset>`).join('');
  return `<label class="cjw-check"><input type="checkbox" ${d.withScheme ? 'checked' : ''} onchange="contractorJobToggleScheme(this.checked)"><span>Приложить схему электромонтажа</span></label>
    ${d.withScheme ? `<p class="cjw-muted">Пустое поле уйдёт как «уточнить». Край «сверху» программа ставит сама, поэтому отметьте его здесь.</p>
      <label class="cjw-field">Где розетка для питания<input value="${academyEsc(d.scheme.outlet)}" maxlength="160" placeholder="уточнить" oninput="contractorJobSetScheme(-1,-1,'outlet',this.value)"></label>${rooms}` : ''}`;
}
function contractorJobEditHtml(w) {
  const d = w.draft;
  const people = contractorJobPeople();
  const person = contractorJobPerson(d.contractorId);
  const label = item => [item.name || item.company, (item.trades || []).includes('electrician') ? 'электрик' : item.name ? item.company : ''].filter(Boolean).join(', ');
  const when = { ...officeWallParts(d.startsAt), ...(d.when || {}) };
  if (!people.length) return w.busy ? '<p class="cjw-muted">Загружаем подрядчиков…</p>' : '<p>В «Подрядчиках» пока никого нет. Добавьте человека с телефоном, и его можно будет выбрать здесь.</p>';
  return `<label class="cjw-field">Подрядчик${contractorJobSelect([['', 'Выберите'], ...people.map(item => [item.id, academyEsc(label(item))])], d.contractorId, 'contractorJobPick(this.value)', 'Подрядчик')}</label>
    ${person && !person.phone ? '<p class="cjw-alert">Телефона нет. Добавьте его в «Подрядчики».</p>' : person ? `<p class="cjw-muted">SMS уйдёт на ${academyEsc(person.phone)}</p>` : ''}
    <label class="cjw-field">Адрес<input value="${academyEsc(d.address)}" maxlength="240" oninput="contractorJobSet('address',this.value)"></label>
    <div class="cjw-two"><label class="cjw-field">Дата<input type="date" value="${academyEsc(when.date || '')}" onchange="contractorJobWhen('date',this.value)"></label>
      <label class="cjw-field">Время<input type="time" step="900" value="${academyEsc(when.time || '')}" onchange="contractorJobWhen('time',this.value)"></label></div>
    <label class="cjw-field">Что сделать, каждая работа с новой строки<textarea rows="5" oninput="contractorJobSet('works',this.value)">${academyEsc(d.works)}</textarea></label>
    <label class="cjw-field">Важно знать<input value="${academyEsc(d.note)}" maxlength="500" placeholder="доступ, парковка, что взять" oninput="contractorJobSet('note',this.value)"></label>
    ${contractorJobSchemeHtml(d)}`;
}
function contractorJobPreviewHtml(w) {
  const p = w.preview;
  return `<div class="cjw-to"><b>${academyEsc(p.to.name)}</b><span>${academyEsc(p.to.phone)}</span></div>
    ${p.smsReady ? '' : '<p class="cjw-alert">SMS в CRM сейчас не подключены, поэтому отправить нельзя.</p>'}
    ${p.questions.length ? `<p class="cjw-alert">В схеме ещё не решено: ${p.questions.length}. Подрядчик увидит «уточнить».</p>` : ''}
    <h4 class="cjw-title">Текст SMS</h4><pre class="cjw-sms">${academyEsc(p.text)}</pre>
    <h4 class="cjw-title">Что откроется по ссылке</h4><div class="cjw-sheet">${p.sheet}</div>`;
}
function contractorJobSentHtml(w) {
  const job = contractorJobBox().byOrder[w.oid]?.jobs?.[0];
  if (!job) return '';
  return `<div class="cjw-to"><b>${academyEsc(job.name)}</b><span>${academyEsc(job.phone)}</span></div>
    <p class="cjw-chips">${contractorJobMark(job)}</p>
    ${job.delivery.reason ? `<p class="cjw-alert">${academyEsc(job.delivery.reason)}</p>` : ''}
    <p class="cjw-muted">Доставка, открытие и подтверждение появятся в проекте сами.</p>`;
}
function contractorJobWindowHtml() {
  contractorJobEnsureCss();
  const w = contractorJobBox().window;
  const o = getOrder(w.oid);
  const title = w.step === 'preview' ? 'Проверьте перед отправкой' : w.step === 'sent' ? 'Задание отправлено' : 'Задание подрядчику';
  const body = w.step === 'preview' ? contractorJobPreviewHtml(w) : w.step === 'sent' ? contractorJobSentHtml(w) : contractorJobEditHtml(w);
  const off = w.busy ? 'disabled' : '';
  const foot = w.step === 'preview'
    ? `<button type="button" class="btn-ghost" onclick="contractorJobBack()" ${off}>Изменить</button>${w.failed ? '' : `<button type="button" class="btn-primary" data-contractor-job-send onclick="contractorJobSend()" ${w.busy || !w.preview.smsReady ? 'disabled' : ''}>${w.busy ? 'Отправляем…' : 'Отправить SMS'}</button>`}`
    : w.step === 'sent' ? '<button type="button" class="btn-primary" onclick="closeContractorJob()">Готово</button>'
      : `<button type="button" class="btn-ghost" onclick="closeContractorJob()">Отмена</button><button type="button" class="btn-primary" data-contractor-job-preview onclick="contractorJobPreview()" ${off}>${w.busy ? 'Готовим…' : 'Посмотреть перед отправкой'}</button>`;
  return `<div class="modal-backdrop order-workspace-backdrop" onclick="if(event.target===this) closeContractorJob()">
    <div class="modal-content workspace-modal order-workspace-modal rp-dirwin cjw" onclick="event.stopPropagation()" role="dialog" aria-modal="true" aria-label="${title}">
      <header class="order-workspace-modal-head rp-dirwin-head"><button type="button" class="workspace-back" onclick="closeContractorJob()">← К проекту</button>
        <div class="order-workspace-modal-heading"><div><h3>${title}</h3><div class="cjw-muted">${academyEsc(o?.number || '')}</div></div></div></header>
      <div class="order-workspace-modal-body rp-dirwin-body" data-scroll-key="contractor-job-${w.step}">${body}${w.error ? `<p class="cjw-alert" role="alert">${academyEsc(w.error)}</p>` : ''}</div>
      <div class="rp-dirwin-foot cjw-foot">${foot}</div>
    </div></div>`;
}
function contractorJobEnsureCss() {
  if (typeof document === 'undefined' || document.getElementById('contractor-job-css')) return;
  const style = document.createElement('style');
  style.id = 'contractor-job-css';
  // The ids in :not() only add weight: ink.ts paints «.rp-dirwin-body» as a light box, and this window follows the theme.
  style.textContent = `
    .cjw, .cjw-bar { --cjw-ground:#ffffff; --cjw-ink:#002e32; --cjw-muted:#004d4f; --cjw-line:#d2e3da; --cjw-field:#3f4f4b; --cjw-head:#f7f8f9; --cjw-warn-bg:#fdf3dc; --cjw-warn-ink:#6b4700; --cjw-good-bg:#d2e3da; --cjw-good-ink:#002e32; --cjw-bad-bg:#fbe4e5; --cjw-bad-ink:#8f2027; --cjw-main:#004d4f; --cjw-main-ink:#f7f8f9; }
    html[data-rp-crm-theme="emerald"] :is(.cjw, .cjw-bar) { --cjw-ground:#0f3d30; --cjw-ink:#f7fffb; --cjw-muted:#bad8ce; --cjw-line:rgb(179 235 215 / .38); --cjw-field:#d5efe4; --cjw-head:#1c4236; --cjw-warn-bg:#4a3a12; --cjw-warn-ink:#ffdc9f; --cjw-good-bg:#0b6b4e; --cjw-good-ink:#f7fffb; --cjw-bad-bg:#5a1f25; --cjw-bad-ink:#ffd0d4; --cjw-main:#0b6b4e; --cjw-main-ink:#f7fffb; }
    html:not(#_#_#_#_#_) body .modal-content.cjw { background:var(--cjw-ground) !important; color:var(--cjw-ink) !important; border-radius:10px; width:min(720px, 100%); max-width:720px; overflow:hidden !important; }
    html:not(#_#_#_#_#_) body .modal-backdrop .modal-content.rp-dirwin.order-workspace-modal.cjw { grid-template-rows:auto minmax(0, 1fr) auto !important; }
    html:not(#_#_#_#_#_) body .cjw .rp-dirwin-head { background:var(--cjw-head) !important; color:var(--cjw-ink) !important; border-bottom:1px solid var(--cjw-line) !important; }
    html:not(#_#_#_#_#_) body .cjw .rp-dirwin-body { background:var(--cjw-ground) !important; gap:12px; padding:16px; }
    html:not(#_#_#_#_#_) body .cjw .rp-dirwin-foot { display:flex; flex-wrap:wrap; justify-content:flex-end; gap:8px; background:var(--cjw-head) !important; border-top:1px solid var(--cjw-line) !important; padding:12px 16px; }
    html:not(#_#_#_#_#_) body .cjw :is(h2, h3, h4, b, p, li, label, legend, span, .workspace-back) { color:var(--cjw-ink) !important; -webkit-text-fill-color:currentColor !important; }
    html:not(#_#_#_#_#_) body .cjw p { margin:0; font-size:15px; }
    html:not(#_#_#_#_#_) body :is(.cjw, .cjw-bar) .cjw-muted { color:var(--cjw-muted) !important; font-size:14px; font-weight:400; }
    html:not(#_#_#_#_#_) body .cjw .workspace-back { min-height:44px; background:var(--cjw-ground) !important; border:1px solid var(--cjw-field) !important; border-radius:8px !important; }
    .cjw-title { margin:4px 0 -4px; font-size:16px; font-weight:700; }
    .cjw-field { display:flex; flex-direction:column; gap:4px; font-size:14px; font-weight:700; }
    .cjw-two { display:grid; grid-template-columns:1fr 1fr; gap:12px; }
    html:not(#_#_#_#_#_) body .cjw :is(input:not([type="checkbox"]), select, textarea) { width:100%; min-width:0; min-height:44px; padding:8px 12px !important; box-sizing:border-box; border:1px solid var(--cjw-field) !important; border-radius:8px !important; background:var(--cjw-ground) !important; color:var(--cjw-ink) !important; -webkit-text-fill-color:currentColor !important; font-size:16px !important; font-weight:400; }
    html:not(#_#_#_#_#_) body .cjw select option { background:var(--cjw-ground); color:var(--cjw-ink); }
    html:not(#_#_#_#_#_) body .cjw :is(input, textarea)::placeholder { color:var(--cjw-muted) !important; -webkit-text-fill-color:var(--cjw-muted); opacity:1; }
    .cjw textarea { line-height:1.45; }
    .cjw-check { display:flex; align-items:center; gap:10px; min-height:44px; font-weight:700; }
    html:not(#_#_#_#_#_) body .cjw .cjw-check input { width:22px; height:22px; min-height:22px; flex:none; accent-color:var(--cjw-main); }
    .cjw-room { margin:0; padding:12px; border:1px solid var(--cjw-line); border-radius:8px; display:grid; gap:10px; min-width:0; }
    .cjw-room legend { padding:0 6px; font-weight:700; }
    .cjw-win { display:grid; grid-template-columns:minmax(0,1.1fr) 150px minmax(0,1.4fr); gap:8px; align-items:center; font-size:15px; }
    .cjw-win-all { padding-bottom:10px; border-bottom:1px solid var(--cjw-line); }
    html:not(#_#_#_#_#_) body .cjw .cjw-alert { padding:10px 12px; border-radius:8px; background:var(--cjw-warn-bg); color:var(--cjw-warn-ink) !important; font-weight:700; }
    .cjw-to { display:flex; flex-wrap:wrap; justify-content:space-between; gap:4px 12px; font-size:17px; }
    html:not(#_#_#_#_#_) body .cjw .cjw-sms { margin:0; padding:12px; border:1px solid var(--cjw-line); border-radius:8px; background:var(--cjw-head) !important; color:var(--cjw-ink) !important; font:inherit; font-size:15px; line-height:1.45; white-space:pre-wrap; overflow-wrap:anywhere; }
    .cjw-sheet { padding:14px; border:1px solid var(--cjw-line); border-radius:8px; }
    html:not(#_#_#_#_#_) body .cjw .cjw-sheet .cj-unknown { color:var(--cj-ask-ink) !important; }
    .cjw-foot :is(.btn-primary, .btn-ghost) { min-height:44px; }
    html:not(#_#_#_#_#_) body .cjw .cjw-foot .btn-primary { background:var(--cjw-main) !important; border-color:var(--cjw-main) !important; color:var(--cjw-main-ink) !important; }
    html:not(#_#_#_#_#_) body .cjw .cjw-foot .btn-ghost { background:var(--cjw-ground) !important; border:1px solid var(--cjw-field) !important; color:var(--cjw-ink) !important; }
    .cjw-foot button:disabled { opacity:.6; }
    .cjw-chips { display:flex; flex-wrap:wrap; gap:6px; }
    html:not(#_#_#_#_#_) body :is(.cjw, .cjw-bar) .cjw-chip { padding:3px 8px; border-radius:4px; font-size:13px; font-weight:700; background:var(--cjw-warn-bg); color:var(--cjw-warn-ink) !important; }
    html:not(#_#_#_#_#_) body :is(.cjw, .cjw-bar) .cjw-good { background:var(--cjw-good-bg); color:var(--cjw-good-ink) !important; }
    html:not(#_#_#_#_#_) body :is(.cjw, .cjw-bar) .cjw-bad { background:var(--cjw-bad-bg); color:var(--cjw-bad-ink) !important; }
    .cjw-bar { display:grid; gap:8px; margin:8px 0; }
    html:not(#_#_#_#_#_) body .cjw-bar .cjw-line { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:6px 12px; width:100%; min-height:44px; padding:10px 12px; border:1px solid var(--cjw-line); border-radius:8px; background:var(--cjw-ground) !important; color:var(--cjw-ink) !important; text-align:left; font-size:15px; cursor:pointer; }
    html:not(#_#_#_#_#_) body .cjw-bar .cjw-line b { color:var(--cjw-ink) !important; }
    .cjw-line-main { display:flex; flex-wrap:wrap; gap:2px 12px; align-items:baseline; min-width:0; overflow-wrap:anywhere; }
    html:not(#_#_#_#_#_) body .cjw-bar .cjw-line-go { text-decoration:underline; text-underline-offset:3px; }
    html:not(#_#_#_#_#_) body .cjw-bar .cjw-line-note { flex:1 0 100%; color:var(--cjw-bad-ink) !important; font-size:14px; }
    html[data-rp-crm-theme="emerald"]:not(#_#_#_#_#_) body .cjw-bar .cjw-line-note { color:#ffb3b8 !important; }
    @media (max-width:640px) {
      .cjw-win { grid-template-columns:1fr; }
      .cjw-foot > button { flex:1 1 auto; }
    }`;
  document.head.appendChild(style);
}
