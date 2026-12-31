// Рекламации (Owner, 2026-12-23): «нет способа добавить рекламацию, и её нужно провести».
// The calendar already knew the kind «Рекламация». This module is the work itself:
// open it on the project or the client, assign a visit, close it with the existing act pad.
// Client messages stay off until the owner turns them on. Archive, never delete.

const CLAIM_STATUSES = [['new', 'Новая'], ['scheduled', 'Назначен выезд'], ['in_progress', 'В работе'], ['resolved', 'Устранена'], ['rejected', 'Отклонена']];
const CLAIM_CAUSES = [['bubbles', 'Пузыри'], ['peeling', 'Отслоение'], ['dust', 'Пыль'], ['chip', 'Скол'], ['smart_off', 'Smart не включается'], ['other', 'Другое']];
const CLAIM_SOURCES = [['client_call', 'Звонок клиента'], ['inspection', 'Осмотр']];
const CLAIM_CHECKLIST = [['arrived', 'Приехал на объект'], ['inspected', 'Осмотрел дефект и сделал фото до'], ['fixed', 'Устранил'], ['cleaned', 'Убрал за собой и фото после']];

function claimSettings() {
  const saved = db.settings?.claimRules || {};
  return {
    slaHours: Math.max(1, Number(saved.slaHours) || 48),
    payMode: ['none', 'hourly', 'fixed'].includes(saved.payMode) ? saved.payMode : 'none',
    hourly: Math.max(0, Number(saved.hourly) || 0),
    fixed: Math.max(0, Number(saved.fixed) || 0),
    clientNotify: saved.clientNotify === true,
  };
}
function claimStatusLabel(status) {
  return (CLAIM_STATUSES.find(item => item[0] === status) || ['', status || 'Новая'])[1];
}
function claimCauseLabel(cause) {
  return (CLAIM_CAUSES.find(item => item[0] === cause) || ['', 'Другое'])[1];
}
function claimCanManage() {
  const role = currentUser()?.role;
  return role === 'owner' || role === 'manager';
}
function claimList(order) {
  return Array.isArray(order?.complaints) ? order.complaints.filter(item => item && typeof item === 'object') : [];
}
function claimFind(orderId, claimId) {
  const order = getOrder(orderId);
  const claim = claimList(order).find(item => item.id === claimId) || null;
  return { order, claim };
}
function claimOpenOnes(order) {
  return claimList(order).filter(item => !item.archived && !['resolved', 'rejected'].includes(item.status));
}
function claimAssignedTo(claim, userId) {
  return !!claim && !claim.archived && (claim.assigneeId === userId || (claim.responsibleInstallerIds || []).includes(userId));
}
function claimSla(claim, now = new Date()) {
  const start = new Date(claim?.createdAt || '');
  if (Number.isNaN(start.getTime())) return { hours: 0, overdue: false, label: '' };
  const due = start.getTime() + claimSettings().slaHours * 3600000;
  const left = Math.round((due - now.getTime()) / 3600000);
  if (['resolved', 'rejected'].includes(claim.status) || claim.archived) return { hours: left, overdue: false, label: 'закрыта' };
  if (left < 0) return { hours: left, overdue: true, label: `просрочена на ${Math.abs(left)} ч` };
  return { hours: left, overdue: false, label: `осталось ${left} ч` };
}
function claimAudit(claim, action, note) {
  claim.audit = Array.isArray(claim.audit) ? claim.audit : [];
  claim.audit.push({ at: new Date().toISOString(), by: state.currentUserId || null, action, note: note || '' });
  claim.updatedAt = new Date().toISOString();
}
function claimEnsureCss() {
  if (typeof document === 'undefined' || document.getElementById('claim-css')) return;
  const style = document.createElement('style');
  style.id = 'claim-css';
  style.textContent = `
    .claim-card, .claim-dialog { background:#0f3d30 !important; background-color:#0f3d30 !important; background-image:none !important; color:#F7FFFB !important; border:1px solid #8FD0B4; border-radius:8px; padding:12px; }
    .modal-backdrop:has(.claim-dialog) { align-items:flex-start; padding:12px; overflow:hidden; }
    .modal-content.claim-dialog { background:#0f3d30 !important; background-color:#0f3d30 !important; background-image:none !important; backdrop-filter:none !important; -webkit-backdrop-filter:none !important; max-height:calc(100% - 8px); overflow:auto; animation:none !important; opacity:1 !important; }
    .claim-dialog h3 { margin:0 0 8px; }
    .claim-card h3, .claim-dialog h3, .claim-card b, .claim-dialog label, .claim-dialog p { color:#F7FFFB !important; -webkit-text-fill-color:#F7FFFB; }
    .claim-file-input { position:absolute; width:1px; height:1px; opacity:0; overflow:hidden; }
    .claim-file-btn { display:inline-flex; align-items:center; justify-content:center; min-height:44px; padding:0 14px; border-radius:8px; border:1px solid #8FD0B4; background:#0f3d30; color:#F7FFFB !important; -webkit-text-fill-color:#F7FFFB; font-weight:700; cursor:pointer; }
    .claim-file-name { display:block; margin-top:6px; color:#D7F3E8 !important; -webkit-text-fill-color:#D7F3E8; font-size:13px; }
    .claim-muted { color:#D7F3E8 !important; -webkit-text-fill-color:#D7F3E8; font-size:13px; }
    .claim-sla { color:#F7FFFB; font-weight:700; }
    .claim-sla.overdue { color:#FFD0D4; }
    .claim-status { display:inline-block; padding:2px 8px; border-radius:4px; border:1px solid #8FD0B4; color:#F7FFFB; background:#0f3d30; }
    .claim-photos { display:flex; flex-wrap:wrap; gap:8px; margin-top:8px; }
    .claim-photos img, .claim-photos video { width:96px; height:96px; object-fit:cover; border-radius:4px; border:1px solid #8FD0B4; }
    .claim-actions { display:flex; flex-wrap:wrap; gap:8px; margin-top:10px; }
    .claim-dialog input:not([type="checkbox"]), .claim-dialog select, .claim-dialog textarea,
    html[data-rp-embed="1"] .claim-dialog input:not([type="checkbox"]), html[data-rp-embed="1"] .claim-dialog select, html[data-rp-embed="1"] .claim-dialog textarea { width:100%; min-height:44px; background:#0f3d30 !important; background-color:#0f3d30 !important; color:#F7FFFB !important; -webkit-text-fill-color:#F7FFFB !important; border:1px solid #8FD0B4 !important; border-radius:4px; }
    .claim-dialog select option { background:#0f3d30; color:#F7FFFB; }
    .claim-dialog textarea { min-height:88px; }
    .claim-check { display:flex; gap:8px; align-items:center; min-height:44px; color:#F7FFFB !important; -webkit-text-fill-color:#F7FFFB; }
    .claim-check input[type="checkbox"] { width:20px !important; height:20px !important; min-height:20px !important; flex:0 0 20px; accent-color:#8FD0B4; }
    .claim-list { display:grid; gap:10px; }
    .claim-sign-pad { width:100%; height:180px; border:2px dashed #8FD0B4; border-radius:4px; background:#fff !important; background-color:#fff !important; touch-action:none; display:block; }
    .claim-head { display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; }
    .claim-head h3 { margin:0; }
    .claim-whose { display:flex; align-items:baseline; gap:4px 10px; flex-wrap:wrap; margin-bottom:8px; }
    .claim-dialog #claim-pick-q { padding:0 12px !important; }
    .claim-line { display:flex; align-items:center; gap:10px; width:100%; min-height:44px; margin:8px 0; padding:8px 12px; text-align:left; font-size:14px; cursor:pointer; }
    .claim-line > * { flex:none; white-space:nowrap; }
    .claim-line > .claim-line-text { flex:1 1 0; min-width:0; overflow:hidden; text-overflow:ellipsis; }
    .claim-pick-results { display:grid; gap:8px; margin-top:10px; }
    .claim-pick { display:block; width:100%; min-height:44px; padding:8px 12px; text-align:left; cursor:pointer; }
    .claim-pick .claim-muted { display:block; overflow-wrap:anywhere; }
    html:not([data-rp-crm-theme="emerald"]) .claim-card,
    html:not([data-rp-crm-theme="emerald"]) .claim-dialog,
    html:not([data-rp-crm-theme="emerald"]) .modal-content.claim-dialog {
      background:#ffffff !important; background-color:#ffffff !important; color:#002e32 !important; border-color:#d2e3da !important;
    }
    html:not([data-rp-crm-theme="emerald"]) .claim-card :is(h3, b, label, p, .claim-muted, .claim-check, .claim-sla),
    html:not([data-rp-crm-theme="emerald"]) .claim-dialog :is(h3, b, label, p, .claim-muted, .claim-check, .claim-sla) {
      color:#002e32 !important; -webkit-text-fill-color:#002e32 !important;
    }
    html:not([data-rp-crm-theme="emerald"]) .claim-dialog input:not([type="checkbox"]),
    html:not([data-rp-crm-theme="emerald"]) .claim-dialog select,
    html:not([data-rp-crm-theme="emerald"]) .claim-dialog textarea {
      background:#ffffff !important; background-color:#ffffff !important; color:#002e32 !important; -webkit-text-fill-color:#002e32 !important; border-color:#d2e3da !important;
    }
    html:not([data-rp-crm-theme="emerald"]) .claim-dialog select option { background:#ffffff; color:#002e32; }
    html:not([data-rp-crm-theme="emerald"]) .claim-dialog .claim-file .claim-file-btn,
    html:not([data-rp-crm-theme="emerald"]) .claim-status {
      background:#004d4f !important; color:#f7f8f9 !important; -webkit-text-fill-color:#f7f8f9 !important; border-color:#004d4f !important;
    }
    html:not([data-rp-crm-theme="emerald"]) .claim-file-name { color:#004d4f !important; -webkit-text-fill-color:#004d4f !important; }
  `;
  document.head.appendChild(style);
}
// Owner, 2026-12-26: the permanent claims bar on top of a project is gone, a claim is added in its own section.
// A project with an open claim shows one line that leads to it; without one it shows nothing.
function claimProjectBarHtml(order) {
  if (!order || !claimCanManage()) return '';
  const open = claimOpenOnes(order);
  if (!open.length) return '';
  claimEnsureCss();
  const claim = open[0];
  const late = open.some(item => claimSla(item).overdue);
  return `<button type="button" class="claim-card claim-line" data-claim-project="${academyEsc(order.id)}" onclick="claimOpenInSection('${order.id}')">
    <b>${open.length > 1 ? `Рекламации: ${open.length}` : 'Рекламация'}</b>
    <span class="claim-status">${late ? 'Срок вышел' : academyEsc(claimStatusLabel(claim.status))}</span>
    <span class="claim-muted claim-line-text">${open.length > 1 ? '' : academyEsc(claim.description || '')}</span>
    <b class="claim-line-go">Открыть ›</b>
  </button>`;
}
/** From a project to its open claim in the section. The shell changes its own address; the old page changes the view. */
function claimOpenInSection(orderId) {
  const claim = claimOpenOnes(getOrder(orderId))[0];
  if (!claim) return;
  state.claimFocus = { id: claim.id, at: Date.now() };
  state.claimShowArchive = false;
  const embedded = typeof document !== 'undefined' && document.documentElement?.dataset?.rpEmbed === '1';
  if (embedded && typeof window !== 'undefined' && typeof window.crmStay === 'function') window.crmStay('/crm/section/claims');
  else selectAppView('claims');
}
/** Brings the claim the person came for into view, once. */
function claimShowFocused() {
  const focus = state.claimFocus;
  if (!focus || typeof document === 'undefined') return;
  if (Date.now() - focus.at > 15000) { state.claimFocus = null; return; }
  setTimeout(() => {
    const card = [...document.querySelectorAll('[data-claims-list] [data-claim-id]')].find(item => item.dataset.claimId === focus.id);
    if (!card || state.claimFocus !== focus) return;
    state.claimFocus = null;
    card.scrollIntoView({ block: 'center' });
  }, 60);
}
function claimClientBarHtml(clientId) {
  if (!clientId || !claimCanManage()) return '';
  const orders = (db.orders || []).filter(order => order.clientId === clientId);
  if (!orders.length) return '';
  claimEnsureCss();
  return `<div class="claim-card" data-claim-client="${academyEsc(clientId)}" style="margin-top:8px"><b>Рекламация по проекту клиента</b><div class="claim-actions">${orders.map(order => `<button type="button" class="btn-ghost text-sm" onclick="claimOpenCreate('${order.id}')">+ Рекламация · ${academyEsc(order.number || 'проект')}</button>`).join('')}</div></div>`;
}
function claimWallClock(local) {
  const text = String(local || '').trim();
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(text) ? `${text}:00` : text;
}
function claimDayKey(value) {
  const text = String(value || '');
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text) && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(text)) return text.slice(0, 10);
  return typeof localDateKey === 'function' ? localDateKey(value) : text.slice(0, 10);
}
function claimCardHtml(order, claim) {
  const sla = claimSla(claim);
  const who = (claim.responsibleInstallerIds || []).map(id => getUser(id)?.name || 'монтажник').join(', ');
  return `<article class="claim-card" data-claim-id="${academyEsc(claim.id)}">
    <div class="claim-whose"><b>${academyEsc(getClient(order.clientId)?.name || 'Без клиента')}</b><span class="claim-muted">${academyEsc(order.number || '')}</span></div>
    <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><span class="claim-status">${academyEsc(claimStatusLabel(claim.status))}</span><span class="claim-sla ${sla.overdue ? 'overdue' : ''}">SLA ${academyEsc(sla.label)}</span></div>
    <p style="margin:8px 0">${academyEsc(claim.description || '')}</p>
    <div class="claim-muted">${claim.type === 'paid' ? 'Платно' : 'Гарантия'} · ${academyEsc(claimCauseLabel(claim.cause))} · ${claim.source === 'inspection' ? 'осмотр' : 'звонок клиента'}${who ? ` · ${academyEsc(who)}` : ''}</div>
    ${claim.scheduledAt ? `<div class="claim-muted">Выезд: ${academyEsc(fmtDateTime(claim.scheduledAt))} · ${academyEsc(getUser(claim.assigneeId)?.name || 'не назначен')}</div>` : ''}
    ${claim.status === 'rejected' && claim.rejectReason ? `<div class="claim-muted">Причина отказа: ${academyEsc(claim.rejectReason)}</div>` : ''}
    ${claim.actSignature ? `<div class="claim-muted">Акт подписан: ${academyEsc(claim.actSignature.name || '')}</div>` : ''}
    <div class="claim-photos">${(claim.photos || []).map(photo => `<img src="${academyEsc(photo.url || '')}" alt="${academyEsc(photo.kind || 'фото')}">`).join('')}${(claim.videos || []).map(video => `<video src="${academyEsc(video.url || '')}" controls></video>`).join('')}</div>
    <div class="claim-actions">
      ${claimCanManage() && claim.status === 'new' ? `<button type="button" class="btn-primary text-sm" onclick="claimOpenAssign('${order.id}','${claim.id}')">Назначить выезд</button>` : ''}
      ${claimCanManage() && claim.status === 'scheduled' ? `<button type="button" class="btn-primary text-sm" onclick="claimOpenWork('${order.id}','${claim.id}')">В работу</button>` : ''}
      ${claimCanManage() && claim.status === 'in_progress' ? `<button type="button" class="btn-primary text-sm" onclick="claimOpenAct('${order.id}','${claim.id}')">Устранена (акт)</button>` : ''}
      ${claimCanManage() && !['resolved', 'rejected'].includes(claim.status) ? `<button type="button" class="btn-ghost text-sm" onclick="claimReject('${order.id}','${claim.id}')">Отклонить</button>` : ''}
      ${claimCanManage() && claim.type === 'paid' ? `<button type="button" class="btn-ghost text-sm" onclick="claimMakeInvoice('${order.id}','${claim.id}')">Счёт по рекламации</button>` : ''}
      ${claimCanManage() ? `<button type="button" class="btn-ghost text-sm" onclick="claimArchive('${order.id}','${claim.id}')">В архив</button>` : ''}
      ${currentUser()?.role === 'installer' ? `<button type="button" class="btn-primary text-sm" onclick="claimOpenWork('${order.id}','${claim.id}')">Открыть работу</button>` : ''}
    </div>
  </article>`;
}
function claimServiceChoices(order) {
  let lines = [];
  try { lines = typeof projectLines === 'function' ? projectLines(order) : []; } catch (error) { lines = []; }
  const windows = typeof measureAllWindows === 'function' ? measureAllWindows(order) : [];
  return { lines, windows };
}
function claimShowFileNames(input) {
  const names = [...(input?.files || [])].map(file => file.name).filter(Boolean);
  const label = document.getElementById('claim-file-name');
  if (label) label.textContent = names.length ? names.join(', ') : 'Файлы не выбраны';
}
/** Projects this person may open, by client, company, address, phone or number: every typed word must match. */
function claimPickMatches(query) {
  const plain = value => String(value || '').toLowerCase().replace(/ё/g, 'е');
  const text = plain(query).trim();
  if (text.length < 2) return [];
  const words = text.split(/[\s,]+/).filter(Boolean);
  const digits = text.replace(/\D/g, '');
  const byPhone = digits.length >= 4 && !/[^\d\s()+.-]/.test(text);
  return visibleOrdersForUser().filter(order => {
    const client = getClient(order.clientId);
    if (byPhone && String(client?.phone || '').replace(/\D/g, '').includes(digits)) return true;
    const where = plain([order.number, client?.name, client?.company, orderAddress(order, client)].filter(Boolean).join(' '));
    return words.every(word => where.includes(word));
  }).sort((a, b) => new Date(b.installationAt || b.createdAt || 0) - new Date(a.installationAt || a.createdAt || 0));
}
function claimPickResultsHtml(query) {
  if (String(query || '').trim().length < 2) return '<div class="claim-muted">Введите имя клиента, адрес, телефон или номер проекта.</div>';
  const found = claimPickMatches(query);
  if (!found.length) return '<div class="claim-muted">Проект не найден. Попробуйте другое слово.</div>';
  return found.slice(0, 8).map(order => {
    const client = getClient(order.clientId);
    const line = [order.number, orderAddress(order, client), order.installationAt ? `монтаж ${fmtDate(order.installationAt)}` : ''].filter(Boolean).join(' · ');
    return `<button type="button" class="claim-card claim-pick" data-claim-pick="${academyEsc(order.id)}" onclick="claimOpenCreate('${order.id}')"><b>${academyEsc(client?.name || 'Без клиента')}</b><span class="claim-muted">${academyEsc(line)}</span></button>`;
  }).join('') + (found.length > 8 ? `<div class="claim-muted">Показаны 8 из ${found.length}. Уточните запрос.</div>` : '');
}
function claimPickInput(value) {
  const box = document.getElementById('claim-pick-results');
  if (box) box.innerHTML = claimPickResultsHtml(value);
}
/** «+ Рекламация» in the section: first the project, then the usual form. */
function claimOpenPicker() {
  if (!claimCanManage()) return alert('Рекламацию открывает владелец или менеджер.');
  claimEnsureCss();
  state.claimShowArchive = false;
  state.modal = `<div class="modal-backdrop" onclick="if(event.target===this)closeModal()"><div class="modal-content claim-dialog" style="max-width:36rem" data-claim-picker>
    <h3>Новая рекламация</h3>
    <label for="claim-pick-q">По какому проекту</label>
    <input id="claim-pick-q" type="search" autocomplete="off" placeholder="Клиент, адрес или номер" oninput="claimPickInput(this.value)">
    <div class="claim-pick-results" id="claim-pick-results">${claimPickResultsHtml('')}</div>
    <div class="claim-actions"><button type="button" class="btn-ghost" onclick="closeModal()">Отмена</button></div>
  </div></div>`;
  render();
  setTimeout(() => document.getElementById('claim-pick-q')?.focus(), 60);
}
function claimOpenCreate(orderId) {
  if (!claimCanManage()) return alert('Рекламацию открывает владелец или менеджер.');
  const order = getOrder(orderId);
  if (!order) return;
  claimEnsureCss();
  const { lines, windows } = claimServiceChoices(order);
  const crew = [...new Set([...(order.installerIds || []), ...lines.flatMap(line => line.installerIds || [])])];
  state.modal = `<div class="modal-backdrop" onclick="if(event.target===this)closeModal()"><div class="modal-content claim-dialog" style="max-width:36rem" data-claim-create="${academyEsc(orderId)}">
    <h3>Новая рекламация</h3>
    <p class="claim-muted">${academyEsc([order.number, getClient(order.clientId)?.name].filter(Boolean).join(' · '))}. Клиенту ничего не уходит: уведомления выключены, пока владелец не скажет «да».</p>
    <label>Что случилось<textarea id="claim-description" placeholder="Опишите дефект"></textarea></label>
    <label>Тип<select id="claim-type"><option value="warranty">Гарантия</option><option value="paid">Платно</option></select></label>
    <label>Источник<select id="claim-source">${CLAIM_SOURCES.map(([id, label]) => `<option value="${id}">${label}</option>`).join('')}</select></label>
    <label>Причина<select id="claim-cause">${CLAIM_CAUSES.map(([id, label]) => `<option value="${id}">${label}</option>`).join('')}</select></label>
    <div class="claim-muted">Услуга</div>
    ${lines.map(line => `<label class="claim-check"><input type="checkbox" name="claim-service" value="${academyEsc(line.key)}"><span>${academyEsc(line.name || 'Услуга')}</span></label>`).join('') || '<div class="claim-muted">Услуг в проекте нет.</div>'}
    <div class="claim-muted">Окна</div>
    ${windows.map(({ win }) => `<label class="claim-check"><input type="checkbox" name="claim-window" value="${academyEsc(win.id)}"><span>${academyEsc(win.name || 'Окно')}</span></label>`).join('') || '<div class="claim-muted">Окон нет.</div>'}
    <div class="claim-muted">Кто делал исходную работу</div>
    ${crew.map(id => `<label class="claim-check"><input type="checkbox" name="claim-crew" value="${academyEsc(id)}" checked><span>${academyEsc(getUser(id)?.name || id)}</span></label>`).join('') || '<div class="claim-muted">Исполнители не указаны.</div>'}
    <div class="claim-file"><div class="claim-muted">Фото или видео</div><input id="claim-files" class="claim-file-input" type="file" accept="image/*,.heic,.heif,video/mp4,video/quicktime" multiple onchange="claimShowFileNames(this)"><label class="claim-file-btn" for="claim-files">Добавить фото/видео</label><span class="claim-file-name" id="claim-file-name">Файлы не выбраны</span></div>
    <div class="claim-actions"><button type="button" class="btn-primary" onclick="claimSaveCreate('${orderId}')">Сохранить</button><button type="button" class="btn-ghost" onclick="closeModal()">Отмена</button></div>
  </div></div>`;
  render();
}
async function claimReadFiles(input) {
  const files = [...(input?.files || [])];
  const photos = [];
  const videos = [];
  for (const file of files) {
    const type = typeof crmFileType === 'function' ? crmFileType(file) : (file.type || '');
    if (type.startsWith('video/') || /\.(mov|mp4|m4v)$/i.test(file.name || '')) {
      if (file.size > 40 * 1024 * 1024) { alert('Видео больше 40 МБ. Снимите короче.'); continue; }
      const url = await new Promise(resolve => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result || '')); reader.readAsDataURL(file); });
      videos.push({ id: 'vid_' + uid(), url, name: file.name || 'видео' });
      continue;
    }
    const form = new FormData();
    form.append('photo', file);
    const response = await fetch('/api/v1/legacy-crm/claim-photo', { method: 'POST', body: form });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload?.data?.photo) { alert(payload?.errors?.[0]?.message || 'Фото не загрузилось.'); continue; }
    photos.push({ id: 'ph_' + uid(), url: payload.data.photo, kind: 'client' });
  }
  return { photos, videos };
}
async function claimSaveCreate(orderId) {
  if (!claimCanManage()) return;
  const order = getOrder(orderId);
  if (!order) return;
  const description = String(document.getElementById('claim-description')?.value || '').trim();
  if (!description) return alert('Опишите, что случилось.');
  const checked = name => [...document.querySelectorAll(`input[name="${name}"]:checked`)].map(input => input.value);
  const media = await claimReadFiles(document.getElementById('claim-files'));
  const claim = {
    id: 'claim_' + uid(),
    orderId,
    clientId: order.clientId || '',
    description,
    serviceKeys: checked('claim-service'),
    windowIds: checked('claim-window'),
    photos: media.photos,
    videos: media.videos,
    type: document.getElementById('claim-type')?.value === 'paid' ? 'paid' : 'warranty',
    source: document.getElementById('claim-source')?.value === 'inspection' ? 'inspection' : 'client_call',
    cause: document.getElementById('claim-cause')?.value || 'other',
    responsibleInstallerIds: checked('claim-crew'),
    status: 'new',
    createdAt: new Date().toISOString(),
    createdBy: state.currentUserId || null,
    checklist: {},
    audit: [],
  };
  claimAudit(claim, 'created', description);
  order.complaints = claimList(order);
  order.complaints.push(claim);
  order.timeline = order.timeline || [];
  order.timeline.push({ at: claim.createdAt, by: state.currentUserId, key: 'complaint_opened', note: `Рекламация: ${description}` });
  // Client notification stays off until the owner turns the setting on. Nothing is sent from here.
  save(); closeModal(); render();
}
function claimOpenAssign(orderId, claimId) {
  if (!claimCanManage()) return;
  const { order, claim } = claimFind(orderId, claimId);
  if (!order || !claim) return;
  const installers = usersByRole('installer');
  state.modal = `<div class="modal-backdrop" onclick="if(event.target===this)closeModal()"><div class="modal-content claim-dialog" style="max-width:28rem">
    <h3>Назначить выезд</h3>
    <label>Монтажник<select id="claim-assignee">${installers.map(user => `<option value="${academyEsc(user.id)}">${academyEsc(user.name)}</option>`).join('')}</select></label>
    <label>Дата и время<input id="claim-when" type="datetime-local"></label>
    <div class="claim-actions"><button type="button" class="btn-primary" onclick="claimSaveAssign('${orderId}','${claimId}')">Назначить</button><button type="button" class="btn-ghost" onclick="closeModal()">Отмена</button></div>
  </div></div>`;
  render();
}
function claimSaveAssign(orderId, claimId) {
  if (!claimCanManage()) return;
  const { order, claim } = claimFind(orderId, claimId);
  if (!order || !claim || claim.archived) return;
  const assigneeId = String(document.getElementById('claim-assignee')?.value || '');
  const local = String(document.getElementById('claim-when')?.value || '');
  if (!assigneeId || !local) return alert('Выберите монтажника и время.');
  claim.assigneeId = assigneeId;
  // Same office clock as a montage: the datetime the manager typed, not a UTC shift.
  claim.scheduledAt = claimWallClock(local);
  claim.status = 'scheduled';
  order.complaintAt = claim.scheduledAt;
  claimAudit(claim, 'scheduled', `${getUser(assigneeId)?.name || ''} ${claim.scheduledAt}`);
  save(); closeModal(); render();
}
function claimReject(orderId, claimId) {
  if (!claimCanManage()) return;
  const reason = prompt('Почему рекламация отклонена?');
  if (!reason) return;
  const { order, claim } = claimFind(orderId, claimId);
  if (!order || !claim) return;
  claim.status = 'rejected';
  claim.rejectReason = String(reason).slice(0, 300);
  claimAudit(claim, 'rejected', claim.rejectReason);
  save(); render();
}
function claimArchive(orderId, claimId) {
  if (!claimCanManage()) return;
  const { order, claim } = claimFind(orderId, claimId);
  if (!order || !claim) return;
  claim.archived = true;
  claimAudit(claim, 'archived', 'Рекламация в архиве');
  save(); render();
}
function claimLaborAmount(claim) {
  const rules = claimSettings();
  if (claim?.type !== 'warranty') return 0;
  if (rules.payMode === 'fixed') return rules.fixed;
  if (rules.payMode === 'hourly') return rules.hourly * Math.max(0, Number(claim.hours) || 0);
  return 0;
}
function claimPostCosts(order, claim) {
  if (!order || !claim || claim.costsPosted) return;
  const labor = claimLaborAmount(claim);
  const film = Math.max(0, Number(claim.filmCost) || 0);
  const materials = Math.max(0, Number(claim.materialCost) || 0);
  order.extraExpenses = Array.isArray(order.extraExpenses) ? order.extraExpenses : [];
  const add = (label, amount) => {
    if (!(amount > 0)) return;
    order.extraExpenses.push({ id: 'claimexp_' + uid(), type: 'other', label, amount, plannedAmount: amount, actualAmount: amount, claimId: claim.id, actual: true });
  };
  add(`Рекламация · работа`, labor);
  add(`Рекламация · плёнка`, film);
  add(`Рекламация · материалы`, materials);
  if (film > 0 && claim.catalogId && typeof historyTakeFilmFromRolls === 'function') {
    try { historyTakeFilmFromRolls(order, claim.catalogId, Number(claim.filmSqft) || 0, new Date().toISOString(), 'Рекламация'); } catch (error) { /* the cost line is already on the project */ }
  }
  claim.costsPosted = true;
  claim.laborCost = labor;
}
function claimOpenWork(orderId, claimId) {
  const { order, claim } = claimFind(orderId, claimId);
  const user = currentUser();
  if (!order || !claim || !user) return;
  if (user.role === 'installer' && claim.assigneeId !== user.id) return alert('Эта рекламация назначена другому монтажнику.');
  claimEnsureCss();
  if (claim.status === 'scheduled') { claim.status = 'in_progress'; claimAudit(claim, 'started', 'Выезд начат'); save(); }
  state.modal = `<div class="modal-backdrop" onclick="if(event.target===this)closeModal()"><div class="modal-content claim-dialog" style="max-width:32rem" data-claim-work="${academyEsc(claim.id)}">
    <h3>Рекламация · ${academyEsc(order.number || '')}</h3>
    <p>${academyEsc(claim.description || '')}</p>
    ${CLAIM_CHECKLIST.map(([id, label]) => `<label class="claim-check"><input type="checkbox" ${claim.checklist?.[id] ? 'checked' : ''} onchange="claimToggleCheck('${orderId}','${claimId}','${id}',this.checked)"> ${label}</label>`).join('')}
    <label>Фото до<input type="file" accept="image/*,.heic,.heif" onchange="claimAddWorkPhoto('${orderId}','${claimId}','before',this)"></label>
    <label>Фото после<input type="file" accept="image/*,.heic,.heif" onchange="claimAddWorkPhoto('${orderId}','${claimId}','after',this)"></label>
    <div class="claim-photos">${(claim.photos || []).map(photo => `<img src="${academyEsc(photo.url || '')}" alt="">`).join('')}</div>
    ${claimCanManage() ? `<label>Часы работы<input id="claim-hours" type="number" min="0" step="0.5" value="${Number(claim.hours) || ''}"></label>
      <label>Плёнка, $<input id="claim-film" type="number" min="0" step="1" value="${Number(claim.filmCost) || ''}"></label>
      <label>Материалы, $<input id="claim-materials" type="number" min="0" step="1" value="${Number(claim.materialCost) || ''}"></label>` : ''}
    <div class="claim-actions">
      <button type="button" class="btn-primary" onclick="claimOpenAct('${orderId}','${claimId}')">Закрыть актом</button>
      <button type="button" class="btn-ghost" onclick="closeModal()">Закрыть</button>
    </div>
  </div></div>`;
  render();
}
function claimToggleCheck(orderId, claimId, key, on) {
  const { claim } = claimFind(orderId, claimId);
  if (!claim) return;
  claim.checklist = claim.checklist || {};
  claim.checklist[key] = !!on;
  save();
}
async function claimAddWorkPhoto(orderId, claimId, kind, input) {
  const { claim } = claimFind(orderId, claimId);
  if (!claim) return;
  const media = await claimReadFiles(input);
  claim.photos = [...(claim.photos || []), ...media.photos.map(photo => ({ ...photo, kind }))];
  save(); claimOpenWork(orderId, claimId);
}
// The claim act's own signature field. The project's act is signed only by the client's
// link (Owner, 2026-12-20), so the CRM page has no pad of its own any more.
function claimPadInit() {
  const canvas = document.getElementById('claim-sign-pad');
  if (!canvas || canvas.dataset.ready) return;
  canvas.dataset.ready = '1';
  canvas.dataset.strokes = '0';
  const ctx = canvas.getContext('2d');
  ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0f172a';
  let drawing = false;
  const point = event => {
    const rect = canvas.getBoundingClientRect();
    return { x: (event.clientX - rect.left) * canvas.width / rect.width, y: (event.clientY - rect.top) * canvas.height / rect.height };
  };
  canvas.addEventListener('pointerdown', event => { drawing = true; canvas.setPointerCapture?.(event.pointerId); const p = point(event); ctx.beginPath(); ctx.moveTo(p.x, p.y); event.preventDefault(); });
  canvas.addEventListener('pointermove', event => { if (!drawing) return; const p = point(event); ctx.lineTo(p.x, p.y); ctx.stroke(); canvas.dataset.strokes = String(Number(canvas.dataset.strokes || 0) + 1); event.preventDefault(); });
  const stop = () => { drawing = false; };
  canvas.addEventListener('pointerup', stop);
  canvas.addEventListener('pointercancel', stop);
  canvas.addEventListener('pointerleave', stop);
}
function claimPadClear() {
  const canvas = document.getElementById('claim-sign-pad');
  if (!canvas) return;
  canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
  canvas.dataset.strokes = '0';
}
function claimOpenAct(orderId, claimId) {
  const { order, claim } = claimFind(orderId, claimId);
  if (!order || !claim) return;
  if (claimCanManage()) {
    claim.hours = Number(document.getElementById('claim-hours')?.value) || claim.hours || 0;
    claim.filmCost = Number(document.getElementById('claim-film')?.value) || claim.filmCost || 0;
    claim.materialCost = Number(document.getElementById('claim-materials')?.value) || claim.materialCost || 0;
  }
  const client = getClient(order.clientId) || {};
  state.claimAct = { orderId, claimId };
  claimEnsureCss();
  state.modal = `<div class="modal-backdrop"><div class="modal-content claim-dialog" style="max-width:34rem" data-claim-act="${academyEsc(claim.id)}">
    <div class="text-xs font-semibold">Акт по рекламации</div>
    <h3 class="font-black text-xl mt-1">${academyEsc(order.number || '')} · ${academyEsc(client.name || '')}</h3>
    <p class="text-sm">${academyEsc(claim.description || '')}</p>
    <label class="mt-3">Имя клиента</label>
    <input id="claim-sign-name" value="${academyEsc(client.name || '')}">
    <label class="mt-3">Подпись</label>
    <canvas id="claim-sign-pad" class="claim-sign-pad" width="600" height="220" aria-label="Подпись клиента"></canvas>
    <label class="claim-check mt-3"><input id="claim-sign-accept" type="checkbox"><span>Работы по рекламации выполнены и приняты.</span></label>
    <div class="flex gap-2 mt-4 flex-wrap">
      <button class="btn-primary flex-1" onclick="claimConfirmAct()">Подписать</button>
      <button class="btn-ghost" onclick="claimPadClear()">Стереть</button>
      <button class="btn-ghost" onclick="closeModal()">Отмена</button>
    </div>
  </div></div>`;
  render();
  setTimeout(claimPadInit, 0);
}
function claimConfirmAct() {
  const pending = state.claimAct;
  if (!pending) return;
  const { order, claim } = claimFind(pending.orderId, pending.claimId);
  if (!order || !claim) return;
  const name = String(document.getElementById('claim-sign-name')?.value || '').trim();
  const accepted = document.getElementById('claim-sign-accept')?.checked;
  const canvas = document.getElementById('claim-sign-pad');
  if (!name || !accepted || !canvas || Number(canvas.dataset.strokes || 0) < 3) return alert('Нужны имя, подпись и подтверждение.');
  claim.actSignature = { name, image: canvas.toDataURL('image/png'), signedAt: new Date().toISOString() };
  claim.actSignedAt = claim.actSignature.signedAt;
  claim.status = 'resolved';
  claimAudit(claim, 'resolved', `Акт подписан: ${name}`);
  claimPostCosts(order, claim);
  order.timeline = order.timeline || [];
  order.timeline.push({ at: claim.actSignedAt, by: state.currentUserId, key: 'complaint_resolved', note: `Рекламация устранена, акт: ${name}` });
  save(); closeModal(); render();
}
function claimMakeInvoice(orderId, claimId) {
  if (!claimCanManage()) return;
  const { order, claim } = claimFind(orderId, claimId);
  if (!order || !claim || claim.type !== 'paid') return;
  const amount = Math.max(0, Number(prompt('Сумма счёта по рекламации, $', String(claim.invoiceAmount || ''))) || 0);
  if (!(amount > 0)) return;
  order.invoices = Array.isArray(order.invoices) ? order.invoices : [];
  const invoice = { id: 'inv_' + uid(), number: `CL-${order.number || order.id}`, amount, claimId: claim.id, createdAt: new Date().toISOString(), note: claim.description };
  order.invoices.push(invoice);
  claim.invoiceId = invoice.id;
  claim.invoiceAmount = amount;
  claimAudit(claim, 'invoice', String(amount));
  save();
  if (typeof openProjectInvoice === 'function') openProjectInvoice(orderId);
  else render();
}
function claimAll() {
  return (db.orders || []).flatMap(order => claimList(order).map(claim => ({ order, claim })));
}
function renderClaims() {
  if (!claimCanManage()) return '<div class="card">Рекламации видят владелец и менеджер.</div>';
  claimEnsureCss();
  const showArchive = !!state.claimShowArchive;
  const rows = claimAll().filter(item => showArchive ? item.claim.archived : !item.claim.archived);
  const open = rows.filter(item => !['resolved', 'rejected'].includes(item.claim.status));
  claimShowFocused();
  return `<section class="claim-list" data-claims-list>
    <div class="claim-card"><div class="claim-head"><h3>Рекламации</h3><button type="button" class="btn-primary text-sm" onclick="claimOpenPicker()">+ Рекламация</button></div><div class="claim-muted">Открыто ${open.length}. SLA ${claimSettings().slaHours} ч. Уведомления клиенту выключены.</div>
      <label class="claim-check"><input type="checkbox" ${showArchive ? 'checked' : ''} onchange="state.claimShowArchive=this.checked;render()"> Показать архив</label></div>
    ${rows.map(({ order, claim }) => claimCardHtml(order, claim)).join('') || '<div class="claim-card">Рекламаций нет.</div>'}
  </section>`;
}
function claimPulseHtml() {
  if (!claimCanManage()) return '';
  const open = claimAll().filter(item => !item.claim.archived && !['resolved', 'rejected'].includes(item.claim.status));
  const overdue = open.filter(item => claimSla(item.claim).overdue);
  return `<button type="button" class="pulse-metric" onclick="selectAppView('claims')"><span class="pulse-metric-copy"><b>Рекламации</b><small>Открытые · просрочено ${overdue.length}</small></span><strong>${open.length}</strong></button>`;
}
function claimAnalyticsHtml() {
  const installers = usersByRole('installer');
  const rows = installers.map(user => {
    const jobs = (db.orders || []).filter(order => (order.installerIds || []).includes(user.id)).length;
    const claims = claimAll().filter(item => (item.claim.responsibleInstallerIds || []).includes(user.id) && !item.claim.archived).length;
    const rate = jobs ? Math.round(claims / jobs * 100) : 0;
    return `<div class="claim-muted">${academyEsc(user.name)}: ${claims} из ${jobs} · ${rate}%</div>`;
  }).join('');
  return `<section class="claim-card" data-claim-analytics style="margin:12px 0"><h3>Рекламации по монтажникам</h3>${rows || '<div class="claim-muted">Монтажников нет.</div>'}</section>`;
}
function claimInstallerTodayHtml(user) {
  if (!user || user.role !== 'installer') return '';
  const today = typeof localDateKey === 'function' ? localDateKey() : '';
  const jobs = claimAll().filter(({ claim }) => claim.assigneeId === user.id && !claim.archived && ['scheduled', 'in_progress'].includes(claim.status) && claim.scheduledAt && (!today || claimDayKey(claim.scheduledAt) === today));
  if (!jobs.length) return '';
  claimEnsureCss();
  return `<section class="claim-card" data-claim-today><b>Рекламации сегодня</b>${jobs.map(({ order, claim }) => `<div style="margin-top:8px"><div>${academyEsc(order.number || '')} · ${academyEsc(claim.description || '')}</div><button type="button" class="btn-primary text-sm" onclick="claimOpenWork('${order.id}','${claim.id}')">Открыть</button></div>`).join('')}</section>`;
}
function claimSettingsHtml() {
  if (currentUser()?.role !== 'owner') return '';
  const rules = claimSettings();
  return `<div class="claim-card" data-claim-settings><b>Рекламации</b>
    <label class="claim-muted">SLA, часов<input type="number" min="1" value="${rules.slaHours}" onchange="claimSaveSetting('slaHours',this.value)"></label>
    <label class="claim-muted">Оплата переделки по гарантии<select onchange="claimSaveSetting('payMode',this.value)"><option value="none" ${rules.payMode === 'none' ? 'selected' : ''}>$0 — свой дефект исходной бригады</option><option value="hourly" ${rules.payMode === 'hourly' ? 'selected' : ''}>Почасовая</option><option value="fixed" ${rules.payMode === 'fixed' ? 'selected' : ''}>Фикс</option></select></label>
    <label class="claim-muted">Ставка часа, $<input type="number" min="0" value="${rules.hourly}" onchange="claimSaveSetting('hourly',this.value)"></label>
    <label class="claim-muted">Фикс, $<input type="number" min="0" value="${rules.fixed}" onchange="claimSaveSetting('fixed',this.value)"></label>
    <label class="claim-check"><input type="checkbox" ${rules.clientNotify ? 'checked' : ''} onchange="claimSaveSetting('clientNotify',this.checked)"> Уведомлять клиента — только после «да» владельца</label>
  </div>`;
}
function claimSaveSetting(key, value) {
  if (currentUser()?.role !== 'owner') return;
  db.settings.claimRules = { ...claimSettings(), [key]: key === 'clientNotify' ? value === true : (key === 'payMode' ? value : Number(value) || 0) };
  save(); render();
}

