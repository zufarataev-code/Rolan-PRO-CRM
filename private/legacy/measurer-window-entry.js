// Phone measurement entry for the measurer. Composed into the legacy page.
// Managers and the owner keep «Размеры от клиента». Installer screens are not here.

function measurerEntryUsesPhone() {
  const user = typeof currentUser === 'function' ? currentUser() : null;
  if (!user || user.role !== 'measurer') return false;
  if (typeof measureClientSizesForm === 'function' && measureClientSizesForm()) return false;
  return true;
}

function measurerEntryParseSize(text) {
  const raw = String(text || '').trim().toLowerCase().replace(',', '.').replace('½', ' 1/2').replace('¼', ' 1/4').replace('¾', ' 3/4');
  if (!raw) return 0;
  const mixed = raw.match(/^(\d+(?:\.\d+)?)\s+(\d+)\s*\/\s*(\d+)$/) || raw.match(/^(\d+(?:\.\d+)?)-(\d+)\s*\/\s*(\d+)$/);
  if (mixed) {
    const whole = Number(mixed[1]);
    const num = Number(mixed[2]);
    const den = Number(mixed[3]);
    if (!den) return 0;
    return whole + num / den;
  }
  const frac = raw.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (frac) {
    const den = Number(frac[2]);
    return den ? Number(frac[1]) / den : 0;
  }
  const n = Number(raw);
  return Number.isFinite(n) ? n : 0;
}

function measurerEntrySizeIssue(widthMm, heightMm) {
  const w = Number(widthMm) || 0;
  const h = Number(heightMm) || 0;
  if (!(w > 0) || !(h > 0)) return 'Введите ширину и высоту';
  if (w < 50 || h < 50) return 'Размер меньше 2 дюймов — проверьте рулетку';
  if (w > 7620 || h > 7620) return 'Размер больше 300 дюймов — проверьте рулетку';
  const ratio = w > h ? w / h : h / w;
  if (ratio > 12) return 'Стороны отличаются больше чем в 12 раз — проверьте ширину и высоту';
  return '';
}

function measurerEntryPaneIssue(win) {
  const panels = Array.isArray(win?.panels) ? win.panels : [];
  if (panels.length < 2) return '';
  const width = Number(win.width) || 0;
  const height = Number(win.height) || 0;
  for (const panel of panels) {
    const pw = Number(panel.width) || 0;
    const ph = Number(panel.height) || 0;
    if (!(pw > 0) || !(ph > 0)) return 'У каждой створки должны быть ширина и высота';
    if (width > 0 && pw - width > 2) return 'Створка шире всего окна';
    if (height > 0 && ph - height > 2) return 'Створка выше всего окна';
  }
  return '';
}

function measurerEntrySqft(widthMm, heightMm, qty) {
  const w = Number(widthMm) || 0;
  const h = Number(heightMm) || 0;
  const q = Math.max(1, Number(qty) || 1);
  if (!(w > 0) || !(h > 0)) return 0;
  return (w / 25.4) * (h / 25.4) / 144 * q;
}

function measurerEntryCopyWindow(win) {
  const copy = JSON.parse(JSON.stringify(win || {}));
  copy.id = typeof uid === 'function' ? uid() : String(Date.now());
  copy.name = `${win?.name || 'Окно'} копия`;
  delete copy.photoDataUrl;
  delete copy.photoName;
  delete copy.measurementVerifiedAt;
  delete copy.measurementVerifiedBy;
  if (typeof markWindowMeasurementUnverified === 'function') markWindowMeasurementUnverified(copy);
  else {
    copy.measurementSource = 'CUSTOMER';
    copy.measurement_source = 'CUSTOMER';
    copy.verificationStatus = 'UNVERIFIED';
  }
  return copy;
}

function measurerEntryAutomotive(order) {
  const offerings = [order?.offeringId, ...(order?.offeringIds || [])].filter(Boolean).map(id => typeof serviceOffering === 'function' ? serviceOffering(id) : null).filter(Boolean);
  const films = (order?.measurements?.rooms || []).flatMap(room => room.windows || []).map(win => typeof windowCatalog === 'function' ? windowCatalog(win) : null).filter(Boolean);
  const text = [
    order?.serviceType, order?.measureScope, order?.title, order?.notes, order?.measurerNotes,
    ...(order?.tags || []),
    ...offerings.map(item => `${item.name || ''} ${item.direction || ''}`),
    ...films.map(film => `${film.category || ''} ${film.brand || ''} ${film.model || ''} ${film.productName || ''}`),
  ].join(' ');
  return /automotive|\bppf\b|автомоб|автопл[её]н|car film|vehicle film/i.test(text);
}

