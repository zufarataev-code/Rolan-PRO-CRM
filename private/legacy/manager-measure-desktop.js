// Desktop client-size entry for the manager and the owner. The measurer phone
// module and the narrow window under 1024px stay as they are.

function managerDeskUses() {
  if (typeof measureClientSizesForm === 'function' && !measureClientSizesForm()) return false;
  if (typeof measurerEntryUsesPhone === 'function' && measurerEntryUsesPhone()) return false;
  return typeof window !== 'undefined' && window.innerWidth >= 1024;
}

function managerDeskOpen(oid) {
  state.managerDesk = { orderId: oid, issue: '' };
  managerDeskEnsureRoom(oid);
  managerDeskRefresh(oid);
}

function managerDeskRefresh(oid) {
  const order = typeof getOrder === 'function' ? getOrder(oid) : null;
  if (!order) return;
  state.modal = managerDeskHtml(oid);
  if (typeof render === 'function') render();
  managerDeskBind(oid);
}

function managerDeskEnsureRoom(oid) {
  const order = getOrder(oid);
  if (!order) return;
  order.measurements = order.measurements || { rooms: [] };
  if (!(order.measurements.rooms || []).length) {
    order.measurements.rooms = [{ id: uid(), name: 'Комната 1', windows: [] }];
    save();
  }
}

function managerDeskRows(order) {
  const scope = typeof managerActiveMeasureScope === 'function' ? managerActiveMeasureScope(order) : '';
  const rows = [];
  (order.measurements?.rooms || []).forEach(room => {
    (room.windows || []).forEach(win => {
      if (!scope || (win.measureScope || orderMeasureScope(order)) === scope) rows.push({ room, win });
    });
  });
  return rows;
}

function managerDeskShowSize(win, field) {
  if (!win || (win.sizePlaceholder && win.sizePlaceholder[field])) return '';
  const mm = Number(win[field]) || 0;
  if (!(mm > 0)) return '';
  return String(typeof measureMmToInput === 'function' ? measureMmToInput(mm) : mm);
}

function managerDeskToMm(text) {
  const typed = typeof measurerEntryParseSize === 'function' ? measurerEntryParseSize(text) : (parseFloat(String(text || '').replace(',', '.')) || 0);
  if (!(typed > 0)) return 0;
  if (db?.settings?.inputUnits === 'inches' && typeof inches_to_mm === 'function') return Math.round(inches_to_mm(typed) * 100) / 100;
  return Math.round(typed);
}

function managerDeskCommitSize(oid, rid, wid, field, text) {
  const order = getOrder(oid);
  const room = order?.measurements?.rooms?.find(item => item.id === rid);
  const win = room?.windows?.find(item => item.id === wid);
  if (!win) return false;
  const raw = String(text || '').trim();
  if (!raw) return true;
  const mm = managerDeskToMm(raw);
  const width = field === 'width' ? mm : (win.sizePlaceholder && win.sizePlaceholder.width ? 0 : Number(win.width) || 0);
  const height = field === 'height' ? mm : (win.sizePlaceholder && win.sizePlaceholder.height ? 0 : Number(win.height) || 0);
  const sideIssue = mm < 50 ? 'Размер меньше 2 дюймов — проверьте рулетку' : mm > 7620 ? 'Размер больше 300 дюймов — проверьте рулетку' : '';
  const pairIssue = width > 0 && height > 0 && typeof measurerEntrySizeIssue === 'function' ? measurerEntrySizeIssue(width, height) : '';
  const issue = sideIssue || pairIssue;
  if (issue) {
    state.managerDesk = { orderId: oid, issue, roomId: rid, windowId: wid };
    managerDeskRefresh(oid);
    return false;
  }
  win[field] = mm;
  win[field === 'width' ? 'actualWidth' : 'actualHeight'] = mm;
  if (win.sizePlaceholder) {
    delete win.sizePlaceholder[field];
    if (!win.sizePlaceholder.width && !win.sizePlaceholder.height) delete win.sizePlaceholder;
  }
  if (typeof markWindowMeasurementUnverified === 'function') markWindowMeasurementUnverified(win);
  if (typeof syncWindowPanelsForType === 'function') syncWindowPanelsForType(win, win.measureScope || orderMeasureScope(order));
  if (typeof syncSmartWindowPlan === 'function') syncSmartWindowPlan(win, room?.name || '');
  if (typeof invalidateProjectEstimate === 'function') invalidateProjectEstimate(order, 'Изменены размеры окна');
  state.managerDesk = { orderId: oid, issue: '' };
  save();
  return true;
}