function orderUserCanAccess(order, user = currentUser()) {
  if (orderUserOwns(order, user) || orderUserCanMeasure(order, user) || orderUserCanInstall(order, user)) return true;
  return !!user && user.role === 'installer' && claimList(order).some(claim => claimAssignedTo(claim, user.id));
}
function installerVisibleOrders(userId) {
  return db.orders.filter(order => !orderIsHistoricalDraft(order) && ((order.installerIds || []).includes(userId) || claimList(order).some(claim => claimAssignedTo(claim, userId))));
}
function orderUserCanSeeSchedule(o, user = currentUser()) {
  if (!o || !user) return false;
  // The office calendar is one shared schedule. A manager sees every visit, not only his own projects.
  // The card may say manager, MANAGER, sales, office or Менеджер: those are the same office role.
  const role = String(user.role || '').trim().toLowerCase();
  if (role === 'owner' || role === 'manager' || role === 'sales' || role === 'office' || role === 'менеджер' || role === 'владелец') return true;
  return orderUserCanAccess(o, user);
}
function orderMatchesCalendarRole(o, eventType) {
  const u = currentUser();
  if (!u) return true;
  if (!orderUserCanSeeSchedule(o, u)) return false;
  if (u.role === 'measurer') return eventType === 'measure' && o.measurerId === u.id;
  if (u.role === 'installer') {
    if (eventType === 'install') return (o.installerIds || []).includes(u.id);
    if (eventType === 'complaint') return claimList(o).some(claim => claim.assigneeId === u.id && !claim.archived);
    return false;
  }
  const assignee = calendarAssigneeFilterValue();
  if (assignee !== 'all' && !calendarEventAssigneeIds(o, eventType).includes(assignee)) return false;
  const filter = calendarRoleFilterValue();
  if (filter === 'mine') return o.managerId === u.id;
  if (filter === 'consultations') return eventType === 'consultation';
  if (filter === 'measurements') return eventType === 'measure';
  if (filter === 'installations') return eventType === 'install';
  if (filter === 'complaints') return eventType === 'complaint';
  return true;
}
function calendarEventAssigneeIds(o, eventType) {
  if (eventType === 'measure') return [o.measurerId].filter(Boolean);
  if (eventType === 'install') return (o.installerIds || []).filter(Boolean);
  if (eventType === 'complaint') return [...new Set(claimList(o).map(claim => claim.assigneeId).filter(Boolean))];
  return [o.managerId].filter(Boolean);
}
function calendarEventPeople(ev) {
  if (ev.historicalSource) return ev.sourceAssignee ? `${ev.sourceAssignee} (TintWiz)` : 'Исполнитель в TintWiz не указан';
  const o = ev.o;
  if (o._canonicalConsultationId) return o._canonicalConsultantName || o._canonicalManagerName || 'Ответственный не назначен';
  if (ev.kind === 'measure') return getUser(o.measurerId)?.name || 'Замерщик не назначен';
  if (ev.kind === 'install') {
    const staff = (o.installerIds || []).map(id => getUser(id)?.name).filter(Boolean);
    const hired = (o.hiredNames || []).map(name => String(name || '').trim()).filter(Boolean);
    return [...staff, ...hired].join(', ') || 'Специалисты по установке не назначены';
  }
  if (ev.kind === 'complaint') {
    const names = [...new Set(claimList(o).filter(claim => !claim.archived && claim.assigneeId).map(claim => getUser(claim.assigneeId)?.name).filter(Boolean))];
    return names.join(', ') || getUser(o.complaintOwnerId || o.managerId)?.name || 'Ответственный не назначен';
  }
  return getUser(o.managerId)?.name || 'Менеджер не назначен';
}
function calendarEventDatesForOrder(o, type) {
  if (!o) return [];
  if (type === 'complaint') {
    const nested = claimList(o).filter(claim => !claim.archived && claim.scheduledAt && claim.status !== 'rejected').map(claim => ({
      at: claim.scheduledAt,
      source: claim.id,
      note: claim.description || 'Рекламация',
    }));
    if (nested.length) return nested;
    const fields = ['complaintAt', 'reclamationAt', 'warrantyAt', 'serviceCallAt', 'complaintScheduledAt'];
    return fields.map(field => o[field] ? ({ at: o[field], source: field }) : null).filter(Boolean);
  }
  const info = orderEventInfo(type);
  return info.field && o[info.field] ? [{ at: o[info.field], source: info.field }] : [];
}
