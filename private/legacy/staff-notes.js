/*
 * Staff notes on the project card. They are the existing order comments:
 * timeline events with key "notes" (saveOrderComment). Lead notes arrive here
 * when the lead becomes a project, marked "из лида".
 */

function staffNotesCanWrite() {
  const role = currentUser()?.role;
  return role === 'owner' || role === 'manager';
}

function staffNotesCanRead() {
  const role = currentUser()?.role;
  return role === 'owner' || role === 'manager' || role === 'measurer' || role === 'installer';
}

function staffNotesEnsureCss() {
  if (document.getElementById('staff-notes-css')) return;
  const style = document.createElement('style');
  style.id = 'staff-notes-css';
  style.textContent = '.crm-notes{margin-top:.75rem;padding:.7rem .75rem;border:1px solid #d2e3da;border-radius:10px;background:#fff;color:#002e32}.crm-notes-head{display:flex;align-items:center;gap:.4rem;margin-bottom:.45rem;font-size:.9rem}.crm-notes-count,.crm-notes-chip,.crm-note-pill{display:inline-flex;align-items:center;min-height:1.25rem;padding:0 .4rem;border-radius:4px;background:#d2e3da;color:#002e32;font-size:.7rem;font-weight:700}.crm-notes-add{display:flex;gap:.4rem}.crm-notes-add input{flex:1;min-width:0;min-height:44px;padding:0 .7rem;border:1px solid #3f4f4b;border-radius:8px;background:#fff;color:#002e32;font-weight:600}.crm-notes-save{flex:0 0 auto;min-height:44px;padding:0 .8rem;border:0;border-radius:8px;background:#004d4f;color:#f7f8f9;font-weight:700;white-space:nowrap}.crm-notes-list{list-style:none;margin:.55rem 0 0;padding:0;display:grid;gap:.45rem}.crm-note{display:flex;gap:.5rem}.crm-note-avatar{width:28px;height:28px;border-radius:50%;object-fit:cover}.crm-note-avatar-empty{display:inline-flex;align-items:center;justify-content:center;background:#004d4f;color:#f7f8f9;font-size:.65rem;font-weight:700}.crm-note-body{min-width:0;flex:1}.crm-note-meta{display:flex;flex-wrap:wrap;gap:.35rem;font-size:.75rem;color:#004d4f}.crm-note-meta b,.crm-note p{color:#002e32}.crm-note p{margin:.15rem 0 0;white-space:pre-wrap;overflow-wrap:anywhere;font-size:.9rem;font-weight:500}.crm-note-actions{display:flex;flex-wrap:wrap;gap:.35rem;margin-top:.2rem}.crm-note-actions button,.crm-notes-more{min-height:32px;border:0;background:transparent;color:#004d4f;font-size:.75rem;font-weight:700;text-decoration:underline}.crm-notes-empty{margin:.4rem 0 0;color:#004d4f;font-size:.8rem}html[data-rp-crm-theme="emerald"] .crm-notes{background:#0f3d30;border-color:#8fd0b4;color:#f7fffb}html[data-rp-crm-theme="emerald"] .crm-notes-count,html[data-rp-crm-theme="emerald"] .crm-notes-chip,html[data-rp-crm-theme="emerald"] .crm-note-pill{background:#1c4236;color:#effbf5}html[data-rp-crm-theme="emerald"] .crm-notes-add input{background:#1c4236;border-color:#d5efe4;color:#f7fffb}html[data-rp-crm-theme="emerald"] .crm-notes-save,html[data-rp-crm-theme="emerald"] .crm-note-avatar-empty{background:#0b6b4e;color:#f7fffb}html[data-rp-crm-theme="emerald"] .crm-note-meta,html[data-rp-crm-theme="emerald"] .crm-note-actions button,html[data-rp-crm-theme="emerald"] .crm-notes-more,html[data-rp-crm-theme="emerald"] .crm-notes-empty{color:#bad8ce}html[data-rp-crm-theme="emerald"] .crm-note-meta b,html[data-rp-crm-theme="emerald"] .crm-note p{color:#f7fffb}';
  document.head.appendChild(style);
}