function managerDeskSet(oid, rid, wid, field, value) {
  const order = getOrder(oid);
  const room = order?.measurements?.rooms?.find(item => item.id === rid);
  const win = room?.windows?.find(item => item.id === wid);
  if (!win) return;
  if (field === 'room') {
    const next = order.measurements.rooms.find(item => item.id === value);
    if (!next || next.id === room.id) return;
    room.windows = (room.windows || []).filter(item => item.id !== wid);
    next.windows = next.windows || [];
    next.windows.push(win);
  } else if (field === 'name') win.name = value;
  else if (field === 'qty') win.qty = Math.max(1, parseFloat(value) || 1);
  else if (field === 'notes') win.internalNotes = value;
  else if (field === 'glass') {
    const profile = typeof managerGlassProfile === 'function' ? managerGlassProfile(win) : {};
    const next = { construction: profile.construction || 'unknown', treatment: profile.treatment || 'unknown', lowE: Boolean(profile.lowE), tinted: Boolean(profile.tinted) };
    if (value === 'single_pane' || value === 'double_pane_igu') next.construction = value;
    if (value === 'tempered') next.treatment = 'tempered';
    if (value === 'lowe') next.lowE = !next.lowE;
    if (value === 'tint') next.tinted = !next.tinted;
    win.glassConstruction = next.construction;
    win.glassTreatment = next.treatment;
    win.glassLowE = next.lowE;
    win.glassTinted = next.tinted;
    win.glassType = typeof managerGlassProfileLabel === 'function' ? managerGlassProfileLabel(next) : value;
  } else if (field === 'orientation') win.orientation = value;
  else if (field === 'side') win.side = value;
  else if (field === 'access') win.access = value;
  else if (field === 'existingFilm') {
    win.existingFilm = value === 'yes';
    win.removalRequired = value === 'yes';
    win.removal_required = value === 'yes';
  } else if (field === 'thickness') win.glassThicknessMm = Number(value) || 0;
  else if (field === 'attachment') win.security = { ...(win.security || {}), attachment: value };
  else if (field === 'privacyWhen') win.privacy = { ...(win.privacy || {}), when: value };
  else if (field === 'decorGoal') win.decor = { ...(win.decor || {}), goal: value };
  else if (field === 'busbar') {
    win.smart = { ...(win.smart || {}), connectionPointSide: value, busbarSide: value };
    if (typeof syncSmartWindowPlan === 'function') syncSmartWindowPlan(win, room?.name || '');
  } else if (field === 'power') win.smart = { ...(win.smart || {}), powerSupplyLocation: value };
  else if (field === 'controller') win.smart = { ...(win.smart || {}), controllerType: value };
  save();
  managerDeskRefresh(oid);
}

function managerDeskAddRoom(oid) {
  const order = getOrder(oid);
  if (!order) return;
  order.measurements = order.measurements || { rooms: [] };
  const room = { id: uid(), name: 'Комната ' + ((order.measurements.rooms || []).length + 1), windows: [] };
  order.measurements.rooms.push(room);
  save();
  managerDeskAddRow(oid, room.id);
}

function managerDeskAddRow(oid, roomId) {
  const order = getOrder(oid);
  if (!order) return;
  managerDeskEnsureRoom(oid);
  const rooms = order.measurements.rows || order.measurements.rooms;
  const room = rooms.find(item => item.id === roomId) || rooms[rooms.length - 1];
  const scopeKey = typeof managerActiveMeasureScope === 'function' ? managerActiveMeasureScope(order) : orderMeasureScope(order);
  const win = typeof managerWindowDefaults === 'function'
    ? managerWindowDefaults(order, room, { scopeKey })
    : { id: uid(), name: 'Окно', width: 0, height: 0, qty: 1, measureScope: scopeKey };
  win.width = 0;
  win.height = 0;
  win.sizePlaceholder = { width: true, height: true };
  win.internalNotes = win.internalNotes || '';
  room.windows = room.windows || [];
  room.windows.push(win);
  save();
  state.managerDesk = { orderId: oid, issue: '', focus: win.id };
  managerDeskRefresh(oid);
}