function measurerEntryDraftKey(oid) {
  return `rolanpro.measure.draft.${oid}`;
}

function measurerEntryReadDraft(oid) {
  try { return JSON.parse(localStorage.getItem(measurerEntryDraftKey(oid)) || 'null'); } catch (error) { return null; }
}

function measurerEntryWriteDraft(oid, draft) {
  try { localStorage.setItem(measurerEntryDraftKey(oid), JSON.stringify({ ...draft, at: Date.now() })); } catch (error) { /* private mode */ }
}

function measurerEntryState(oid) {
  state.measurerEntry = state.measurerEntry || {};
  if (state.measurerEntry.orderId !== oid) {
    const draft = measurerEntryReadDraft(oid) || {};
    state.measurerEntry = { orderId: oid, roomId: draft.roomId || '', windowId: draft.windowId || '', field: draft.field || 'width', buffer: draft.buffer || '' };
  }
  return state.measurerEntry;
}

function measurerEntryOrder(oid) {
  return typeof getOrder === 'function' ? getOrder(oid) : null;
}

function measurerEntryRoom(order, roomId) {
  const rooms = order?.measurements?.rooms || [];
  return rooms.find(room => room.id === roomId) || rooms[0] || null;
}

function measurerEntryWindow(room, windowId) {
  const windows = room?.windows || [];
  return windows.find(win => win.id === windowId) || windows[0] || null;
}

function measurerEntryUnit() {
  return db?.settings?.inputUnits === 'inches' ? 'in' : 'мм';
}

function measurerEntryShowSize(win, field) {
  if (!win || (win.sizePlaceholder && win.sizePlaceholder[field])) return '';
  const mm = Number(win[field]) || 0;
  if (!(mm > 0)) return '';
  return String(typeof measureMmToInput === 'function' ? measureMmToInput(mm) : mm);
}

function measurerEntryRefresh(oid) {
  const order = measurerEntryOrder(oid);
  if (!order) return;
  state.modal = measurerWindowEntryHtml(oid);
  if (typeof render === 'function') render();
}

function measurerEntryOpen(oid) {
  const order = measurerEntryOrder(oid);
  if (!order) return;
  order.measurements = order.measurements || { rooms: [] };
  measurerEntryState(oid);
  measurerEntryRefresh(oid);
}

function measurerEntrySelectRoom(oid, roomId) {
  const entry = measurerEntryState(oid);
  entry.roomId = roomId;
  entry.windowId = '';
  entry.buffer = '';
  measurerEntryWriteDraft(oid, entry);
  measurerEntryRefresh(oid);
}

function measurerEntrySelectWindow(oid, windowId) {
  const order = measurerEntryOrder(oid);
  const entry = measurerEntryState(oid);
  const room = measurerEntryRoom(order, entry.roomId);
  const win = (room?.windows || []).find(item => item.id === windowId);
  entry.windowId = windowId;
  if (win?.measureScope) entry.scopeKey = win.measureScope;
  entry.field = 'width';
  entry.buffer = '';
  measurerEntryWriteDraft(oid, entry);
  measurerEntryRefresh(oid);
}

function measurerEntryAddRoom(oid, name) {
  const order = measurerEntryOrder(oid);
  if (!order) return;
  order.measurements = order.measurements || { rooms: [] };
  const room = { id: uid(), name: name || 'Living room', windows: [] };
  order.measurements.rooms.push(room);
  save();
  measurerEntrySelectRoom(oid, room.id);
}

function measurerEntryAddWindow(oid) {
  const order = measurerEntryOrder(oid);
  const entry = measurerEntryState(oid);
  const room = measurerEntryRoom(order, entry.roomId);
  if (!order || !room) { measurerEntryAddRoom(oid, 'Living room'); return; }
  const scopeKey = entry.scopeKey || (typeof managerActiveMeasureScope === 'function' ? managerActiveMeasureScope(order) : (typeof orderMeasureScope === 'function' ? orderMeasureScope(order) : 'solar_film'));
  const win = typeof managerWindowDefaults === 'function'
    ? managerWindowDefaults(order, room, { scopeKey })
    : { id: uid(), name: 'Окно', width: 0, height: 0, qty: 1, measureScope: scopeKey, sizePlaceholder: { width: true, height: true } };
  room.windows = room.windows || [];
  room.windows.push(win);
  save();
  measurerEntrySelectWindow(oid, win.id);
}

