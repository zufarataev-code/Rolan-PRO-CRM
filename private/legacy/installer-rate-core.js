// Pure rate resolution, shared by the CRM browser, read-model engine and server stage payroll.
// No customer data, employee rates or stock consumption belong in the per-service rate.
function resolveDirectoryMeasuredInstallerRate(offerings, direction, catalogId, canonicalCategory) {
  const category = canonicalCategory(direction);
  if (!category || !Array.isArray(offerings)) return null;
  const candidates = offerings.filter(item => item && item.active !== false
    && canonicalCategory(item.direction) === category
    && (!item.unit || item.unit === 'sqft')
    && item.noFilm !== true
    // Old add-ons were sometimes configured as area services before noFilm existed.
    && !/^(?:silicon[e]?|силикон|removal|film removal|снятие|демонтаж|мойка)(?:\s|$)/i.test(String(item.name || '').trim())
    && !['Новая услуга', 'Новая опция'].includes(String(item.name || '').trim()));
  const linked = catalogId ? candidates.filter(item => item.defaultFilmId === catalogId || (Array.isArray(item.filmIds) && item.filmIds.includes(catalogId))) : [];
  const applicable = linked.length ? linked : candidates;
  if (!applicable.length) return null;
  const rates = applicable.map(item => item.installerRatePerSqft == null || item.installerRatePerSqft === '' ? null : Number(item.installerRatePerSqft));
  if (rates.some(rate => rate == null || !Number.isFinite(rate) || rate < 0)) return null;
  // Never choose an arbitrary offering if materially different tariffs apply.
  return rates.every(rate => rate === rates[0]) ? rates[0] : null;
}

// Actual glass area, not roll usage. A zero actual count is a real zero;
// explicit actual pane measurements take precedence over planned geometry.
function actualGlassAreaSqft(win) {
  if (!win) return 0;
  const validCount = value => value != null && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0;
  const qty = Math.min(999, Math.floor(validCount(win.actualQty) ? Number(win.actualQty) : validCount(win.qty) ? Number(win.qty) : 1));
  if (!qty) return 0;
  const positive = (...values) => values.map(Number).find(value => Number.isFinite(value) && value > 0) || 0;
  const normalize = items => (Array.isArray(items) ? items : []).map(p => ({
    width: positive(p?.actualWidth, p?.width, p?.w), height: positive(p?.actualHeight, p?.height, p?.h),
  })).filter(p => p.width > 0 && p.height > 0);
  const actual = normalize(win.actualPanels);
  const panels = actual.length ? actual : normalize(win.panels);
  let areaMm2;
  if (panels.length) {
    areaMm2 = panels.reduce((sum, p) => sum + p.width * p.height, 0);
    // Only automatically generated planned panes may follow explicit corrected outer dimensions.
    // Actual or manually measured panes retain their exact geometry.
    if (!actual.length && win.panelsAuto === true) {
      if (positive(win.actualWidth) && positive(win.width)) areaMm2 *= Number(win.actualWidth) / Number(win.width);
      if (positive(win.actualHeight) && positive(win.height)) areaMm2 *= Number(win.actualHeight) / Number(win.height);
    }
  } else {
    areaMm2 = positive(win.actualWidth, win.width) * positive(win.actualHeight, win.height);
  }
  return areaMm2 * qty * 10.7639104 / 1000000;
}

// Allocate the rounded whole-crew amount once; deterministic cent remainder.
function splitInstallerCrewCents(totalCents, installerIds, userId) {
  const ids = [...new Set(installerIds || [])].filter(Boolean).sort();
  const index = ids.indexOf(userId);
  const cents = Math.max(0, Math.round(Number(totalCents) || 0));
  if (!ids.length || index < 0) return 0;
  return Math.floor(cents / ids.length) + (index < cents % ids.length ? 1 : 0);
}

// Business complexity flag: use the configured piece-rate policy, otherwise
// use the owner's complexity directory, never a fixed 1.2 for every hard job.
function measuredInstallerPayFactor(settings, order, win) {
  if (settings?.automations?.payrollPieceRate === true) {
    const type = String(win?.winType || win?.type || '');
    return ['french_window', 'french_door_single', 'french_door_double', 'french_door'].includes(type) ? 1.2 : 1;
  }
  const k = Number(settings?.complexityCoefs?.[order?.complexity || 'standard']);
  return Number.isFinite(k) && k > 0 ? k : 1;
}

if (typeof module !== 'undefined') module.exports = { resolveDirectoryMeasuredInstallerRate, actualGlassAreaSqft, splitInstallerCrewCents, measuredInstallerPayFactor };