function managerDeskDelete(oid, rid, wid) {
  if (typeof managerDeleteWin === 'function') managerDeleteWin(oid, rid, wid);
}

function managerDeskFinish(oid) {
  const order = getOrder(oid);
  const bad = managerDeskRows(order).map(({ room, win }) => {
    const width = win.sizePlaceholder && win.sizePlaceholder.width ? 0 : Number(win.width) || 0;
    const height = win.sizePlaceholder && win.sizePlaceholder.height ? 0 : Number(win.height) || 0;
    const issue = width > 0 && height > 0 && typeof measurerEntrySizeIssue === 'function' ? measurerEntrySizeIssue(width, height) : '';
    return issue ? `${room.name || 'Комната'} · ${win.name || 'Окно'}: ${issue}` : '';
  }).filter(Boolean);
  if (bad.length) {
    state.managerDesk = { orderId: oid, issue: bad[0] };
    managerDeskRefresh(oid);
    return;
  }
  if (typeof orderIsHistoricalDraft === 'function' && orderIsHistoricalDraft(order) && typeof managerMeasureBackToHistoryEntry === 'function') {
    managerMeasureBackToHistoryEntry(oid);
    return;
  }
  if (typeof completeManagerMeasurement === 'function') completeManagerMeasurement(oid);
}

function managerDeskKey(event, oid, rid, wid, field) {
  if (event.key === 'Enter') {
    event.preventDefault();
    if (field === 'width' || field === 'height') managerDeskCommitSize(oid, rid, wid, field, event.target.value);
    const order = getOrder(oid);
    const rows = managerDeskRows(order);
    const index = rows.findIndex(item => item.win.id === wid);
    const nextField = field === 'width' ? 'height' : field === 'height' ? 'qty' : 'width';
    if (field === 'notes' || field === 'qty') {
      if (index === rows.length - 1) managerDeskAddRow(oid, rid);
      else managerDeskFocus(rows[index + 1].win.id, 'width');
      return;
    }
    managerDeskFocus(wid, nextField);
    return;
  }
  if (event.key === 'Tab' && !event.shiftKey && field === 'notes') {
    const rows = managerDeskRows(getOrder(oid));
    if (rows.length && rows[rows.length - 1].win.id === wid) {
      event.preventDefault();
      managerDeskAddRow(oid, rid);
    }
  }
}

function managerDeskFocus(wid, field) {
  requestAnimationFrame(() => {
    const input = document.querySelector(`[data-mmd-win="${wid}"][data-mmd-field="${field}"]`);
    if (input) input.focus();
  });
}

function managerDeskBind(oid) {
  const focus = state.managerDesk?.focus;
  if (focus) {
    state.managerDesk.focus = '';
    managerDeskFocus(focus, 'width');
  }
  if (!window.__managerDeskResize) {
    window.__managerDeskResize = true;
    window.addEventListener('resize', () => {
      const open = state.managerDesk?.orderId;
      if (open && typeof refreshManagerMeasureModal === 'function') refreshManagerMeasureModal(open);
    });
  }
}

function managerDeskSelect(oid, rid, wid, field, value, options) {
  return `<select data-mmd-win="${academyEsc(wid)}" data-mmd-field="${field}" onchange="managerDeskSet('${oid}','${rid}','${wid}','${field}',this.value)">${options.map(item => `<option value="${academyEsc(item.value)}" ${String(item.value) === String(value || '') ? 'selected' : ''}>${academyEsc(item.label)}</option>`).join('')}</select>`;
}