function measurerEntryDuplicate(oid) {
  const order = measurerEntryOrder(oid);
  const entry = measurerEntryState(oid);
  const room = measurerEntryRoom(order, entry.roomId);
  const win = measurerEntryWindow(room, entry.windowId);
  if (!room || !win) return;
  const copy = measurerEntryCopyWindow(win);
  room.windows.push(copy);
  save();
  measurerEntrySelectWindow(oid, copy.id);
}

function measurerEntryFocus(oid, field) {
  const entry = measurerEntryState(oid);
  entry.field = field === 'height' ? 'height' : 'width';
  entry.buffer = '';
  measurerEntryWriteDraft(oid, entry);
  measurerEntryRefresh(oid);
}

function measurerEntryKey(oid, key) {
  const order = measurerEntryOrder(oid);
  const entry = measurerEntryState(oid);
  const room = measurerEntryRoom(order, entry.roomId);
  const win = measurerEntryWindow(room, entry.windowId);
  if (!win) return;
  if (key === 'back') entry.buffer = String(entry.buffer || '').slice(0, -1);
  else if (key === 'same') {
    const prev = (room.windows || []).filter(item => item.id !== win.id).slice(-1)[0];
    if (prev) entry.buffer = measurerEntryShowSize(prev, entry.field);
  } else if (key === 'next') {
    if (measurerEntryCommitSize(oid) === false) {
      measurerEntryRefresh(oid);
      return;
    }
    entry.field = entry.field === 'width' ? 'height' : 'width';
    entry.buffer = '';
    measurerEntryWriteDraft(oid, entry);
    measurerEntryRefresh(oid);
    return;
  } else entry.buffer = `${entry.buffer || ''}${key}`;
  measurerEntryWriteDraft(oid, entry);
  measurerEntryRefresh(oid);
}

function measurerEntryCommitSize(oid) {
  const order = measurerEntryOrder(oid);
  const entry = measurerEntryState(oid);
  const room = measurerEntryRoom(order, entry.roomId);
  const win = measurerEntryWindow(room, entry.windowId);
  if (!win || !String(entry.buffer || '').trim()) return true;
  const typed = measurerEntryParseSize(entry.buffer);
  const mm = typeof measureInputToMm === 'function' ? measureInputToMm(typed) : typed;
  const nextWidth = entry.field === 'width' ? mm : (win.sizePlaceholder && win.sizePlaceholder.width ? 0 : Number(win.width) || 0);
  const nextHeight = entry.field === 'height' ? mm : (win.sizePlaceholder && win.sizePlaceholder.height ? 0 : Number(win.height) || 0);
  const sideIssue = mm < 50 ? 'Размер меньше 2 дюймов — проверьте рулетку' : mm > 7620 ? 'Размер больше 300 дюймов — проверьте рулетку' : '';
  const pairIssue = nextWidth > 0 && nextHeight > 0 ? measurerEntrySizeIssue(nextWidth, nextHeight) : '';
  if (sideIssue || pairIssue) {
    entry.issue = sideIssue || pairIssue;
    return false;
  }
  entry.issue = '';
  win[entry.field] = mm;
  if (win.sizePlaceholder) {
    delete win.sizePlaceholder[entry.field];
    if (!win.sizePlaceholder.width && !win.sizePlaceholder.height) delete win.sizePlaceholder;
  }
  const actual = entry.field === 'width' ? 'actualWidth' : 'actualHeight';
  win[actual] = mm;
  if (typeof syncWindowPanelsForType === 'function') syncWindowPanelsForType(win, win.measureScope);
  if (typeof markWindowMeasurementVerified === 'function' && Number(win.width) > 0 && Number(win.height) > 0 && !(win.sizePlaceholder)) markWindowMeasurementVerified(win);
  save();
  return true;
}

function measurerEntrySetScope(oid, scopeKey) {
  const order = measurerEntryOrder(oid);
  const entry = measurerEntryState(oid);
  if (!order || !scopeKey) return;
  entry.scopeKey = scopeKey;
  state._managerActiveScopeByOrder = state._managerActiveScopeByOrder || {};
  state._managerActiveScopeByOrder[oid] = scopeKey;
  const room = measurerEntryRoom(order, entry.roomId);
  const match = (room?.windows || []).find(win => (win.measureScope || scopeKey) === scopeKey);
  entry.windowId = match ? match.id : '';
  entry.buffer = '';
  measurerEntryWriteDraft(oid, entry);
  measurerEntryRefresh(oid);
}