function staffNotesTime(iso) {
  const date = new Date(iso);
  if (!iso || Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('ru-RU', { timeZone: 'America/Los_Angeles', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function staffNotesInitials(name) {
  return String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0].toUpperCase()).join('') || '•';
}

function staffNotesOf(order) {
  const people = {};
  (db.users || []).forEach(user => { people[user.id] = user; });
  return (order?.timeline || []).map((event, index) => ({ event, index })).filter(row => row.event && row.event.key === 'notes' && String(row.event.note || '').trim()).map(row => {
    const event = row.event;
    const person = people[event.by] || {};
    return {
      id: event.id || ('legacy:' + (event.at || '') + ':' + row.index),
      index: row.index,
      text: String(event.note || '').trim(),
      authorId: event.by || '',
      authorName: person.name || event.authorName || 'Сотрудник',
      authorPhoto: typeof person.photo === 'string' ? person.photo : '',
      at: event.at || '',
      editedAt: event.editedAt || '',
      pinned: event.pinned === true,
      archived: event.archived === true,
      fromLead: event.fromLead === true,
    };
  }).sort((a, b) => (a.pinned === b.pinned ? String(b.at).localeCompare(String(a.at)) : (a.pinned ? -1 : 1)));
}

function staffNotesActiveCount(order) {
  return staffNotesOf(order).filter(note => !note.archived).length;
}

function staffNotesChipHtml(order) {
  const notes = staffNotesOf(order).filter(note => !note.archived);
  if (!notes.length) return '';
  const latest = notes[0];
  return `<span class="crm-notes-chip" data-notes-count="${notes.length}" title="${academyEsc(latest.authorName + ': ' + latest.text)}">Заметки · ${notes.length}</span>`;
}

function staffNotesFind(order, noteId) {
  return (order.timeline || []).find((event, index) => event && event.key === 'notes' && (event.id === noteId || (!event.id && noteId === 'legacy:' + (event.at || '') + ':' + index)));
}

function staffNotesHtml(order) {
  if (!order || !staffNotesCanRead()) return '';
  staffNotesEnsureCss();
  if (order.canonicalLeadId) staffNotesCarrySoon(order);
  const owner = currentUser()?.role === 'owner';
  const showArchived = owner && state.staffNotesArchived === order.id;
  const expanded = state.staffNotesOpen === order.id;
  const all = staffNotesOf(order);
  const active = all.filter(note => !note.archived);
  const pool = showArchived ? all : active;
  const shown = expanded ? pool : active.slice(0, 3);
  const write = staffNotesCanWrite();
  const me = currentUser()?.id || '';
  const rows = shown.map(note => {
    const photo = note.authorPhoto && /^(data:image\/|https?:\/\/|\/)/.test(note.authorPhoto)
      ? `<img class="crm-note-avatar" src="${note.authorPhoto}" alt="">`
      : `<span class="crm-note-avatar crm-note-avatar-empty">${academyEsc(staffNotesInitials(note.authorName))}</span>`;
    const editing = state.staffNotesEdit === note.id;
    return `<li class="crm-note${note.archived ? ' is-archived' : ''}" data-note-id="${academyEsc(note.id)}">${photo}<div class="crm-note-body"><div class="crm-note-meta"><b>${academyEsc(note.authorName)}</b><span>${academyEsc(staffNotesTime(note.editedAt || note.at))}</span>${note.pinned ? '<span class="crm-note-pill">Закреплена</span>' : ''}${note.fromLead ? '<span class="crm-note-pill">из лида</span>' : ''}${note.archived ? '<span class="crm-note-pill">В архиве</span>' : ''}</div>${editing ? `<form class="crm-notes-add" onsubmit="event.preventDefault(); staffNotesSaveEdit('${order.id}','${academyEsc(jsQuote(note.id))}')"><input id="staff-note-edit" value="${academyEsc(note.text)}" aria-label="Текст заметки"><button class="crm-notes-save" type="submit">Сохранить</button></form>` : `<p>${academyEsc(note.text)}</p>`}${write ? `<div class="crm-note-actions"><button type="button" onclick="staffNotesPin('${order.id}','${academyEsc(jsQuote(note.id))}')">${note.pinned ? 'Открепить' : 'Закрепить'}</button>${note.authorId === me && !note.archived ? `<button type="button" onclick="staffNotesEdit('${academyEsc(jsQuote(note.id))}')">Изменить</button>` : ''}${!note.archived ? `<button type="button" onclick="staffNotesArchive('${order.id}','${academyEsc(jsQuote(note.id))}',true)">В архив</button>` : (owner ? `<button type="button" onclick="staffNotesArchive('${order.id}','${academyEsc(jsQuote(note.id))}',false)">Вернуть</button>` : '')}</div>` : ''}</div></li>`;
  }).join('');
  return `<section class="crm-notes" data-project-notes="${academyEsc(order.id)}"><div class="crm-notes-head"><b>Заметки</b>${active.length ? `<span class="crm-notes-count">${active.length}</span>` : ''}</div>${write ? `<form class="crm-notes-add" onsubmit="event.preventDefault(); staffNotesAdd('${order.id}')"><input id="staff-note-new-${academyEsc(order.id)}" maxlength="2000" placeholder="+ Заметка" aria-label="Новая заметка" onkeydown="if(event.key==='Enter'){event.preventDefault();staffNotesAdd('${order.id}')}"><button class="crm-notes-save" type="submit">Сохранить</button></form>` : ''}${rows ? `<ul class="crm-notes-list">${rows}</ul>` : '<p class="crm-notes-empty">Заметок пока нет.</p>'}${active.length > 3 ? `<button type="button" class="crm-notes-more" onclick="state.staffNotesOpen=state.staffNotesOpen==='${order.id}'?'':'${order.id}';render()">${expanded ? 'Свернуть' : 'Все заметки (' + active.length + ')'}</button>` : ''}${owner ? `<button type="button" class="crm-notes-more" onclick="state.staffNotesArchived=state.staffNotesArchived==='${order.id}'?'':'${order.id}';render()">${showArchived ? 'Скрыть архив' : 'Показать архив'}</button>` : ''}</section>`;
}

function staffNotesAdd(orderId) {
  if (!staffNotesCanWrite()) return;
  const order = getOrder(orderId);
  const input = document.getElementById('staff-note-new-' + orderId);
  const text = String(input?.value || '').trim().slice(0, 2000);
  if (!order || !text) return;
  order.timeline = order.timeline || [];
  order.timeline.push({ id: 'n' + uid(), at: new Date().toISOString(), key: 'notes', by: state.currentUserId, authorName: currentUser()?.name || '', note: text });
  if (input) input.value = '';
  save();
  render();
}

function staffNotesPin(orderId, noteId) {
  if (!staffNotesCanWrite()) return;
  const order = getOrder(orderId);
  const event = order && staffNotesFind(order, noteId);
  if (!event) return;
  if (!event.id) event.id = noteId;
  event.pinned = event.pinned !== true;
  save();
  render();
}

function staffNotesEdit(noteId) {
  state.staffNotesEdit = noteId;
  render();
  setTimeout(() => document.getElementById('staff-note-edit')?.focus(), 30);
}

function staffNotesSaveEdit(orderId, noteId) {
  if (!staffNotesCanWrite()) return;
  const order = getOrder(orderId);
  const event = order && staffNotesFind(order, noteId);
  const text = String(document.getElementById('staff-note-edit')?.value || '').trim().slice(0, 2000);
  if (!event || !text) return;
  if (event.by && event.by !== state.currentUserId) return;
  event.note = text;
  event.editedAt = new Date().toISOString();
  if (!event.id) event.id = noteId;
  state.staffNotesEdit = '';
  save();
  render();
}

function staffNotesArchive(orderId, noteId, archived) {
  if (!staffNotesCanWrite()) return;
  if (!archived && currentUser()?.role !== 'owner') return;
  const order = getOrder(orderId);
  const event = order && staffNotesFind(order, noteId);
  if (!event) return;
  if (!event.id) event.id = noteId;
  event.archived = archived === true;
  save();
  render();
}

function staffNotesCarrySoon(order) {
  if (!order?.canonicalLeadId || order._staffNotesCarried) return;
  order._staffNotesCarried = true;
  staffNotesCarryFromLead(order).catch(() => { order._staffNotesCarried = false; });
}

async function staffNotesCarryFromLead(order) {
  if (!order?.canonicalLeadId) return;
  const response = await fetch('/api/v1/leads/' + encodeURIComponent(order.canonicalLeadId) + '/notes', { credentials: 'same-origin' });
  if (!response.ok) return;
  const body = await response.json().catch(() => null);
  const notes = Array.isArray(body?.data?.notes) ? body.data.notes : [];
  order.timeline = order.timeline || [];
  const known = new Set(order.timeline.map(event => event && event.leadNoteId).filter(Boolean));
  let added = false;
  notes.forEach(note => {
    if (!note || note.archived || known.has(note.id)) return;
    order.timeline.push({
      id: 'lead-' + note.id,
      leadNoteId: note.id,
      at: note.at || new Date().toISOString(),
      key: 'notes',
      by: note.authorId || null,
      authorName: note.authorName || '',
      note: note.text,
      pinned: note.pinned === true,
      fromLead: true,
    });
    added = true;
  });
  if (added) { save(); render(); }
}