function managerDeskDirectionCells(oid, room, win, scopeKey) {
  const glass = typeof managerGlassProfile === 'function' ? managerGlassProfile(win) : {};
  const glassValue = glass.treatment === 'tempered' ? 'tempered' : (glass.construction === 'double_pane_igu' ? 'double_pane_igu' : glass.construction === 'single_pane' ? 'single_pane' : '');
  const glassCell = managerDeskSelect(oid, room.id, win.id, 'glass', glassValue, [
    { value: '', label: 'Стекло' },
    { value: 'single_pane', label: 'Одинарное' },
    { value: 'double_pane_igu', label: 'Пакет' },
    { value: 'tempered', label: 'Закалённое' },
  ]);
  if (scopeKey === 'smart_film') {
    const smart = win.smart || {};
    const sides = typeof SMART_CONNECTION_POINTS !== 'undefined' ? SMART_CONNECTION_POINTS : [];
    const controllers = typeof SMART_CONTROL_TYPES !== 'undefined' ? SMART_CONTROL_TYPES : [];
    const controllerLabel = { 'Wall switch': 'Настенный выключатель', 'Remote control': 'Пульт', 'Wi-Fi / app': 'Wi-Fi', 'Voice control': 'Голос', 'Smart home relay': 'Реле', 'Multi-zone controller': 'Мультизона' };
    return `<td>${glassCell}</td><td>${managerDeskSelect(oid, room.id, win.id, 'busbar', smart.connectionPointSide || smart.busbarSide || '', [{ value: '', label: 'Шина' }, ...sides.map(side => ({ value: side.id, label: side.label }))])}</td><td><input value="${academyEsc(smart.powerSupplyLocation || '')}" placeholder="Питание" onchange="managerDeskSet('${oid}','${room.id}','${win.id}','power',this.value)"></td><td>${managerDeskSelect(oid, room.id, win.id, 'controller', smart.controllerType || '', [{ value: '', label: 'Контроллер' }, ...controllers.map(item => ({ value: item, label: controllerLabel[item] || item }))])}</td>`;
  }
  if (scopeKey === 'solar_film') {
    const sides = typeof MEASURE_ORIENTATIONS !== 'undefined' ? MEASURE_ORIENTATIONS : [];
    const access = typeof MANAGER_SOLAR_ACCESS_OPTIONS !== 'undefined' ? MANAGER_SOLAR_ACCESS_OPTIONS : [];
    const rec = typeof recommendSolarFilm === 'function' ? recommendSolarFilm(win, db.settings.catalog || []) : null;
    const film = rec?.primary ? `<button type="button" class="mmd-film" title="${academyEsc(rec.reason || '')}" onclick="applySolarFilmRecommend('${oid}','${room.id}','${win.id}','${rec.primary.id}')">${academyEsc(rec.primary.label)}</button>` : '<span class="mmd-muted">Плёнка</span>';
    return `<td>${glassCell}</td><td>${managerDeskSelect(oid, room.id, win.id, 'orientation', win.orientation || '', [{ value: '', label: 'Сторона' }, ...sides.map(side => ({ value: side.value, label: side.label }))])}</td><td>${managerDeskSelect(oid, room.id, win.id, 'side', win.side || '', [{ value: '', label: 'Монтаж' }, { value: 'in', label: 'Изнутри' }, { value: 'out', label: 'Снаружи' }])}</td><td>${managerDeskSelect(oid, room.id, win.id, 'access', win.access || '', [{ value: '', label: 'Доступ' }, ...access.map(item => ({ value: item.id, label: item.label }))])}</td><td>${film}</td>`;
  }
  if (scopeKey === 'protective_film') {
    return `<td>${glassCell}</td><td>${managerDeskSelect(oid, room.id, win.id, 'thickness', win.glassThicknessMm || '', [{ value: '', label: 'Толщина' }, ...[4, 5, 6, 8, 10, 12].map(mm => ({ value: String(mm), label: mm + ' мм' }))])}</td><td>${managerDeskSelect(oid, room.id, win.id, 'attachment', win.security?.attachment || '', [{ value: '', label: 'Крепление' }, { value: 'Edge seal', label: 'Кромочный герметик' }, { value: 'Wet glaze / DOWSIL 995', label: 'Мокрый монтаж' }, { value: 'Mechanical / profile', label: 'Механический профиль' }])}</td>`;
  }
  if (scopeKey === 'privacy_film') {
    const when = typeof MEASURE_PRIVACY_WHEN !== 'undefined' ? MEASURE_PRIVACY_WHEN : [];
    return `<td>${glassCell}</td><td>${managerDeskSelect(oid, room.id, win.id, 'privacyWhen', win.privacy?.when || '', [{ value: '', label: 'Когда закрывать' }, ...when.map(item => ({ value: item, label: item }))])}</td>`;
  }
  if (scopeKey === 'decorative_film') {
    const goals = typeof MEASURE_DECOR_GOALS !== 'undefined' ? MEASURE_DECOR_GOALS : [];
    return `<td>${glassCell}</td><td>${managerDeskSelect(oid, room.id, win.id, 'decorGoal', win.decor?.goal || '', [{ value: '', label: 'Задача' }, ...goals.map(item => ({ value: item, label: item }))])}</td>`;
  }
  return `<td>${glassCell}</td>`;
}