function measurerEntryPreset(oid, widthIn, heightIn) {
  const order = measurerEntryOrder(oid);
  const entry = measurerEntryState(oid);
  const room = measurerEntryRoom(order, entry.roomId);
  const win = measurerEntryWindow(room, entry.windowId);
  if (!win) return;
  const inches = db?.settings?.inputUnits === 'inches';
  win.width = typeof measureInputToMm === 'function' ? measureInputToMm(inches ? widthIn : Math.round(widthIn * 25.4)) : widthIn;
  win.height = typeof measureInputToMm === 'function' ? measureInputToMm(inches ? heightIn : Math.round(heightIn * 25.4)) : heightIn;
  win.actualWidth = win.width;
  win.actualHeight = win.height;
  delete win.sizePlaceholder;
  if (typeof syncWindowPanelsForType === 'function') syncWindowPanelsForType(win, win.measureScope);
  if (typeof markWindowMeasurementVerified === 'function') markWindowMeasurementVerified(win);
  save();
  entry.buffer = '';
  measurerEntryRefresh(oid);
}

function measurerEntrySet(oid, field, value) {
  const order = measurerEntryOrder(oid);
  const entry = measurerEntryState(oid);
  const room = measurerEntryRoom(order, entry.roomId);
  const win = measurerEntryWindow(room, entry.windowId);
  if (!win) return;
  if (field === 'qty') win.qty = Math.max(1, Number(value) || 1);
  else if (field === 'glassThicknessMm') win.glassThicknessMm = Number(value) || '';
  else if (field === 'existingFilm') {
    win.existingFilm = Boolean(value);
    win.removalRequired = Boolean(value);
    win.removal_required = Boolean(value);
  } else if (field === 'attachment') {
    win.security = { ...(win.security || {}), attachment: value };
  } else if (field === 'solarGoal') {
    win.solar = { ...(win.solar || {}), goal: value };
  } else if (field === 'privacyWhen') {
    win.privacy = { ...(win.privacy || {}), when: value };
  } else if (field === 'decorGoal') {
    win.decor = { ...(win.decor || {}), goal: value };
  } else win[field] = value;
  save();
  measurerEntryRefresh(oid);
}

function measurerEntrySetGlass(oid, patch) {
  const order = measurerEntryOrder(oid);
  const entry = measurerEntryState(oid);
  const room = measurerEntryRoom(order, entry.roomId);
  const win = measurerEntryWindow(room, entry.windowId);
  if (!win) return;
  const profile = typeof managerGlassProfile === 'function' ? managerGlassProfile(win) : {};
  const next = {
    construction: patch.construction || profile.construction || 'unknown',
    treatment: patch.treatment || profile.treatment || 'unknown',
    lowE: patch.lowE == null ? Boolean(profile.lowE) : Boolean(patch.lowE),
    tinted: patch.tinted == null ? Boolean(profile.tinted) : Boolean(patch.tinted),
  };
  win.glassConstruction = next.construction;
  win.glassTreatment = next.treatment;
  win.glassLowE = next.lowE;
  win.glassTinted = next.tinted;
  win.glassType = typeof managerGlassProfileLabel === 'function' ? managerGlassProfileLabel(next) : (win.glassType || '');
  save();
  measurerEntryRefresh(oid);
}

function measurerEntrySetSmart(oid, field, value) {
  const order = measurerEntryOrder(oid);
  const entry = measurerEntryState(oid);
  const room = measurerEntryRoom(order, entry.roomId);
  const win = measurerEntryWindow(room, entry.windowId);
  if (!win) return;
  win.smart = { ...(win.smart || {}) };
  win.smart[field] = value;
  if (field === 'connectionPointSide') win.smart.busbarSide = value;
  if (typeof syncSmartWindowPlan === 'function') syncSmartWindowPlan(win, room?.name || '');
  if (typeof syncSmartRoomPlan === 'function') syncSmartRoomPlan(room);
  save();
  measurerEntryRefresh(oid);
}

function measurerEntrySetVehicle(oid, field, value) {
  const order = measurerEntryOrder(oid);
  if (!order) return;
  order.measurements = order.measurements || { rooms: [] };
  order.measurements.vehicle = { ...(order.measurements.vehicle || {}), [field]: value };
  save();
  measurerEntryRefresh(oid);
}