function managerDeskDirectionHeads(scopeKey) {
  if (scopeKey === 'smart_film') return '<th>Стекло</th><th>Шина</th><th>Питание</th><th>Контроллер</th>';
  if (scopeKey === 'solar_film') return '<th>Стекло</th><th>Сторона</th><th>Монтаж</th><th>Доступ</th><th>Плёнка</th>';
  if (scopeKey === 'protective_film') return '<th>Стекло</th><th>Толщина</th><th>Крепление</th>';
  if (scopeKey === 'privacy_film') return '<th>Стекло</th><th>Когда закрывать</th>';
  if (scopeKey === 'decorative_film') return '<th>Стекло</th><th>Задача</th>';
  return '<th>Стекло</th>';
}

function managerDeskTotals(order) {
  const rows = managerDeskRows(order);
  const sqft = rows.reduce((sum, { win }) => {
    const width = win.sizePlaceholder && win.sizePlaceholder.width ? 0 : Number(win.width) || 0;
    const height = win.sizePlaceholder && win.sizePlaceholder.height ? 0 : Number(win.height) || 0;
    return sum + (typeof measurerEntrySqft === 'function' ? measurerEntrySqft(width, height, win.qty || 1) : 0);
  }, 0);
  let rolls = 0;
  let film = 0;
  try {
    const plan = typeof calcFilmPlan === 'function' ? calcFilmPlan(order) : null;
    rolls = (plan?.combinations || []).length;
    film = Number(plan?.consumedSqft || 0);
  } catch (error) { rolls = 0; }
  return { count: rows.length, sqft, rolls, film };
}

function managerDeskHtml(oid) {
  const order = getOrder(oid);
  if (!order) return '';
  const client = typeof getClient === 'function' ? getClient(order.clientId) : null;
  const scopes = typeof orderMeasureScopes === 'function' ? orderMeasureScopes(order) : [];
  const scopeKey = typeof managerActiveMeasureScope === 'function' ? managerActiveMeasureScope(order) : '';
  const scope = typeof measureScopeInfo === 'function' ? measureScopeInfo(scopeKey) : { short: scopeKey };
  const rows = managerDeskRows(order);
  const rooms = order.measurements?.rooms || [];
  const unit = db?.settings?.inputUnits === 'inches' ? 'дюйм' : 'мм';
  const totals = managerDeskTotals(order);
  const issue = state.managerDesk?.orderId === oid ? (state.managerDesk.issue || '') : '';
  const body = rows.map(({ room, win }) => {
    const bad = state.managerDesk?.windowId === win.id && issue;
    return `<tr class="${bad ? 'is-bad' : ''}" data-mmd-row="${academyEsc(win.id)}">
      <td>${managerDeskSelect(oid, room.id, win.id, 'room', room.id, rooms.map(item => ({ value: item.id, label: item.name || 'Комната' })))}</td>
      <td><input data-mmd-win="${academyEsc(win.id)}" data-mmd-field="name" value="${academyEsc(win.name || '')}" onchange="managerDeskSet('${oid}','${room.id}','${win.id}','name',this.value)" onkeydown="managerDeskKey(event,'${oid}','${room.id}','${win.id}','name')"></td>
      <td><input data-mmd-win="${academyEsc(win.id)}" data-mmd-field="width" inputmode="decimal" value="${academyEsc(managerDeskShowSize(win, 'width'))}" onchange="managerDeskCommitSize('${oid}','${room.id}','${win.id}','width',this.value) && managerDeskRefresh('${oid}')" onkeydown="managerDeskKey(event,'${oid}','${room.id}','${win.id}','width')"></td>
      <td><input data-mmd-win="${academyEsc(win.id)}" data-mmd-field="height" inputmode="decimal" value="${academyEsc(managerDeskShowSize(win, 'height'))}" onchange="managerDeskCommitSize('${oid}','${room.id}','${win.id}','height',this.value) && managerDeskRefresh('${oid}')" onkeydown="managerDeskKey(event,'${oid}','${room.id}','${win.id}','height')"></td>
      <td><input data-mmd-win="${academyEsc(win.id)}" data-mmd-field="qty" inputmode="numeric" value="${academyEsc(String(win.qty || 1))}" onchange="managerDeskSet('${oid}','${room.id}','${win.id}','qty',this.value)" onkeydown="managerDeskKey(event,'${oid}','${room.id}','${win.id}','qty')"></td>
      ${managerDeskDirectionCells(oid, room, win, win.measureScope || scopeKey)}
      <td><input data-mmd-win="${academyEsc(win.id)}" data-mmd-field="notes" value="${academyEsc(win.internalNotes || '')}" onchange="managerDeskSet('${oid}','${room.id}','${win.id}','notes',this.value)" onkeydown="managerDeskKey(event,'${oid}','${room.id}','${win.id}','notes')"></td>
      <td><button type="button" class="mmd-del" aria-label="Удалить" onclick="managerDeskDelete('${oid}','${room.id}','${win.id}')">×</button></td>
    </tr>`;
  }).join('');
  return `<div class="modal-backdrop mmd-backdrop" onclick="if(event.target===this) closeModal()">
    <div class="modal-content mmd" role="dialog" aria-modal="true" aria-label="Размеры от клиента" data-manager-measure-desktop="${academyEsc(scopeKey)}">
      <style>${managerDeskCss()}</style>
      <header class="mmd-head">
        <div>
          <div class="mmd-kicker">Размеры от клиента</div>
          <h2>${academyEsc(order.number || '')}</h2>
          <p>${academyEsc(client?.name || 'Без клиента')} · ${academyEsc(scope.short || '')} · размеры в ${unit === 'дюйм' ? 'дюймах' : 'мм'}</p>
        </div>
        <div class="mmd-scopes">${scopes.map(key => `<button type="button" class="${key === scopeKey ? 'on' : ''}" onclick="managerSelectMeasureScope('${oid}','${key}')">${academyEsc(typeof measureScopeInfo === 'function' ? measureScopeInfo(key).short : key)}</button>`).join('')}</div>
        <div class="mmd-head-actions">
          <button type="button" onclick="managerDeskAddRoom('${oid}')">+ Комната</button>
          <button type="button" onclick="managerDeskAddRow('${oid}')">+ Окно</button>
          <button type="button" onclick="closeModal()">Закрыть</button>
        </div>
      </header>
      ${issue ? `<div class="mmd-issue">${academyEsc(issue)}</div>` : ''}
      <div class="mmd-scroll">
        <table class="mmd-table">
          <thead><tr><th>Комната</th><th>Окно</th><th>Ширина</th><th>Высота</th><th>Кол-во</th>${managerDeskDirectionHeads(scopeKey)}<th>Заметка</th><th></th></tr></thead>
          <tbody>${body || `<tr><td colspan="12">Окон пока нет. Нажмите «+ Окно» или Enter в последней строке.</td></tr>`}</tbody>
        </table>
      </div>
      <footer class="mmd-foot">
        <div class="mmd-totals"><span>Окон: <b>${totals.count}</b></span><span>Площадь: <b>${totals.sqft.toFixed(2)} sq ft</b></span><span>Рулоны: <b>${totals.rolls}</b></span><span>Плёнка: <b>${totals.film.toFixed(2)} sq ft</b></span></div>
        <button type="button" class="mmd-done" onclick="managerDeskFinish('${oid}')">Размеры от клиента внесены — рассчитать</button>
      </footer>
    </div>
  </div>`;
}