function measurerEntryTogglePanel(oid, panel) {
  const order = measurerEntryOrder(oid);
  if (!order) return;
  order.measurements = order.measurements || { rooms: [] };
  let room = order.measurements.rooms.find(item => item.name === 'Автомобиль') || order.measurements.rooms[0];
  if (!room) {
    room = { id: uid(), name: 'Автомобиль', windows: [] };
    order.measurements.rooms.push(room);
  }
  room.windows = room.windows || [];
  const existing = room.windows.find(win => win.name === panel);
  if (existing) room.windows = room.windows.filter(win => win.id !== existing.id);
  else {
    const scopeKey = typeof orderMeasureScope === 'function' ? orderMeasureScope(order) : 'solar_film';
    const win = typeof managerWindowDefaults === 'function' ? managerWindowDefaults(order, room, { scopeKey }) : { id: uid(), qty: 1, measureScope: scopeKey };
    win.name = panel;
    win.sizePlaceholder = { width: true, height: true };
    room.windows.push(win);
  }
  save();
  measurerEntryState(oid).roomId = room.id;
  measurerEntryRefresh(oid);
}

function measurerEntryPhoto(oid) {
  const order = measurerEntryOrder(oid);
  const entry = measurerEntryState(oid);
  const room = measurerEntryRoom(order, entry.roomId);
  const win = measurerEntryWindow(room, entry.windowId);
  if (!win || typeof addWindowMeasurementPhoto !== 'function') return;
  addWindowMeasurementPhoto(oid, room.id, win.id);
}

function measurerEntryApplyFilm(oid, catalogId) {
  const order = measurerEntryOrder(oid);
  const entry = measurerEntryState(oid);
  const room = measurerEntryRoom(order, entry.roomId);
  const win = measurerEntryWindow(room, entry.windowId);
  if (!win || typeof applySolarFilmRecommend !== 'function') return;
  applySolarFilmRecommend(oid, room.id, win.id, catalogId);
}