function managerDeskCss() {
  return `
    .mmd-backdrop{position:fixed;inset:0;padding:0;align-items:stretch;justify-items:stretch;background:rgba(0,46,50,.28)}
    .mmd{width:100vw;height:100vh;max-width:none;max-height:none;border-radius:0;display:flex;flex-direction:column;background:#f7f8f9 !important;color:#002e32 !important;overflow:hidden}
    .mmd-head{position:sticky;top:0;z-index:2;display:flex;gap:12px;align-items:center;justify-content:space-between;padding:10px 14px;background:#fff;border-bottom:1px solid #d2e3da}
    .mmd-kicker{font-size:12px;font-weight:800;color:#004d4f}
    .mmd h2{margin:0;font-size:20px;color:#002e32}
    .mmd p{margin:2px 0 0;color:#004d4f;font-size:13px}
    .mmd-scopes,.mmd-head-actions{display:flex;gap:6px;flex-wrap:wrap}
    .mmd button,.mmd-film{min-height:32px;border:1px solid #b7cfc4;border-radius:8px;background:#fff;color:#002e32;font-weight:700;padding:0 8px}
    .mmd-scopes button.on,.mmd-done{background:#004d4f;color:#fff;border-color:#004d4f}
    .mmd-issue{padding:6px 14px;background:#fde8e8;color:#7a1f1f;font-weight:800}
    .mmd-scroll{flex:1;min-height:0;overflow:auto}
    .mmd-table{width:100%;border-collapse:collapse;font-size:13px;table-layout:fixed}
    .mmd-table th:nth-child(1),.mmd-table td:nth-child(1){width:9.5rem}
    .mmd-table th:nth-child(2),.mmd-table td:nth-child(2){width:7.5rem}
    .mmd-table th:nth-child(3),.mmd-table td:nth-child(3),.mmd-table th:nth-child(4),.mmd-table td:nth-child(4),.mmd-table th:nth-child(5),.mmd-table td:nth-child(5){width:4.6rem}
    .mmd-table td:last-child,.mmd-table th:last-child{width:2.4rem}
    .mmd-table th{position:sticky;top:0;z-index:1;background:#eef5f2;color:#002e32;text-align:left;padding:6px;border-bottom:1px solid #d2e3da;white-space:nowrap}
    .mmd-table td{padding:3px 4px;border-bottom:1px solid #e4eee9;vertical-align:middle}
    .mmd-table input,.mmd-table select{width:100%;min-height:32px;border:1px solid #b7cfc4;border-radius:6px;background:#fff;color:#002e32;padding:0 6px}
    .mmd-table tr.is-bad td{background:#fde8e8}
    .mmd-del{color:#7a1f1f;min-width:32px;padding:0}
    .mmd-film{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px}
    .mmd-muted{color:#004d4f}
    .mmd-foot{position:sticky;bottom:0;display:flex;gap:12px;align-items:center;justify-content:space-between;padding:8px 14px;background:#fff;border-top:1px solid #d2e3da}
    .mmd-totals{display:flex;gap:16px;color:#002e32;font-weight:700}
    .mmd-done{min-height:40px;padding:0 14px}
    html[data-rp-crm-theme="emerald"] .mmd{background:#021816 !important;color:#eaf7f1 !important}
    html[data-rp-crm-theme="emerald"] .mmd-head,html[data-rp-crm-theme="emerald"] .mmd-foot{background:#06352f !important;border-color:#1a6b56}
    html[data-rp-crm-theme="emerald"] .mmd h2,html[data-rp-crm-theme="emerald"] .mmd-totals,html[data-rp-crm-theme="emerald"] .mmd-totals b{color:#eaf7f1 !important}
    html[data-rp-crm-theme="emerald"] .mmd p,html[data-rp-crm-theme="emerald"] .mmd-kicker,html[data-rp-crm-theme="emerald"] .mmd-muted{color:#8fd0b4 !important}
    html[data-rp-crm-theme="emerald"] .mmd-table th{background:#0b2a22;color:#eaf7f1;border-color:#1a6b56}
    html[data-rp-crm-theme="emerald"] .mmd-table td{border-color:#1a6b56}
    html[data-rp-crm-theme="emerald"] .mmd button,html[data-rp-crm-theme="emerald"] .mmd-film,html[data-rp-crm-theme="emerald"] .mmd-table input,html[data-rp-crm-theme="emerald"] .mmd-table select{background:#0b2a22;color:#eaf7f1;border-color:#1a6b56}
    html[data-rp-crm-theme="emerald"] .mmd-scopes button.on,html[data-rp-crm-theme="emerald"] .mmd-done{background:#087a58;color:#f7fffb}
  `;
}