function measurerWindowEntryHtml(oid) {
  const order = measurerEntryOrder(oid);
  if (!order) return '';
  const entry = measurerEntryState(oid);
  const rooms = order.measurements?.rooms || [];
  const room = measurerEntryRoom(order, entry.roomId);
  if (room) entry.roomId = room.id;
  const win = measurerEntryWindow(room, entry.windowId);
  if (win) entry.windowId = win.id;
  const scopes = typeof orderMeasureScopes === 'function' ? orderMeasureScopes(order) : [];
  const scopeKey = entry.scopeKey || win?.measureScope || (typeof managerActiveMeasureScope === 'function' ? managerActiveMeasureScope(order) : (typeof orderMeasureScope === 'function' ? orderMeasureScope(order) : 'solar_film'));
  if (!entry.scopeKey) entry.scopeKey = scopeKey;
  const scope = typeof measureScopeInfo === 'function' ? measureScopeInfo(scopeKey) : { short: scopeKey };
  const unit = measurerEntryUnit();
  const widthText = entry.field === 'width' && entry.buffer ? entry.buffer : measurerEntryShowSize(win, 'width');
  const heightText = entry.field === 'height' && entry.buffer ? entry.buffer : measurerEntryShowSize(win, 'height');
  const widthMm = win && !(win.sizePlaceholder && win.sizePlaceholder.width) ? Number(win.width) || 0 : 0;
  const heightMm = win && !(win.sizePlaceholder && win.sizePlaceholder.height) ? Number(win.height) || 0 : 0;
  const issue = entry.issue || (win ? (measurerEntrySizeIssue(widthMm, heightMm) || measurerEntryPaneIssue(win)) : '');
  const sqft = measurerEntrySqft(widthMm, heightMm, win?.qty || 1);
  const plan = typeof calcFilmPlan === 'function' && widthMm && heightMm ? calcFilmPlan({ measurements: { rooms: [{ windows: [win] }] } }) : null;
  const filmUse = plan && plan.consumedSqft ? `${Number(plan.consumedSqft).toFixed(2)} sqft плёнки` : '';
  const automotive = measurerEntryAutomotive(order);
  const glass = typeof managerGlassProfile === 'function' && win ? managerGlassProfile(win) : {};
  const photos = (order.photos || []).filter(photo => photo.windowId && win && photo.windowId === win.id).length;
  const fractions = unit === 'in' ? ['1/8', '1/4', '3/8', '1/2', '5/8', '3/4', '7/8'] : [];
  const presets = [[24, 36], [36, 48], [36, 60], [48, 60], [60, 72], [72, 96]];
  const panels = ['Лобовое', 'Переднее левое', 'Переднее правое', 'Заднее левое', 'Заднее правое', 'Заднее стекло', 'Люк', 'Капот', 'Крылья'];
  const chip = (label, on, click) => `<button type="button" class="mwe-chip ${on ? 'on' : ''}" onclick="${click}">${academyEsc(label)}</button>`;
  const direction = !win ? '' : measurerEntryDirectionHtml(oid, order, room, win, scopeKey, glass);
  return `<div class="modal-backdrop mwe-backdrop" onclick="if(event.target===this) closeModal()">
    <div class="modal-content mwe" role="dialog" aria-modal="true" aria-label="Замер окон" data-measurer-window-entry="${academyEsc(scopeKey)}">
      <style>${measurerEntryCss()}</style>
      <header class="mwe-head">
        <div>
          <div class="mwe-kicker">Замер на объекте</div>
          <h3>${academyEsc(order.number || '')}</h3>
          <p>${academyEsc(scope.short || '')}${automotive ? ' · авто' : ''}</p>
        </div>
        <button type="button" class="mwe-close" onclick="closeModal()">Закрыть</button>
      </header>
      ${scopes.length > 1 ? `<div class="mwe-chips">${scopes.map(key => chip((typeof measureScopeInfo === 'function' ? measureScopeInfo(key).short : key), key === scopeKey, `measurerEntrySetScope('${oid}','${key}')`)).join('')}</div>` : ''}
      ${automotive ? measurerEntryVehicleHtml(oid, order, panels) : ''}
      <div class="mwe-rooms">${rooms.map(item => chip(item.name || 'Комната', room && item.id === room.id, `measurerEntrySelectRoom('${oid}','${item.id}')`)).join('')}<button type="button" class="mwe-chip" onclick="measurerEntryAddRoom('${oid}','Комната ${(rooms.length || 0) + 1}')">+ Комната</button></div>
      <div class="mwe-windows">${(room?.windows || []).map(item => chip(item.name || 'Окно', win && item.id === win.id, `measurerEntrySelectWindow('${oid}','${item.id}')`)).join('')}<button type="button" class="mwe-chip" onclick="measurerEntryAddWindow('${oid}')">+ Окно</button></div>
      ${win ? `<section class="mwe-card">
        <div class="mwe-sizes">
          <button type="button" class="mwe-size ${entry.field === 'width' ? 'on' : ''}" onclick="measurerEntryFocus('${oid}','width')"><span>Ширина, ${unit}</span><b>${academyEsc(widthText || '—')}</b></button>
          <button type="button" class="mwe-size ${entry.field === 'height' ? 'on' : ''}" onclick="measurerEntryFocus('${oid}','height')"><span>Высота, ${unit}</span><b>${academyEsc(heightText || '—')}</b></button>
        </div>
        <div class="mwe-meta"><span>${sqft ? sqft.toFixed(2) + ' sqft' : 'Площадь появится после размера'}</span><span>${academyEsc(filmUse)}</span></div>
        ${issue && (widthText || heightText) ? `<div class="mwe-issue">${academyEsc(issue)}</div>` : ''}
        <div class="mwe-presets">${presets.map(([w, h]) => `<button type="button" onclick="measurerEntryPreset('${oid}',${w},${h})">${w}×${h}</button>`).join('')}</div>
        <div class="mwe-pad">
          ${['1','2','3','4','5','6','7','8','9','.','0','back'].map(key => `<button type="button" onclick="measurerEntryKey('${oid}','${key}')">${key === 'back' ? '⌫' : key}</button>`).join('')}
          ${fractions.map(item => `<button type="button" onclick="measurerEntryKey('${oid}',' ${item}')">${item}</button>`).join('')}
          <button type="button" onclick="measurerEntryKey('${oid}','same')">Как прошлое</button>
          <button type="button" class="mwe-next" onclick="measurerEntryKey('${oid}','next')">${entry.field === 'width' ? 'Далее высота' : 'Записать'}</button>
        </div>
        <div class="mwe-actions">
          <button type="button" onclick="measurerEntryDuplicate('${oid}')">Копия окна</button>
          <button type="button" onclick="measurerEntryPhoto('${oid}')">Фото стекла${photos ? ` · ${photos}` : ''}</button>
        </div>
        <div data-measure-direction="${academyEsc(scopeKey)}">${direction}</div>
      </section>` : `<div class="mwe-empty">Добавьте комнату и окно, затем ширину и высоту.</div>`}
      <footer class="mwe-foot">
        <button type="button" class="mwe-done" onclick="closeModal(); openMeasurerGuidedVisit('${oid}')">Размеры сохранены — дальше</button>
      </footer>
    </div>
  </div>`;
}

function measurerEntryVehicleHtml(oid, order, panels) {
  const vehicle = order.measurements?.vehicle || order.vehicle || {};
  const names = new Set((order.measurements?.rooms || []).flatMap(room => room.windows || []).map(win => win.name));
  return `<section class="mwe-card" data-measure-auto>
    <label>Марка<input value="${academyEsc(vehicle.make || '')}" onchange="measurerEntrySetVehicle('${oid}','make',this.value)"></label>
    <label>Модель<input value="${academyEsc(vehicle.model || '')}" onchange="measurerEntrySetVehicle('${oid}','model',this.value)"></label>
    <label>Год<input inputmode="numeric" value="${academyEsc(vehicle.year || '')}" onchange="measurerEntrySetVehicle('${oid}','year',this.value)"></label>
    <div class="mwe-chips">${panels.map(panel => `<button type="button" class="mwe-chip ${names.has(panel) ? 'on' : ''}" onclick="measurerEntryTogglePanel('${oid}','${academyEsc(panel)}')">${academyEsc(panel)}</button>`).join('')}</div>
  </section>`;
}

function measurerEntryDirectionHtml(oid, order, room, win, scopeKey, glass) {
  const chip = (label, on, click) => `<button type="button" class="mwe-chip ${on ? 'on' : ''}" onclick="${click}">${academyEsc(label)}</button>`;
  const glassRow = `<div class="mwe-label">Стекло</div><div class="mwe-chips">
    ${chip('Одинарное', glass.construction === 'single_pane', `measurerEntrySetGlass('${oid}',{construction:'single_pane'})`)}
    ${chip('Пакет', glass.construction === 'double_pane_igu', `measurerEntrySetGlass('${oid}',{construction:'double_pane_igu'})`)}
    ${chip('Закалённое', glass.treatment === 'tempered', `measurerEntrySetGlass('${oid}',{treatment:'tempered'})`)}
    ${chip('Low-E', !!glass.lowE, `measurerEntrySetGlass('${oid}',{lowE:${glass.lowE ? 'false' : 'true'}})`)}
    ${chip('Тонировка', !!glass.tinted, `measurerEntrySetGlass('${oid}',{tinted:${glass.tinted ? 'false' : 'true'}})`)}
  </div>`;
  if (scopeKey === 'smart_film') {
    const smart = win.smart || {};
    const sides = typeof SMART_CONNECTION_POINTS !== 'undefined' ? SMART_CONNECTION_POINTS : [{ id: 'top', label: 'Сверху' }, { id: 'left', label: 'Слева' }];
    const controllers = typeof SMART_CONTROL_TYPES !== 'undefined' ? SMART_CONTROL_TYPES : ['Wall switch'];
    return `${glassRow}
      <div class="mwe-label">Сторона питания и шины</div>
      <div class="mwe-chips">${sides.map(side => chip(side.label, (smart.connectionPointSide || smart.busbarSide) === side.id, `measurerEntrySetSmart('${oid}','connectionPointSide','${side.id}')`)).join('')}</div>
      <label class="mwe-label">Где блок питания<input value="${academyEsc(smart.powerSupplyLocation || '')}" onchange="measurerEntrySetSmart('${oid}','powerSupplyLocation',this.value)"></label>
      <div class="mwe-label">Контроллер</div>
      <div class="mwe-chips">${controllers.map(item => chip(item, (smart.controllerType || '') === item, `measurerEntrySetSmart('${oid}','controllerType','${item.replace(/'/g, '')}')`)).join('')}</div>`;
  }
  if (scopeKey === 'solar_film') {
    const sides = typeof MEASURE_ORIENTATIONS !== 'undefined' ? MEASURE_ORIENTATIONS : [];
    const recommend = typeof solarFilmRecommendHtml === 'function' ? solarFilmRecommendHtml(order, room, win) : '';
    return `${glassRow}
      <div class="mwe-label">Сторона солнца</div>
      <div class="mwe-chips">${sides.map(side => chip(side.value, win.orientation === side.value, `measurerEntrySet('${oid}','orientation','${side.value}')`)).join('')}</div>
      <div class="mwe-chips">
        ${chip('Изнутри', win.side === 'in', `measurerEntrySet('${oid}','side','in')`)}
        ${chip('Снаружи', win.side === 'out', `measurerEntrySet('${oid}','side','out')`)}
        ${chip('Старая плёнка есть', !!win.removalRequired || !!win.existingFilm, `measurerEntrySet('${oid}','existingFilm',${win.removalRequired || win.existingFilm ? 'false' : 'true'})`)}
      </div>
      <div class="mwe-label">Доступ и высота</div>
      <div class="mwe-chips">${(typeof MANAGER_SOLAR_ACCESS_OPTIONS !== 'undefined' ? MANAGER_SOLAR_ACCESS_OPTIONS : []).map(item => chip(item.label, win.access === item.id, `measurerEntrySet('${oid}','access','${item.id}')`)).join('')}</div>
      ${recommend}`;
  }
  if (scopeKey === 'protective_film') {
    const attachment = win.security?.attachment || '';
    return `${glassRow}
      <div class="mwe-label">Толщина стекла, мм</div>
      <div class="mwe-chips">${[4, 5, 6, 8, 10, 12].map(mm => chip(String(mm), Number(win.glassThicknessMm) === mm, `measurerEntrySet('${oid}','glassThicknessMm',${mm})`)).join('')}</div>
      <div class="mwe-label">Крепление</div>
      <div class="mwe-chips">${['Edge seal', 'Wet glaze / DOWSIL 995', 'Mechanical / profile'].map(item => chip(item, attachment === item, `measurerEntrySet('${oid}','attachment','${item}')`)).join('')}</div>`;
  }
  if (scopeKey === 'privacy_film') {
    const when = typeof MEASURE_PRIVACY_WHEN !== 'undefined' ? MEASURE_PRIVACY_WHEN : [];
    return `${glassRow}<div class="mwe-label">Когда закрывать</div><div class="mwe-chips">${when.map(item => chip(item, win.privacy?.when === item, `measurerEntrySet('${oid}','privacyWhen','${item}')`)).join('')}</div>`;
  }
  if (scopeKey === 'decorative_film') {
    const goals = typeof MEASURE_DECOR_GOALS !== 'undefined' ? MEASURE_DECOR_GOALS : [];
    return `${glassRow}<div class="mwe-label">Задача</div><div class="mwe-chips">${goals.map(item => chip(item, win.decor?.goal === item, `measurerEntrySet('${oid}','decorGoal','${item.replace(/'/g, '')}')`)).join('')}</div>`;
  }
  return glassRow;
}

function measurerEntryCss() {
  return `
    .mwe-backdrop{align-items:stretch}
    .mwe{width:100%;max-width:430px;margin:0 auto;min-height:100%;background:#f7f8f9;color:#002e32;padding:12px 12px 88px;overflow:auto}
    .mwe-head{display:flex;justify-content:space-between;gap:8px;align-items:flex-start}
    .mwe-kicker{font-size:12px;font-weight:800;color:#004d4f}
    .mwe h3{margin:0;font-size:22px;color:#002e32}
    .mwe p,.mwe-meta,.mwe-label{color:#004d4f;font-size:13px}
    .mwe button{width:auto}
    .mwe-close,.mwe-chip,.mwe-presets button,.mwe-actions button,.mwe-pad button,.mwe-done,.mwe-size{min-height:44px;border:1px solid #d2e3da;border-radius:10px;background:#fff;color:#002e32;font-weight:700}
    .mwe-presets{display:grid;grid-template-columns:repeat(3,1fr)}
    .mwe-presets button,.mwe-pad button{width:100%}
    .mwe-rooms,.mwe-windows,.mwe-chips,.mwe-presets,.mwe-actions{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}
    .mwe-chip.on,.mwe-size.on{background:#004d4f;color:#fff;border-color:#004d4f}
    .mwe-card{background:#fff;border:1px solid #d2e3da;border-radius:12px;padding:10px;margin-top:8px}
    .mwe-sizes{display:grid;grid-template-columns:1fr 1fr;gap:8px}
    .mwe-size{display:flex;flex-direction:column;align-items:flex-start;padding:8px}
    .mwe-size b{font-size:28px;line-height:1.1}
    .mwe-meta{display:flex;justify-content:space-between;gap:8px;margin-top:6px}
    .mwe-issue{margin-top:6px;color:#7a1f1f;font-weight:800}
    .mwe-pad{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-top:8px}
    .mwe-pad button{font-size:18px}
    .mwe-next{grid-column:span 2;background:#004d4f;color:#fff}
    .mwe-card label,.mwe-label input{display:block;width:100%;margin-top:6px}
    .mwe-card input{min-height:44px;border:1px solid #d2e3da;border-radius:8px;padding:0 8px;color:#002e32;background:#fff}
    .mwe-foot{position:fixed;left:0;right:0;bottom:0;padding:10px 12px;background:#f7f8f9}
    .mwe .mwe-done{width:100%;background:#004d4f;color:#fff}
    .mwe-chip{min-width:44px}
    .mwe-empty{margin-top:16px;color:#004d4f}
    .solar-film-recommend{margin-top:8px;padding:8px;border-radius:8px;background:#f7f8f9;color:#002e32}
  `;
}
