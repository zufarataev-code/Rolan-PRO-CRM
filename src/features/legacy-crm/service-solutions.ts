import { redactHistoricalExternalDeposit } from "@/features/legacy-crm/historical-external-deposit";
import { hideOtherPeoplesPay, managerPaySettingsForViewer } from "./manager-pay-protection";
import { redactFilmOrigin } from "./film-origin";
import { isSmartFilmCategory, redactSmartFilmPurchase, smartFilmPurchaseFact } from "./smart-film-purchase";
type Row = Record<string, any>;
const object = (x: unknown): Row => x && typeof x === 'object' && !Array.isArray(x) ? x as Row : {};
/**
 * JSON with object keys in a fixed order. PostgreSQL stores the workspace as
 * jsonb, which reorders object keys, so the saved copy and a browser's copy of
 * the same plan differ as plain JSON text; comparing them this way does not.
 */
const stableJson = (value: unknown): string => JSON.stringify(value, (_key, item) =>
  item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(key => [key, (item as Row)[key]]))
    : item);
const rows = (x: unknown): Row[] => Array.isArray(x) ? x.map(object) : [];
const scope = (order: Row) => [...rows(order.extraServices), ...rows(object(order.measurements).rooms).flatMap(room => rows(room.windows))];
const HISTORICAL_INVENTORY_FIELDS = ['_inventoryDeducted', '_inventoryMaterialCost', '_inventoryLog', '_historicalMaterialCost', '_historicalSupplyCost', '_historicalSmartFilmExcluded'] as const;

/**
 * Historical projects do not consume today's stock, but their P&L still needs
 * the purchase cost known when the owner confirms the import. Calculate it on
 * the server so a browser cannot forge the snapshot, then keep it immutable.
 */
function historicalMaterialCostSnapshot(order: Row, payload: Row): number {
  const inventory = rows(payload.inventory);
  const catalog = rows(object(payload.settings).catalog);
  const mm2ToSqft = (value: number) => value / 92903.04;
  const rollWidthMm = (value: unknown) => {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return 0;
    if (n < 4) return Math.round(n * 1000);
    if (n >= 8 && n <= 120) return Math.round(n * 25.4);
    return Math.round(n);
  };
  const costPerSqft = (catalogId: string): number => {
    const rolls = inventory.filter(roll => roll.catalogId === catalogId);
    let remainingSqft = 0;
    let remainingValue = 0;
    for (const roll of rolls) {
      const originalM = Math.max(0, Number(roll.originalLengthM) || 0);
      const remainingM = Math.max(0, Number(roll.remainingLengthM) || 0);
      const widthMm = rollWidthMm(roll.widthMm);
      const lotCost = Math.max(0, Number(roll.costTotal) || 0);
      if (originalM > 0 && remainingM > 0 && widthMm > 0 && lotCost > 0) {
        remainingSqft += mm2ToSqft(widthMm * remainingM * 1000);
        remainingValue += lotCost * remainingM / originalM;
      }
    }
    if (remainingSqft > 0) return remainingValue / remainingSqft;
    let historicalSqft = 0;
    let historicalValue = 0;
    for (const roll of rolls) {
      const originalM = Math.max(0, Number(roll.originalLengthM) || 0);
      const widthMm = rollWidthMm(roll.widthMm);
      const lotCost = Math.max(0, Number(roll.costTotal) || 0);
      if (originalM > 0 && widthMm > 0 && lotCost > 0) {
        historicalSqft += mm2ToSqft(widthMm * originalM * 1000);
        historicalValue += lotCost;
      }
    }
    if (historicalSqft > 0) return historicalValue / historicalSqft;
    return Math.max(0, Number(catalog.find(item => item.id === catalogId)?.costPerSqft) || 0);
  };
  const total = rows(order.extraServices)
    .filter(line => line.quickProjectLine === true && line.unit === 'sqft' && typeof line.catalogId === 'string' && line.catalogId)
    .reduce((sum, line) => {
      const film = catalog.find(item => item.id === line.catalogId);
      // Owner, 2026-12-22: smart film is bought for the project (order.smartFilmPurchase), not stock.
      if (isSmartFilmCategory(film?.category)) return sum;
      const sqft = Math.max(0, Number(line.qty) || 0) * (1 + Math.max(0, Number(film?.wastePct) || 0) / 100);
      return sum + sqft * costPerSqft(line.catalogId);
    }, 0);
  return Number(total.toFixed(4));
}

/** Supply prices are mutable warehouse averages, so historical usage is frozen too. */
function historicalSupplyCostSnapshot(order: Row, payload: Row): number {
  const supplies = rows(payload.supplies);
  const total = rows(order.extraServices)
    .filter(line => !line.includedBy && (line.quickProjectLine === true || line.type === 'offering'))
    .reduce((lineTotal, line) => lineTotal + rows(line.supplyItems).reduce((itemTotal, item) => {
      const supply = supplies.find(candidate => candidate.id === item.supplyId);
      return itemTotal + Math.max(0, Number(item.qty) || 0) * Math.max(0, Number(supply?.costPerUnit) || 0);
    }, 0), 0);
  return Number(total.toFixed(4));
}

/** Only these service facts can change a frozen material or supply snapshot. */
function historicalCostFacts(order: Row): Row[] {
  return rows(order.extraServices).map(line => ({
    id: line.id,
    quickProjectLine: line.quickProjectLine === true,
    type: line.type,
    includedBy: line.includedBy,
    catalogId: line.catalogId,
    unit: line.unit,
    qty: line.qty,
    supplyItems: rows(line.supplyItems).map(item => ({ supplyId: item.supplyId, qty: item.qty })),
  }));
}

// Five customer-facing directions plus the internal bucket for object-wide work.
export const SERVICE_DIRECTIONS = ['solar', 'smart', 'protective', 'decorative', 'privacy', 'general'] as const;
export const SERVICE_UNITS = ['sqft', 'lft', 'piece', 'zone', 'fixed', 'custom'] as const;
// Project statuses for planning its services (Owner, 2026-10-09).
const SCHEDULED_PROJECT_STATUSES = ['installation_scheduled', 'installation_accepted', 'installation_en_route', 'installation_in_progress'];
const CLOSED_PROJECT_STATUSES = ['installation_done', 'act_signed', 'payment_received', 'completed', 'review_received'];
/**
 * The services of a project as the CRM plans them (projectServiceGroups): the
 * windows of one service together, every other row on its own, quick lines
 * only before measurement. Each needs its own plan to enter installation.
 */
export function includedServiceWindows(order: Row) {
  const deferred = new Set(Array.isArray(order.kpDeferredWindowIds) ? order.kpDeferredWindowIds : []);
  return rows(object(order.measurements).rooms).flatMap(room => rows(room.windows)
    .filter(win => !deferred.has(win.id)).map(win => ({ win, room })));
}
export function serviceGroupIds(order: Row): string[] {
  const windows = includedServiceWindows(order).map(({ win }) => win);
  const ids = windows.map(win => typeof win.offeringId === 'string' && win.offeringId ? `offering:${win.offeringId}` : `direction:${win.measureScope || order.serviceType || 'solar_film'}`);
  for (const line of rows(order.extraServices)) if (line.quickProjectLine !== true || !windows.length) ids.push(`line:${line.id}`);
  return [...new Set(ids)];
}
/**
 * P0 review #7 (2026-12-06): a quick line is a service of the project by the same rule as
 * the CRM card (projectQuickLineIsActive): in a mixed project a quick line of a direction
 * no window carries stays active.
 */
export function quickLineIsActive(order: Row, line: Row): boolean {
  if (line?.quickProjectLine !== true) return false;
  if (order.quickEntry || order.quickProjectImportedCompleted) return true;
  const key = line.offeringId || line.serviceType || '';
  const modes = order.offeringMeasurementModes && typeof order.offeringMeasurementModes === 'object' ? order.offeringMeasurementModes : {};
  const explicit = modes[key] || line.measurementMode || '';
  if (explicit === 'detailed') return false;
  const windows = rows(object(order.measurements).rooms).flatMap(room => rows(room.windows));
  const measuredSameService = windows.some(win => line.offeringId
    ? win.offeringId === line.offeringId
    : (win.measureScope || order.serviceType) === line.serviceType);
  if (measuredSameService) return false;
  if (explicit === 'quick') return true;
  return windows.length === 0;
}
/** The services the client approves (projectServiceGroups): window groups, other lines, active quick lines. */
export function scopeApprovalServiceIds(order: Row): string[] {
  const ids = serviceGroupIds(order).filter(id => {
    if (!id.startsWith('line:')) return true;
    const line = rows(order.extraServices).find(item => `line:${item.id}` === id);
    return !line || line.quickProjectLine !== true || quickLineIsActive(order, line);
  });
  for (const line of rows(order.extraServices)) if (quickLineIsActive(order, line)) ids.push(`line:${line.id}`);
  return [...new Set(ids)];
}
/**
 * The services whose progress a project keeps: the older rule (serviceGroupIds) plus the
 * card's active quick lines (round 4, #7), so an accepted quick-line stage keeps its progress.
 */
function progressServiceIds(order: Row): Set<string> {
  return new Set([...serviceGroupIds(order), ...scopeApprovalServiceIds(order)]);
}
/**
 * Per-sq-ft services the project chose that no window carries yet
 * (projectPendingSizedServices): they wait for the measurement. The unit is
 * the one saved when the project chose the service (older choices: sq ft); a
 * service priced as a quantity line in this project is not waiting.
 */
/** Why a live project may not leave «new». Null when sizes are present, or the project is a past job. */
function liveProjectDimensionGap(order: Row, offerings: Row[]): string | null {
  if (order.quickEntry === true || order.quickEntryDraft === true || order.quickProjectImportedCompleted === true || order.historyMode === true || order._imported === true) return null;
  const names: string[] = [];
  pendingSizedOfferings(order, offerings).forEach(id => {
    const offering = offerings.find(item => item.id === id);
    names.push(String(offering?.name || 'Услуга по площади'));
  });
  for (const line of rows(order.extraServices)) {
    const label = String(line.label || line.offeringName || 'Услуга');
    if (line.quickProjectLine === true && (line.unit === 'sqft' || line.unit == null)) {
      const dims = (Number(line.widthIn) || 0) > 0 && (Number(line.heightIn) || 0) > 0 && (Number(line.count) || 0) > 0;
      if (!dims && !((Number(line.qty) || 0) > 0)) names.push(label);
    } else if (line.quickProjectLine !== true && line.unit && line.unit !== 'sqft' && !((Number(line.qty) || 0) > 0)) names.push(label);
  }
  rows(object(order.measurements).rooms).flatMap(room => rows(room.windows)).forEach(win => {
    if (!((Number(win.width) || 0) > 0 && (Number(win.height) || 0) > 0)) names.push(String(win.name || 'Окно без размера'));
  });
  const hasWork = rows(order.extraServices).length > 0 || rows(object(order.measurements).rooms).some(room => rows(room.windows).length) || (Array.isArray(order.offeringIds) && order.offeringIds.length > 0);
  if (!hasWork) names.push('нет услуг');
  if (!names.length) return null;
  return `Нельзя запустить проект без размеров: ${[...new Set(names)].join(', ')}.`;
}
function pendingSizedOfferings(order: Row, offerings: Row[]): string[] {
  const windows = rows(object(order.measurements).rooms).flatMap(room => rows(room.windows));
  const onWindows = new Set(windows.map(win => win.offeringId).filter(Boolean));
  if (!windows.length) rows(order.extraServices).filter(line => line.quickProjectLine === true && line.offeringId).forEach(line => onWindows.add(line.offeringId));
  const quantityLines = new Set(rows(order.extraServices).filter(line => line.offeringId && line.quickProjectLine !== true && line.unit && line.unit !== 'sqft').map(line => line.offeringId));
  const units = object(order.offeringUnits);
  const ids = Array.isArray(order.offeringIds) ? order.offeringIds.filter((id: unknown): id is string => typeof id === 'string') : [];
  return [...new Set(ids)].filter(id => !onWindows.has(id) && !quantityLines.has(id)
    && (typeof units[id] === 'string' ? units[id] === 'sqft' : true)
    && offerings.some(offering => offering.id === id));
}
/**
 * The plan of every service (projectPlannedSchedules): the saved per-service
 * plans, or — for a project planned as a whole before them — the project crew
 * and date for every service, a quick line keeping its own crew and start day.
 */
function projectPlans(order: Row): Row[] {
  const saved = rows(order.serviceSchedules);
  if (saved.length) return saved;
  const quick = new Map(rows(order.extraServices).filter(line => line.quickProjectLine === true).map(line => [`line:${line.id}`, line]));
  const crew = Array.isArray(order.installerIds) ? order.installerIds : [];
  const at = typeof order.installationAt === 'string' ? order.installationAt : '';
  return serviceGroupIds(order).map(id => {
    const line = quick.get(id);
    return {
      id,
      installerIds: Array.isArray(line?.installerIds) && line.installerIds.length ? line.installerIds : crew,
      installationAt: typeof line?.startDate === 'string' && line.startDate ? `${line.startDate}T09:00:00` : at,
      endsAt: typeof line?.endDate === 'string' && line.endDate ? `${line.endDate}T17:00:00` : '',
    };
  });
}
/** A plan with its specialist and date. */
const completePlan = (plan: Row) => typeof plan.installationAt === 'string' && !Number.isNaN(Date.parse(plan.installationAt)) && Array.isArray(plan.installerIds)
  && (plan.installerIds.length > 0 || plan.externalExecutor === true) && plan.stagesComplete !== false;
/**
 * An installation under way whose every service is done and planned
 * (projectCloseFinishedProjects): it closes as «Монтаж выполнен».
 */
export function projectServicesFinished(order: Row, payload: Row): boolean {
  if (rows(order.productionStages).some(stage => stage.status !== 'done')) return false;
  if (!SCHEDULED_PROJECT_STATUSES.includes(String(order.status))) return false;
  const ids = serviceGroupIds(order);
  if (Array.isArray(order.serviceScopeApprovals) && ids.some(id => !order.serviceScopeApprovals.some((entry:Row) => entry.serviceId === id && entry.scope === serviceGroupScope(order,id)))) return false;
  const progress = object(order.serviceProgress);
  if (!ids.length || ids.some(id => object(progress[id]).status !== 'done')) return false;
  const plans = projectPlans(order);
  if (plans.some(plan => !completePlan(plan)) || ids.some(id => !plans.some(plan => plan.id === id))) return false;
  return !pendingSizedOfferings(order, rows(object(payload.settings).serviceOfferings)).length;
}
/** A planned installation with a service begun or done: it is under way. */
export function projectServicesStarted(order: Row): boolean {
  if (!SCHEDULED_PROJECT_STATUSES.includes(String(order.status)) || order.status === 'installation_in_progress') return false;
  const progress = object(order.serviceProgress);
  return serviceGroupIds(order).some(id => ['in_progress', 'done'].includes(object(progress[id]).status));
}
// The work of a service (projectServiceScope): its windows' sizes, its
// line's quantity…; prices are not part of it.
const windowDirectionKey = (order: Row, win: Row): string => typeof win.offeringId === 'string' && win.offeringId ? '' : String(win.measureScope || order.serviceType || 'solar_film');
/** The project as it was, with only its directions renamed (#592). */
export function renameProjectDirections(before: Row, moves: Map<string, string>, serviceType: unknown): Row {
  const renamed = structuredClone(before);
  for (const room of rows(object(renamed.measurements).rooms)) for (const win of rows(room.windows)) {
    const from = windowDirectionKey(before, win);
    if (from && moves.has(from)) win.measureScope = moves.get(from);
  }
  for (const line of rows(renamed.extraServices)) {
    const from = String(line.serviceType || before.serviceType || 'solar_film');
    if (moves.has(from)) line.serviceType = moves.get(from);
  }
  renamed.serviceType = serviceType;
  return renamed;
}
// The owner's lock (project-cabinet.js, PROJECT_EDIT_LOCKED_STATUSES): once the act is
// signed a manager changes the project only with the owner's active 24-hour grant.
const PROJECT_EDIT_LOCKED_STATUSES = ['act_signed', 'payment_received', 'completed', 'review_received'];
/**
 * #592: whether this save may move the project's work to another direction with its
 * crew, dates, progress and approvals. Only a closed project or a TintWiz import moves
 * that way, only for the owner or the project's own manager, and a locked project
 * only for the owner or that manager with the owner's grant.
 * The grant is read from the saved project, never from the incoming one.
 */
export function directionMoveAllowed(before: Row, owner: boolean, managerIds: readonly string[], now = Date.now()): boolean {
  const status = String(before.status);
  if (!CLOSED_PROJECT_STATUSES.includes(status) && before._importSource !== 'wiz') return false;
  if (owner) return true;
  // A manager moves only his own project (orderUserOwns on the card).
  if (!managerIds.includes(String(before.managerId))) return false;
  if (!PROJECT_EDIT_LOCKED_STATUSES.includes(status)) return true;
  const grant = before.editAccess;
  return !!grant && managerIds.includes(String(grant.userId)) && new Date(String(grant.until)).getTime() > now;
}
/**
 * #592: the directions the owner moved on this project (solar → privacy after
 * the TintWiz import). A move counts only when it is a pure rename: the same
 * windows with the same sizes, into a direction the project did not have, and
 * no other direction moved into it in the same save.
 */
export function projectDirectionMoves(before: Row, order: Row): Map<string, string> {
  const moves = new Map<string, string>();
  const windowsOf = (item: Row) => rows(object(item.measurements).rooms).flatMap(room => rows(room.windows));
  const windowsBefore = new Map(windowsOf(before).map(win => [String(win.id), win]));
  for (const win of windowsOf(order)) {
    const old = windowsBefore.get(String(win.id));
    if (!old) continue;
    const from = windowDirectionKey(before, old), to = windowDirectionKey(order, win);
    if (from && to && from !== to) moves.set(from, to);
  }
  // A secondary direction may be only rows (a custom or quick line) without windows.
  const linesBefore = new Map(rows(before.extraServices).map(line => [String(line.id), line]));
  for (const line of rows(order.extraServices)) {
    const old = linesBefore.get(String(line.id));
    if (!old) continue;
    const from = String(old.serviceType || before.serviceType || 'solar_film'), to = String(line.serviceType || order.serviceType || 'solar_film');
    if (from !== to && !moves.has(from)) moves.set(from, to);
  }
  const fromType = String(before.serviceType || 'solar_film'), toType = String(order.serviceType || 'solar_film');
  if (fromType !== toType && !moves.has(fromType)) moves.set(fromType, toType);
  // Two directions merged into one are not a rename: their crews and progress
  // would collide under one id.
  const targets = [...moves.values()];
  for (const [from, to] of [...moves]) if (targets.filter(key => key === to).length > 1) moves.delete(from);
  if (!moves.size) return moves;
  const renamed = renameProjectDirections(before, moves, order.serviceType);
  const groupsBefore = new Set(serviceGroupIds(before)), groupsNow = new Set(serviceGroupIds(order));
  for (const [from, to] of [...moves]) {
    const target = `direction:${to}`;
    if (groupsBefore.has(target) || groupsNow.has(`direction:${from}`) || serviceGroupScope(order, target) !== serviceGroupScope(renamed, target)) moves.delete(from);
  }
  return moves;
}
/** Crew, dates and progress of a project with its moved directions under their new ids. */
export function rekeyDirectionRecords(order: Row, moves: Map<string, string>): Row {
  if (!moves.size) return order;
  const rekey = (key: string) => key.startsWith('direction:') && moves.has(key.slice(10)) ? `direction:${moves.get(key.slice(10))}` : (moves.get(key) ?? key);
  const copy: Row = { ...order };
  if (Array.isArray(order.serviceSchedules)) copy.serviceSchedules = order.serviceSchedules.map((plan: Row) => plan && typeof plan === 'object' ? { ...plan, id: rekey(String(plan.id)) } : plan);
  if (order.serviceProgress && typeof order.serviceProgress === 'object' && !Array.isArray(order.serviceProgress)) {
    copy.serviceProgress = Object.fromEntries(Object.entries(order.serviceProgress).map(([key, value]) => [rekey(key), value]));
  }
  return copy;
}
const SCOPE_WINDOW_FIELDS = ['id', 'width', 'height', 'qty', 'sqft', 'actualWidth', 'actualHeight', 'actualQty', 'panels', 'actualPanels', 'winType', 'catalogId', 'offeringId', 'measureScope', 'removalRequired', 'complexity'];
const SCOPE_LINE_FIELDS = ['id', 'qty', 'unit', 'type', 'offeringId', 'catalogId', 'serviceType', 'measureScope', 'complexity'];
export function serviceGroupScope(order: Row, id: string): string {
  const bases: Row = { actualWidth: 'width', actualHeight: 'height', actualQty: 'qty' };
  const pick = (item: Row, fields: string[]) => Object.fromEntries(fields.filter(field => item[field] !== undefined && !(bases[field] && (Number(item[field]) <= 0 || Number(item[field]) === Number(item[bases[field]])))).map(field => [field, item[field]]));
  // Each window with its room (where the work is); their order is not part of it.
  const windows = includedServiceWindows(order)
    .filter(({ win }) => (typeof win.offeringId === 'string' && win.offeringId ? `offering:${win.offeringId}` : `direction:${win.measureScope || order.serviceType || 'solar_film'}`) === id)
    .map(({ room, win }) => ({ ...pick(win, SCOPE_WINDOW_FIELDS), roomId: room.id ?? null }));
  const lines = rows(order.extraServices).filter(line => `line:${line.id}` === id);
  const byId = (a: Row, b: Row) => String(a.id ?? '').localeCompare(String(b.id ?? ''));
  return stableJson([...windows.sort(byId), ...lines.map(line => pick(line, SCOPE_LINE_FIELDS))]);
}
const DIRECTION_TITLES: Record<string, string> = {
  smart_film: 'Смарт плёнка', solar_film: 'Солнцезащитная плёнка', protective_film: 'Защитная плёнка',
  decorative_film: 'Декоративная плёнка', privacy_film: 'Приватная плёнка',
};
/** The name of a service of a project, as its row shows it (projectServiceGroups). */
export function serviceGroupName(order: Row, id: string, payload: Row): string {
  const [kind, key] = [id.slice(0, id.indexOf(':')), id.slice(id.indexOf(':') + 1)];
  if (kind === 'line') {
    const line = rows(order.extraServices).find(item => String(item.id) === key);
    return String(line?.offeringName || line?.label || 'Услуга');
  }
  if (kind === 'offering') {
    const win = scope(order).find(item => item.offeringId === key && item.offeringName);
    const offering = rows(object(payload.settings).serviceOfferings).find(item => item.id === key);
    return String(win?.offeringName || offering?.name || 'Услуга');
  }
  return DIRECTION_TITLES[key] || DIRECTION_TITLES.solar_film;
}
/** Owner-only economics of a service: the installer rate and the material cost per unit. */
const OWNER_OFFERING_FIELDS = ['installerRatePerSqft', 'installerDayMinimum', 'materialCostPerUnit'] as const;

/**
 * Owner, 2026-12-21: a slide window or door is priced by its number of panels (offering.panelTiers,
 * edited in «Услуги и цены»). Mirrors smartSlideTier in the legacy page: an empty cell takes the
 * service's own price and pay; the material has no fallback.
 */
export function slidePanelTier(offering: Row | undefined, panels: unknown): { price: number; pay: number; material: number | null } | null {
  const count = Math.round(Number(panels) || 0);
  if (!offering || count < 2 || count > 6) return null;
  const row = object(object(offering.panelTiers)[String(count)]);
  const num = (value: unknown) => (value === '' || value === null || value === undefined || !Number.isFinite(Number(value)) ? null : Math.max(0, Number(value)));
  return {
    price: num(row.price) ?? Math.max(0, Number(offering.pricePerSqft) || 0),
    pay: num(row.pay) ?? Math.max(0, Number(offering.installerRatePerSqft) || 0),
    material: num(row.material),
  };
}

/** The CRM's film category for a catalog value (mirrors canonicalCatalogCategory in the legacy page). */
export function canonicalFilmCategory(value: unknown): string {
  const normalized = String(value ?? '').trim().toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const aliases: Record<string, string> = {
    solar_film: 'solar', sun: 'solar', sun_control: 'solar', window_film: 'solar', солнцезащитная: 'solar', солнцезащитная_пленка: 'solar',
    smart_film: 'smart', pdlc: 'smart', switchable: 'smart', switchable_film: 'smart', смарт: 'smart', смарт_пленка: 'smart',
    protective_film: 'protective', safety: 'protective', safety_film: 'protective', security: 'protective', security_film: 'protective',
    anti_graffiti: 'protective', antigraffiti: 'protective', защитная: 'protective', защитная_пленка: 'protective',
    decorative_film: 'decorative', frost: 'decorative', frosted: 'decorative', frosted_film: 'decorative', декоративная: 'decorative', декоративная_пленка: 'decorative',
    privacy_film: 'privacy', приватная: 'privacy', приватная_пленка: 'privacy',
  };
  return aliases[normalized] || normalized;
}

/** Business direction uses the same canonical key as its film category. */
export function canonicalServiceDirection(value: unknown): string {
  return canonicalFilmCategory(value);
}

/** A film of the service's own direction (the default pool of a service without explicit links). */
function filmBelongsToServiceDirection(film: Row, direction: unknown): boolean {
  return canonicalServiceDirection(film.category) === canonicalServiceDirection(direction);
}

const DIRECTION_BY_SERVICE_TYPE: Row = { solar_film: 'solar', smart_film: 'smart', protective_film: 'protective', decorative_film: 'decorative', privacy_film: 'privacy', general_works: 'general' };

/** Managers receive customer prices; the owner alone maintains solution definitions. */
/** The owner's typed crew pay per service measured by windows: { serviceId: dollars ≥ 0 }, anything else dropped. */
export function cleanWindowsInstallerPay(value: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, amount] of Object.entries(object(value))) {
    if (!/^(offering|direction):/.test(id)) continue;
    const n = typeof amount === 'number' ? amount : Number.NaN;
    if (Number.isFinite(n) && n >= 0 && n <= 1_000_000) out[id] = Math.round(n * 100) / 100;
  }
  return out;
}

/** The owner's road compensation per installer: whole cents from 0 to 100 000, nothing else. */
export function cleanTravelCompensation(value: unknown): Record<string, number> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const out: Record<string, number> = {};
  for (const [id, raw] of Object.entries(value as Record<string, unknown>)) {
    const amount = Number(raw);
    if (!id || id.length > 120 || !Number.isFinite(amount) || amount <= 0 || amount > 100000) continue;
    out[id] = Math.round(amount * 100) / 100;
  }
  return Object.keys(out).length ? out : null;
}

export function serviceSolutionsForViewer(payload: Row, owner: boolean, ownInstallerIds: readonly string[] = [], ownIds: readonly string[] = ownInstallerIds): Row {
  if (owner) return payload;
  const copy = structuredClone(payload);
  hideOtherPeoplesPay(copy, ownIds);
  for (const offering of rows(object(copy.settings).serviceOfferings)) {
    for (const field of OWNER_OFFERING_FIELDS) delete offering[field];
    // The slide table's installer pay and material are the owner's economics too; the client price stays.
    const tiers = object(offering.panelTiers);
    for (const key of Object.keys(tiers)) {
      const tier = object(tiers[key]);
      delete tier.pay;
      delete tier.material;
    }
  }
  // Owner, 2026-12-22: his thresholds for discounts and margin are not shown to managers.
  managerPaySettingsForViewer(object(copy.settings));
  // Owner, 2026-12-22: the smart film purchase sum is the owner's (smart-film-purchase.ts).
  redactSmartFilmPurchase(copy, false);
  // Owner, 2026-12-28: where the film comes from is the owner's alone (film-origin.ts).
  redactFilmOrigin(copy, false);
  redactHistoricalExternalDeposit(copy);
  for (const order of rows(copy.orders)) {
    for (const stage of rows(order.productionStages)) delete stage.payroll;
    // The road compensation: an installer sees only their own sum.
    const road = object(order.travelCompensation);
    if (Object.keys(road).length) {
      const own = Object.fromEntries(Object.entries(road).filter(([id]) => ownInstallerIds.includes(id)));
      if (Object.keys(own).length) order.travelCompensation = own; else delete order.travelCompensation;
    }
    const windows = rows(object(order.measurements).rooms).flatMap(room => rows(room.windows));
    // A typed crew pay for a service measured by windows: an installer sees it for his own services only.
    if (order.windowsInstallerPayManual !== undefined) {
      const schedules = rows(order.serviceSchedules);
      const visible = Object.fromEntries(Object.entries(cleanWindowsInstallerPay(order.windowsInstallerPayManual)).filter(([id]) => {
        const crew = schedules.length ? schedules.find(plan => plan.id === id)?.installerIds : order.installerIds;
        return Array.isArray(crew) && crew.some(person => ownInstallerIds.includes(person));
      }));
      if (Object.keys(visible).length) order.windowsInstallerPayManual = visible; else delete order.windowsInstallerPayManual;
    }
    for (const item of scope(order)) {
      const id = windows.includes(item)
        ? item.offeringId ? `offering:${item.offeringId}` : `direction:${item.measureScope || order.serviceType || 'solar_film'}`
        : `line:${item.id}`;
      const schedules = rows(order.serviceSchedules);
      const crew = schedules.length ? rows(order.serviceSchedules).find(plan => plan.id === id)?.installerIds
        : item.installerIds?.length ? item.installerIds : order.installerIds;
      // An installer needs the saved rate for their own service earnings only.
      if (!Array.isArray(crew) || !crew.some(id => ownInstallerIds.includes(id))) { delete item.offeringInstallerRate; delete item.installerPayManual; }
      // Material cost is the owner's economics.
      delete item.offeringMaterialCost;
    }
  }
  return copy;
}

export function prepareServiceSolutions(current: Row, next: Row, owner: boolean, managerIds: readonly string[] = [], _fieldSave = false): string | null {
  const currentOfferings = rows(object(current.settings).serviceOfferings);
  const settings = object(next.settings);
  // Owner, 2026-10-27: «режим внедрения» — old projects are entered backdated,
  // so the stage checks below are skipped while it is on. Only the owner turns
  // it on; a manager benefits only once it is already saved on.
  const importing = object(object(current.settings).importMode).on === true || (owner && object(settings.importMode).on === true);
  if (!owner && stableJson(object(current.settings).importMode) !== stableJson(settings.importMode)) settings.importMode = object(current.settings).importMode;
  if (!owner) {
    // P0, 2026-12-06 (test run, item A): a manager's browser sends the directory as its own
    // migrateSchema() normalised it (defaults added, fields reordered), so it rarely matches the
    // stored copy byte for byte. Refusing the whole save for that lost the manager's new project
    // until the owner had opened the CRM once. The directory is the owner's: whatever a manager
    // sends is ignored and the stored directory is kept (nothing is seeded when none is stored),
    // and the save of the projects goes on — validated below against the stored directory.
    const storedSettings = object(current.settings);
    if ('serviceOfferings' in storedSettings) settings.serviceOfferings = structuredClone(currentOfferings);
    else delete settings.serviceOfferings;
    // The removal price per sq ft is part of the directory (Owner, 2026-10-08).
    if ('removalPricePerSqft' in storedSettings) settings.removalPricePerSqft = storedSettings.removalPricePerSqft;
    else delete settings.removalPricePerSqft;
    // Round 10 (Codex review 9, blocker 6): the installers' rates are the owner's payroll settings —
    // a non-owner's save keeps the stored copy (nothing is seeded when none is stored).
    if ('installerRates' in storedSettings) settings.installerRates = structuredClone(storedSettings.installerRates);
    else delete settings.installerRates;
  }
  if (settings.removalPricePerSqft !== undefined && (typeof settings.removalPricePerSqft !== 'number' || !Number.isFinite(settings.removalPricePerSqft) || settings.removalPricePerSqft <= 0 || settings.removalPricePerSqft > 1000)) return 'Цена снятия плёнки должна быть положительным числом.';
  const offerings = rows(settings.serviceOfferings);
  const ids = new Set<string>();
  // P0 round 8 (blocker 5): a non-owner's project lines are checked against the stored film
  // records (a film's category or presence cannot be edited in the same save to pass the check);
  // a film the browser adds in this save is known by its submitted record. Only for validation:
  // the submitted catalog is saved as before.
  // Round 9 (Codex review 8, blocker 6): a non-owner's save no longer replaces the stored film
  // records — a film missing from the manager's catalog stays (its links are not cleared on the
  // owner's next save), and an edited film record keeps its stored value. A film the browser adds
  // in this save (a manager's film receipt from a measurement, a new film from a project line) is
  // appended. The saved catalog and the row validation use the same list.
  // Round 10 (Codex review 9, blocker 6): the owner alone adds films to the catalog. A non-owner's
  // save keeps the stored catalog exactly (a film the manager's browser added is not stored), and
  // the project rows are validated against it — a row with a film the server does not know is
  // refused like any unknown film. Nothing is seeded when no catalog is stored.
  if (!owner) {
    if (Array.isArray(object(current.settings).catalog)) settings.catalog = structuredClone(rows(object(current.settings).catalog));
    else delete settings.catalog;
  }
  const films = rows(settings.catalog);
  // Owner, 2026-11-05: a service may link a film from ANY catalog category
  // (frost lives in Decorative and is sold in Privacy too). The direction only
  // defines the default pool of a service that has no explicit links.
  const filmMatchesDirection = (offering: Row, film: Row) => {
    const linked = Array.isArray(offering.filmIds) ? offering.filmIds : [];
    return linked.includes(film.id) || filmBelongsToServiceDirection(film, offering.direction);
  };
  // A service with linked films allows only those; a service without links
  // allows every film of its direction — the manager picks direction →
  // category → film (Owner, 2026-10-24: KP was impossible because services
  // had no linked films and saves were refused).
  const filmAllowed = (offering: Row, filmId: unknown) => {
    const film = films.find(value => value.id === filmId);
    if (!film || !filmMatchesDirection(offering, film)) return false;
    const linked = Array.isArray(offering.filmIds) ? offering.filmIds : [];
    return linked.length ? linked.includes(filmId) : true;
  };
  // In a project the manager may put any film of the service direction on a
  // line, even when the owner linked only some films to the service. A linked
  // film of another category stays allowed. Linking itself stays the owner's.
  // Owner, 2026-12-30: the manager could not quote black and white smart film
  // because a linked list refused every other film of the same direction.
  const filmAllowedForProject = (offering: Row, filmId: unknown) => {
    const film = films.find(value => value.id === filmId);
    if (!film) return false;
    const linked = Array.isArray(offering.filmIds) ? offering.filmIds : [];
    return linked.includes(filmId) || filmBelongsToServiceDirection(film, offering.direction);
  };
  for (const offering of offerings) {
    if (typeof offering.id !== 'string' || !/^[\w-]{1,120}$/.test(offering.id) || ids.has(offering.id)) return 'Некорректный или повторный ID услуги.';
    ids.add(offering.id);
    if (!SERVICE_DIRECTIONS.includes(offering.direction) || typeof offering.name !== 'string' || !offering.name.trim() || offering.name.length > 120) return 'Укажите направление и название услуги.';
    for (const field of ['pricePerSqft','installerRatePerSqft','installerDayMinimum','minPricePerUnit','maxPricePerUnit']) {
      if (offering[field] !== undefined && (typeof offering[field] !== 'number' || !Number.isFinite(offering[field]) || offering[field] < 0)) return 'Цена, диапазон и ставка услуги должны быть неотрицательными числами.';
    }
    const minPrice = Number(offering.minPricePerUnit) || 0;
    const maxPrice = Number(offering.maxPricePerUnit) || 0;
    if (minPrice > 0 && maxPrice > 0 && minPrice > maxPrice) return 'Минимальная цена услуги не может быть выше максимальной.';
    const currentOffering = currentOfferings.find(item => item.id === offering.id);
    const pricingFields = ['pricePerSqft', 'minPricePerUnit', 'maxPricePerUnit', 'installerRatePerSqft', 'materialCostPerUnit', 'unit'];
    const pricingChanged = !currentOffering || pricingFields.some(field => (currentOffering[field] ?? 0) !== (offering[field] ?? 0));
    if (pricingChanged) {
      const listPrice = Number(offering.pricePerSqft) || 0;
      if (listPrice > 0 && minPrice > 0 && listPrice < minPrice) return 'Цена по прайсу не может быть ниже минимальной цены менеджера.';
      if (listPrice > 0 && maxPrice > 0 && listPrice > maxPrice) return 'Цена по прайсу не может быть выше максимальной цены менеджера.';
      // A measured film receives its actual material cost from the warehouse
      // inside the project. For a size-free service both direct unit costs are
      // known here, so the owner-defined floor must not create a guaranteed loss.
      if (typeof offering.unit === 'string' && offering.unit !== 'sqft' && minPrice > 0) {
        const directCost = (Number(offering.installerRatePerSqft) || 0) + (Number(offering.materialCostPerUnit) || 0);
        if (minPrice < directCost) return 'Минимальная цена услуги не может быть ниже прямых затрат на материал и монтаж.';
      }
    }
    if (offering.panelTiers !== undefined) {
      const tiers = offering.panelTiers;
      if (!tiers || typeof tiers !== 'object' || Array.isArray(tiers)) return 'Некорректная таблица цен по полотнам.';
      for (const [key, tier] of Object.entries(tiers as Row)) {
        if (!/^[2-6]$/.test(key) || !tier || typeof tier !== 'object' || Array.isArray(tier)) return 'Некорректная таблица цен по полотнам.';
        for (const [field, value] of Object.entries(tier as Row)) {
          if (!['price', 'pay', 'material'].includes(field) || typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 'Цены по полотнам должны быть неотрицательными числами.';
        }
      }
    }
    if (offering.unit !== undefined && !(SERVICE_UNITS as readonly string[]).includes(offering.unit)) return 'Неизвестная единица услуги.';
    if (offering.direction === 'general' && (offering.unit === undefined || offering.unit === 'sqft' || offering.unit === 'lft')) return 'Услуга «Общее по объекту» не считается по размерам окон.';
    if (offering.unitLabel !== undefined && (typeof offering.unitLabel !== 'string' || offering.unitLabel.length > 30)) return 'Название единицы — до 30 символов.';
    if (offering.materialCostPerUnit !== undefined && (typeof offering.materialCostPerUnit !== 'number' || !Number.isFinite(offering.materialCostPerUnit) || offering.materialCostPerUnit < 0)) return 'Стоимость материала услуги должна быть неотрицательным числом.';
    if (offering.includes !== undefined && (!Array.isArray(offering.includes) || offering.includes.length > 20 || offering.includes.some((id: unknown) => typeof id !== 'string'))) return 'Некорректный состав услуги.';
    // Owner, 2026-10-22: a size-free service may also be offered in other directions.
    if (offering.directions !== undefined) {
      if (!Array.isArray(offering.directions) || offering.directions.some((key: unknown) => !SERVICE_DIRECTIONS.includes(key as never))) return 'Некорректный список направлений услуги.';
      if (offering.directions.length && (offering.unit === undefined || offering.unit === 'sqft') && offering.noFilm !== true) return 'Услуга по замеру предлагается только в своём направлении.';
    }
    // Owner, 2026-11-06: силикон, мойка, удаление — работа по площади без плёнки.
    if (offering.noFilm !== undefined) {
      if (typeof offering.noFilm !== 'boolean') return 'Признак «без плёнки» должен быть да/нет.';
      if (offering.noFilm && offering.unit !== undefined && offering.unit !== 'sqft' && offering.unit !== 'lft') return 'Признак «без плёнки» только для услуги за кв. фут или погонный фут.';
      if (offering.noFilm && Array.isArray(offering.filmIds) && offering.filmIds.length) return 'У услуги без плёнки не может быть привязанных плёнок.';
    }
    // Owner, 2026-11-05: a linked material may come from any catalog category; it only has to exist.
    // Owner, 2026-11-28: a roll receipt was refused — «Основной материал должен быть закреплён
    // за услугой» — because of an old service record. The service's film list is put right here
    // (a film no longer in the catalog drops out, the main film joins its list) instead of
    // refusing every save of the CRM.
    // P0 round 8 (Codex review 7, blocker 5): a non-owner's save carries the stored directory
    // (above), and its film links are not recomputed from the catalog the browser sent — a
    // manager's catalog without a linked film must not clear the service's filmIds or
    // defaultFilmId. Only the owner's save puts the links right against the catalog.
    if (!owner) continue;
    if (offering.filmIds !== undefined) {
      if (!Array.isArray(offering.filmIds)) return 'Материалы услуги должны быть из каталога плёнок.';
      offering.filmIds = offering.filmIds.filter((id: unknown) => typeof id === 'string' && films.some(film => film.id === id));
    }
    if (offering.defaultFilmId !== undefined && offering.defaultFilmId !== '') {
      if (typeof offering.defaultFilmId !== 'string' || !films.some(film => film.id === offering.defaultFilmId)) offering.defaultFilmId = '';
      else if (!Array.isArray(offering.filmIds) || !offering.filmIds.includes(offering.defaultFilmId)) offering.filmIds = [...(Array.isArray(offering.filmIds) ? offering.filmIds : []), offering.defaultFilmId];
      if (offering.noFilm === true && offering.defaultFilmId) offering.defaultFilmId = '';
    }
  }
  for (const offering of offerings) {
    for (const id of Array.isArray(offering.includes) ? offering.includes : []) {
      const child = offerings.find(item => item.id === id);
      if (!child || child.id === offering.id) return 'В состав услуги входят только другие услуги из справочника.';
      if (!child.unit || child.unit === 'sqft') return 'В состав услуги входят только услуги без размеров.';
      if (Array.isArray(child.includes) && child.includes.length) return 'Пакет внутри пакета не поддерживается.';
    }
  }
  for (const order of rows(next.orders)) {
    const savedOrder = rows(current.orders).find(item=>item.id===order.id) || {};
    // #592: a closed project or a TintWiz import moved to another direction keeps
    // its windows, crew, dates and progress under the new direction; compared with
    // the saved project renamed the same way, a pure move is no change at all.
    // Only the owner opens a locked project to a manager (projectEditDecide); a
    // manager's save cannot write that grant itself.
    if (!owner) {
      if (savedOrder.editAccess === undefined) delete order.editAccess; else order.editAccess = savedOrder.editAccess;
      // Owner, 2026-12-22: «Монтажникам за услугу» on a service measured by windows — only the owner sets it.
      if (savedOrder.windowsInstallerPayManual === undefined) delete order.windowsInstallerPayManual;
      else order.windowsInstallerPayManual = structuredClone(savedOrder.windowsInstallerPayManual);
      // Only the owner sets the road compensation; others saved a filtered copy of it.
      if (savedOrder.travelCompensation === undefined) delete order.travelCompensation; else order.travelCompensation = structuredClone(savedOrder.travelCompensation);
    } else {
      if (order.windowsInstallerPayManual !== undefined) {
        const typed = cleanWindowsInstallerPay(order.windowsInstallerPayManual);
        if (Object.keys(typed).length) order.windowsInstallerPayManual = typed; else delete order.windowsInstallerPayManual;
      }
      if (order.travelCompensation !== undefined) {
        const road = cleanTravelCompensation(order.travelCompensation);
        if (road) order.travelCompensation = road; else delete order.travelCompensation;
      }
    }
    const moves = directionMoveAllowed(savedOrder, owner, managerIds)
      ? projectDirectionMoves(savedOrder, order) : new Map<string, string>();
    const oldOrder = moves.size
      ? rekeyDirectionRecords(renameProjectDirections(savedOrder, moves, order.serviceType), moves) : savedOrder;
    const wasNew = oldOrder.id !== undefined && String(oldOrder.status || 'new') === 'new';
    if (!importing && wasNew && String(order.status || 'new') !== 'new') {
      const gap = liveProjectDimensionGap(order, offerings);
      if (gap) return gap;
    }
    const manualTotalChanged = ['manualProjectTotal', 'manualProjectTotalBase'].some(field =>
      stableJson(order[field] ?? null) !== stableJson(oldOrder[field] ?? null));
    const pricingModeChanged = order.quickEntryPricingMode !== oldOrder.quickEntryPricingMode;
    const manualModeChanged = pricingModeChanged
      && (order.quickEntryPricingMode === 'manual' || oldOrder.quickEntryPricingMode === 'manual');
    // Managers may create their normal historical draft with the explicit
    // default `auto` mode. Only entering/leaving manual-total mode or changing
    // its saved total/base is reserved for the Owner.
    if (!owner && (manualTotalChanged || manualModeChanged)) {
      return 'Итог проекта вручную может менять только владелец.';
    }
    const liveFunnelFields = [
      'status', 'consultationAt', 'measurementAt', 'measurementAcceptedAt', 'measurementDoneAt',
      'projectEstimateApprovedAt', 'proposalSentAt', 'proposalAcceptedAt', 'productionReadyAt',
      'installationAt', 'installationDoneAt', 'actSignedAt', 'depositReceivedAt', 'paidAt',
    ];
    const newHistoricalImport = oldOrder.id === undefined
      && (order.quickEntry === true || order.quickEntryDraft === true || order.quickProjectImportedCompleted === true);
    if (newHistoricalImport) {
      if (!owner && !managerIds.includes(String(order.managerId))) {
        return 'Менеджер создаёт исторический проект только на себя.';
      }
      if (order.quickEntry !== true || order.quickEntryDraft !== true
        || order.quickProjectImportedCompleted === true || order.status !== 'new') {
        return 'Новый исторический проект сначала создаётся черновиком; завершить перенос может только владелец.';
      }
      if (liveFunnelFields.slice(1).some(field => order[field] !== undefined && order[field] !== null && order[field] !== false && order[field] !== '')) {
        return 'Новый исторический черновик не может содержать этапы рабочей воронки.';
      }
      if (HISTORICAL_INVENTORY_FIELDS.some(field => Object.prototype.hasOwnProperty.call(order, field))) {
        return 'Складскую себестоимость исторического проекта рассчитывает только система.';
      }
      order.paid = 0;
      order.payments = [];
      order.depositReceived = false;
      order.payouts = [];
    }
    // The dedicated historical-entry screen is an explicit owner-authorized
    // transition. It may close only a persisted historical draft; it does not
    // turn on the broad global import mode or weaken ordinary project stages.
    const historicalImportClosing = owner
      && oldOrder.quickEntry === true && oldOrder.quickEntryDraft === true && oldOrder.quickProjectImportedCompleted !== true
      && order.quickEntry === true && order.quickEntryDraft === false && order.quickProjectImportedCompleted === true
      && CLOSED_PROJECT_STATUSES.includes(String(order.status));
    const historicalImportDraft = oldOrder.id !== undefined
      && oldOrder.quickEntry === true && oldOrder.quickEntryDraft === true && oldOrder.quickProjectImportedCompleted !== true;
    const historicalImportExisting = oldOrder.id !== undefined
      && (oldOrder.quickEntry === true || oldOrder.quickEntryDraft === true || oldOrder.quickProjectImportedCompleted === true);
    if (historicalImportExisting && HISTORICAL_INVENTORY_FIELDS.some(field =>
      !(historicalImportClosing && ['_historicalMaterialCost', '_historicalSupplyCost', '_historicalSmartFilmExcluded'].includes(field))
      && stableJson(order[field] ?? null) !== stableJson(oldOrder[field] ?? null))) {
      return 'Складскую себестоимость исторического проекта рассчитывает только система.';
    }
    const historicalCostCorrection = owner
      && oldOrder.quickProjectImportedCompleted === true && order.quickProjectImportedCompleted === true
      && (stableJson(historicalCostFacts(order)) !== stableJson(historicalCostFacts(oldOrder))
        || smartFilmPurchaseFact(order) !== smartFilmPurchaseFact(oldOrder));
    const historicalMarkersChanged = oldOrder.id !== undefined && (
      order.quickEntry !== oldOrder.quickEntry
      || order.quickEntryDraft !== oldOrder.quickEntryDraft
      || order.quickProjectImportedCompleted !== oldOrder.quickProjectImportedCompleted
    );
    // Once an order exists, only the dedicated owner close transition may
    // change its historical-import markers. Otherwise a crafted workspace
    // save could turn a closed import back into an unfinished draft (or turn
    // an ordinary project into an import) and hide it from operational views.
    if (historicalMarkersChanged && !historicalImportClosing) {
      return 'Исторические признаки проекта нельзя изменять вне завершения переноса владельцем.';
    }
    if (historicalImportDraft && !historicalImportClosing) {
      if (liveFunnelFields.some(field => stableJson(order[field] ?? null) !== stableJson(oldOrder[field] ?? null))) {
        return 'Сначала завершите перенос исторического проекта. Черновик не участвует в рабочей воронке.';
      }
      // The owner confirms the real payment only in the dedicated close action.
      // Managers may fill services and production facts, but a crafted
      // workspace save must never preload money into the unfinished import.
      for (const field of ['paid', 'payments', 'depositReceived', 'payouts']) {
        if (Object.prototype.hasOwnProperty.call(oldOrder, field)) order[field] = oldOrder[field];
        else delete order[field];
      }
    }
    const historicalServiceRows = rows(order.extraServices).filter(line => !line.includedBy && (line.quickProjectLine === true || line.type === 'offering'));
    if (historicalImportClosing && historicalServiceRows.some(line => !line.offeringId)) {
      return 'Выберите конкретную услугу для каждой позиции исторического проекта.';
    }
    if (historicalImportClosing) {
      const extras = rows(order.extraServices);
      for (const parent of historicalServiceRows.filter(line => typeof line.offeringId === 'string')) {
        const offering = offerings.find(item => item.id === parent.offeringId);
        for (const childId of Array.isArray(offering?.includes) ? offering.includes : []) {
          const component = extras.find(line => line.offeringId === childId && line.includedBy === parent.offeringId && line.quickIncludedByLineId === parent.id);
          if (!component) {
            return 'Пакетная услуга исторического проекта должна содержать все включённые работы.';
          }
          if (!(Number(component.qty) > 0)) return 'Укажите фактическое количество каждой включённой работы исторического проекта.';
        }
      }
      for (const plan of rows(order.serviceSchedules)) {
        const lineId = typeof plan.id === 'string' && plan.id.startsWith('line:') ? plan.id.slice(5) : '';
        const line = rows(order.extraServices).find(item => item.id === lineId);
        if (line && typeof line.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(line.endDate)) {
          plan.endsAt = `${line.endDate}T17:00:00`;
        }
      }
      order._historicalMaterialCost = historicalMaterialCostSnapshot(order, next);
      order._historicalSupplyCost = historicalSupplyCostSnapshot(order, next);
      order._historicalSmartFilmExcluded = true;
    }
    if (historicalCostCorrection) {
      // The browser may only submit the previous snapshots. The server replaces
      // them after an owner changes a cost-bearing fact on a completed import.
      order._historicalMaterialCost = historicalMaterialCostSnapshot(order, next);
      order._historicalSupplyCost = historicalSupplyCostSnapshot(order, next);
      order._historicalSmartFilmExcluded = true;
    }
    const selectedMaterials = object(order.offeringCatalogIds);
    const selectedOfferingIds = new Set([order.offeringId, ...(Array.isArray(order.offeringIds) ? order.offeringIds : [])].filter((id): id is string => typeof id === 'string' && !!id));
    for (const [offeringId, filmId] of Object.entries(selectedMaterials)) {
      const offering = offerings.find(value => value.id === offeringId);
      const film = films.find(value => value.id === filmId);
      // Some projects were saved while Privacy films temporarily lived under
      // Decorative and a service without filmIds accepted every film in that
      // combined direction. Keep that exact saved project choice writable,
      // but do not allow replacing it with another cross-direction material.
      const unchangedLegacySelection = object(oldOrder.offeringCatalogIds)[offeringId] === filmId;
      if (!selectedOfferingIds.has(offeringId) || !offering || !film || (!filmAllowedForProject(offering, filmId) && !unchangedLegacySelection)) {
        return 'Материал проекта должен быть привязан к выбранной услуге.';
      }
    }
    const oldItems = scope(oldOrder);
    const extraValues = Array.isArray(order.extraServices) ? order.extraServices : [];
    const extras = rows(extraValues);
    const parentIds = new Set([
      ...rows(object(order.measurements).rooms).flatMap(room => rows(room.windows)).map(win => win.offeringId),
      ...extras.filter(line => line.offeringId && !line.includedBy).map(line => line.offeringId),
    ].filter((id): id is string => typeof id === 'string' && !!id));
    const parentLinesById = new Map(extras.filter(line => line.offeringId && !line.includedBy && typeof line.id === 'string').map(line => [line.id, line]));
    // An included component cannot be removed or repointed independently while
    // its parent service remains in the project. Restore it from the saved
    // record; removing the parent still removes the component normally.
    for (const oldLine of rows(oldOrder.extraServices).filter(line => {
      if (typeof line.includedBy !== 'string') return false;
      if (typeof line.quickIncludedByLineId !== 'string') return parentIds.has(line.includedBy);
      return parentLinesById.get(line.quickIncludedByLineId)?.offeringId === line.includedBy;
    })) {
      let submitted = extras.find(line => line.id === oldLine.id);
      if (!submitted) {
        submitted = structuredClone(oldLine);
        extraValues.push(submitted);
        extras.push(submitted);
      }
      submitted.includedBy = oldLine.includedBy;
      submitted.offeringId = oldLine.offeringId;
      submitted.type = oldLine.type;
      submitted.unit = oldLine.unit;
      submitted.unitLabel = oldLine.unitLabel;
      if (typeof oldLine.quickIncludedByLineId === 'string') submitted.quickIncludedByLineId = oldLine.quickIncludedByLineId;
      submitted.unitPrice = 0;
      submitted.price = 0;
    }
    if (!Array.isArray(order.extraServices) && extras.length) order.extraServices = extraValues;
    for (const item of scope(order)) {
      const old = oldItems.find(value=>value.id===item.id);
      const offering = offerings.find(value=>value.id===item.offeringId);
      let included = false;
      let smartSilicone = false;
      if (extras.includes(item) && item.includedBy !== undefined) {
        const parent = offerings.find(value => value.id === item.includedBy);
        const wasIncluded = !!old && old.includedBy === item.includedBy && old.offeringId === item.offeringId;
        const includedParentExists = typeof item.quickIncludedByLineId === 'string'
          ? parentLinesById.get(item.quickIncludedByLineId)?.offeringId === item.includedBy
          : parentIds.has(item.includedBy);
        // Owner, 2026-12-20: «смарт-плёнка состоит: подключение зоны, электромонтаж, монтаж плёнки, силикон»;
        // silicone is part of the Smart package even when the directory lists no «входит в услугу» for it.
        smartSilicone = item.smartAuto === true && item.smartRole === 'silicone'
          && /силикон|silicone/i.test(String(offering?.name || ''))
          && canonicalServiceDirection(parent?.direction) === 'smart';
        included = typeof item.includedBy === 'string' && includedParentExists && !!item.offeringId
          && (wasIncluded || smartSilicone || (Array.isArray(parent?.includes) && parent.includes.includes(item.offeringId)));
        if (!included) delete item.includedBy;
        smartSilicone = smartSilicone && included;
      }
      // Owner, 2026-12-21: «Монтажникам за услугу» — the crew's pay the owner typed for one service; only the owner sets it.
      if (!owner) {
        if (old && 'installerPayManual' in old) item.installerPayManual = old.installerPayManual;
        else delete item.installerPayManual;
      }
      // A slide line takes its pay and material from the directory's row for its number of panels.
      const slideTier = item.smartAuto === true && item.smartRole === 'slide' && offering && extras.includes(item) ? slidePanelTier(offering, item.smartPanels) : null;
      const slideRetiered = !!slideTier && (!old || old.offeringId !== item.offeringId || old.smartPanels !== item.smartPanels);
      if (slideTier && (slideRetiered || !owner)) {
        if (slideRetiered || !old) {
          item.offeringInstallerRate = slideTier.pay;
          if (slideTier.material !== null) item.offeringMaterialCost = slideTier.material;
          else if (offering && typeof offering.materialCostPerUnit === 'number') item.offeringMaterialCost = offering.materialCostPerUnit;
          else delete item.offeringMaterialCost;
        } else {
          if ('offeringInstallerRate' in old) item.offeringInstallerRate = old.offeringInstallerRate; else item.offeringInstallerRate = slideTier.pay;
          if ('offeringMaterialCost' in old) item.offeringMaterialCost = old.offeringMaterialCost; else delete item.offeringMaterialCost;
        }
      } else if (!owner || item.offeringId !== old?.offeringId) {
        if (item.offeringId && item.offeringId === old?.offeringId && old && 'offeringInstallerRate' in old) item.offeringInstallerRate = old.offeringInstallerRate;
        else if (offering) item.offeringInstallerRate = offering.installerRatePerSqft;
        else delete item.offeringInstallerRate;
        if (item.offeringId && item.offeringId === old?.offeringId && old && 'offeringMaterialCost' in old) item.offeringMaterialCost = old.offeringMaterialCost;
        else if (offering && typeof offering.materialCostPerUnit === 'number') item.offeringMaterialCost = offering.materialCostPerUnit;
        else delete item.offeringMaterialCost;
      }
      // Customer price comes from the directory as a default, but a manager may
      // override it (the min/max is only a marker). Historical unchanged
      // prices stay valid so a later catalog edit never rewrites a signed job.
      if (offering && item.offeringId && !included) {
        const priceField = extras.includes(item) && item.type === 'offering' ? 'unitPrice' : 'pricePerSqft';
        const submittedPrice = item[priceField];
        const oldPrice = old?.[priceField];
        if (submittedPrice !== undefined && submittedPrice !== null && submittedPrice !== '' && submittedPrice !== oldPrice) {
          const price = Number(submittedPrice);
          if (!Number.isFinite(price) || price < 0) return 'Цена услуги должна быть неотрицательным числом.';
          // Owner, 2026-12-17: the service min/max is a marker for the owner's
          // statistics (how far below the minimum a manager sold), never a block.
        }
      }
      // A service without sizes is «quantity × price» (Owner, 2026-10-05). The
      // server decides what a row is from where it is and what it was, not from
      // the submitted flags: an extra-service row with a directory service is a
      // quantity line unless it already was a quick-entry line (those are per
      // sq ft). Only a service that is not per sq ft can be a quantity line; the
      // server keeps its unit and unit price and derives the line price. Only a
      // saved row that keeps its service is left as it was (older data).
      if (item.offeringId && extras.includes(item)) {
        const sizeFreeOffering = !!offering && !!offering.unit && offering.unit !== 'sqft';
        // Owner, 2026-12-21 («если я пишу услуги, за что платим, то они должны отображаться»): «+ Услуга» saves a
        // blank per-sq-ft line first; picking a service with no sizes (электромонтаж, подключение зоны) then makes
        // it a quantity line. A saved blank line — or one already stuck on such a service — may become one; a line
        // with a film service or with sizes stays per sq ft.
        const oldOffering = old?.offeringId ? offerings.find(value => value.id === old.offeringId) : null;
        const oldWasBlankOrSizeFree = !old?.offeringId || (!!oldOffering && !!oldOffering.unit && oldOffering.unit !== 'sqft');
        const becomesQuantityLine = !!old && old.quickProjectLine === true && item.quickProjectLine !== true && sizeFreeOffering
          && oldWasBlankOrSizeFree && !(Array.isArray(old.measures) && old.measures.length);
        const quick = old ? old.quickProjectLine === true && !becomesQuantityLine : item.quickProjectLine === true;
        // An honest edit of a saved quantity line keeps its type and flags; only then is its typed price accepted.
        const honestLine = item.type === 'offering' && item.quickProjectLine !== true;
        if (old) {
          if (quick) item.quickProjectLine = true;
          else delete item.quickProjectLine;
        }
        const packageDetached = !!old?.includedBy && !parentIds.has(old.includedBy);
        const wasQuantityLine = !!old && old.type === 'offering' && !!old.unit && old.unit !== 'sqft' && old.quickProjectLine !== true;
        const newService = !old || old.offeringId !== item.offeringId || packageDetached;
        if (quick) {
          if (newService && sizeFreeOffering) return 'Быстрая строка проекта считается по кв. футам.';
        } else if (newService || sizeFreeOffering || wasQuantityLine || item.type === 'offering') {
          item.type = 'offering';
          const sameService = !packageDetached && wasQuantityLine && old.offeringId === item.offeringId;
          // A service with a min/max takes the manager's typed price; since 2026-12-17 the
          // min/max only marks it for the owner's statistics and never refuses it.
          const min = Number(offering?.minPricePerUnit) || 0;
          const max = Number(offering?.maxPricePerUnit) || 0;
          const corridorAllowsOverride = min > 0 || max > 0;
          const submittedUnitPrice = item.unitPrice === undefined || item.unitPrice === null || item.unitPrice === '' ? NaN : Number(item.unitPrice);
          if (!sameService) {
            if (!offering || offering.active === false) return 'Услуга не найдена в справочнике.';
            // Smart silicone priced by area is a free package line whose area follows its room's windows.
            if ((!offering.unit || offering.unit === 'sqft') && !smartSilicone) return 'Услуга за кв. фут считается по замеру окон, а не количеством.';
            item.unit = offering.unit || 'sqft';
            item.unitLabel = offering.unit === 'custom' && typeof offering.unitLabel === 'string' ? offering.unitLabel : '';
            item.unitPrice = corridorAllowsOverride && Number.isFinite(submittedUnitPrice) && submittedUnitPrice >= 0
              ? submittedUnitPrice
              : slideTier ? slideTier.price
              : typeof offering.pricePerSqft === 'number' ? offering.pricePerSqft : 0;
          } else {
            item.unit = old.unit;
            item.unitLabel = old.unitLabel;
            // Owner, 2026-10-26: on a saved line the manager types the price by
            // hand (2026-12-17: the min/max is a marker, not a bound).
            item.unitPrice = (corridorAllowsOverride || honestLine) && Number.isFinite(submittedUnitPrice) && submittedUnitPrice >= 0
              ? submittedUnitPrice
              : old.unitPrice;
          }
          if (included) item.unitPrice = 0;
          const unitPrice = Number(item.unitPrice) || 0;
          const qty = Number(item.qty);
          if (!Number.isFinite(qty) || qty < 0) return 'Количество услуги должно быть неотрицательным числом.';
          item.qty = qty;
          item.price = Math.round((Number(item.unitPrice) || 0) * qty * 100) / 100;
        }
      }
      // Old signed/history selections survive archival or changed material lists.
      if (item.offeringId && (item.offeringId !== old?.offeringId || item.catalogId !== old?.catalogId)) {
        const direction = DIRECTION_BY_SERVICE_TYPE[item.measureScope || item.serviceType || order.serviceType];
        const offeredIn = offering ? [offering.direction, ...(Array.isArray(offering.directions) && offering.unit && offering.unit !== 'sqft' ? offering.directions : [])].map(canonicalServiceDirection) : [];
        if (!offering || offering.active === false || (!offeredIn.includes(canonicalServiceDirection(direction)) && !smartSilicone)) return 'Услуга не соответствует направлению проекта.';
        if (item.catalogId && !filmAllowedForProject(offering, item.catalogId)) return 'Плёнка не подходит выбранной услуге: выберите плёнку её направления.';
      }
    }
    // The unit each chosen service had when the project chose it: a new entry
    // must match the directory; saved entries cannot be rewritten.
    const units = object(order.offeringUnits);
    const oldUnits = object(oldOrder.offeringUnits);
    for (const [id, unit] of Object.entries(units)) {
      if (id in oldUnits) {
        if (oldUnits[id] !== unit) return 'Единицу услуги проекта нельзя изменить.';
        continue;
      }
      const offering = offerings.find(value => value.id === id);
      if (!offering || unit !== (offering.unit || 'sqft')) return 'Единица услуги не совпадает со справочником.';
    }
    for (const id of Object.keys(oldUnits)) if (!(id in units)) units[id] = oldUnits[id];
    if (Object.keys(units).length) order.offeringUnits = units;
    // A service is planned in its row on the project card (Owner, 2026-10-09):
    // its specialist and date may be chosen one after the other, so a saved
    // plan may still miss one of them. «Монтаж назначен» needs them all.
    if (stableJson(order.serviceSchedules) !== stableJson(oldOrder.serviceSchedules)) {
      if (!Array.isArray(order.serviceSchedules)) return 'Некорректные назначения услуг.';
      const seen = new Set();
      for (const plan of rows(order.serviceSchedules)) {
        if (typeof plan.id !== 'string' || seen.has(plan.id) || !/^\w[\w:-]{0,240}$/.test(plan.id) || !Array.isArray(plan.installerIds)) return 'Некорректные назначения услуг.';
        if (plan.installationAt !== undefined && plan.installationAt !== '' && (typeof plan.installationAt !== 'string' || Number.isNaN(Date.parse(plan.installationAt)))) return 'Некорректная дата услуги.';
        // Owner, 2026-10-25: a service has a start and an end.
        if (plan.endsAt !== undefined && plan.endsAt !== '' && (typeof plan.endsAt !== 'string' || Number.isNaN(Date.parse(plan.endsAt)) || (plan.installationAt && Date.parse(plan.endsAt) < Date.parse(String(plan.installationAt))))) return 'Окончание услуги раньше начала.';
        if (plan.note !== undefined && (typeof plan.note !== 'string' || plan.note.length > 300)) return 'Некорректная заметка к услуге.';
        seen.add(plan.id);
        if (Array.isArray(order.serviceScopeApprovals) && !order.serviceScopeApprovals.some((entry:Row) => entry.serviceId === plan.id && entry.scope === serviceGroupScope(order,plan.id))
          && stableJson(plan) !== stableJson(rows(oldOrder.serviceSchedules).find(item => item.id === plan.id))) return 'Сначала согласуйте дополнительную услугу с клиентом.';
        if ((plan.externalExecutor === true || plan.stagesComplete !== undefined)
          && !rows(order.productionStages).some(stage => stage.serviceId === plan.id)) return 'Назначение подрядчика должно быть связано с этапом услуги.';
        if (plan.installerIds.some((id: unknown)=>!rows(next.users).some(user=>user.id===id && (user.role==='installer' || (Array.isArray(user.extraRoles) && user.extraRoles.includes('installer')))))) return 'Исполнитель услуги должен быть специалистом по установке.';
      }
    }
    const complete = completePlan;
    const schedulesChanged = stableJson(order.serviceSchedules) !== stableJson(oldOrder.serviceSchedules);
    // Production assignments are operational decisions after client approval,
    // even when the browser submits only a partial draft and keeps the status.
    if (!importing && !historicalImportClosing && schedulesChanged && rows(order.serviceSchedules).length && oldOrder.id !== undefined
      && !['proposal_accepted', ...SCHEDULED_PROJECT_STATUSES, ...CLOSED_PROJECT_STATUSES].includes(String(oldOrder.status))) {
      return 'Исполнителей и даты назначают после принятия КП.';
    }
    // A finished project keeps its crew and dates: they are its history and its pay.
    if (schedulesChanged && CLOSED_PROJECT_STATUSES.includes(String(oldOrder.status))) return 'Проект закрыт: исполнителей и даты услуг не меняют.';
    // Entering installation (from the card, the schedule window or the kanban)
    // needs a complete plan for every service of the project.
    const entersInstallation = SCHEDULED_PROJECT_STATUSES.includes(String(order.status))
      && !SCHEDULED_PROJECT_STATUSES.includes(String(oldOrder.status)) && !CLOSED_PROJECT_STATUSES.includes(String(oldOrder.status));
    // Closing a project (from any open status) freezes its plan, so it must be
    // complete then too (a service added after scheduling may still be planned
    // step by step until then).
    const closesProject = CLOSED_PROJECT_STATUSES.includes(String(order.status)) && !CLOSED_PROJECT_STATUSES.includes(String(oldOrder.status));
    if (!importing && (entersInstallation || closesProject) && oldOrder.id !== undefined) {
      if (Array.isArray(order.serviceScopeApprovals) && serviceGroupIds(order).some(id => !order.serviceScopeApprovals.some((entry:Row) => entry.serviceId === id && entry.scope === serviceGroupScope(order,id)))) return 'Сначала согласуйте дополнительные услуги с клиентом.';
      if (pendingSizedOfferings(order, offerings).length) return 'Сначала внесите замер всех услуг проекта.';
      const plans = projectPlans(order);
      const ids = serviceGroupIds(order);
      const planned = ids.length ? ids.filter(id => plans.some(plan => plan.id === id && complete(plan))) : plans.filter(plan => complete(plan)).map(plan => plan.id);
      const needed = ids.length ? ids.length : plans.length;
      // Owner, 2026-10-25: «назначить сначала одну услугу, а когда подойдёт
      // время — другую». Entering installation needs one planned service;
      // closing the project needs them all.
      if (closesProject ? planned.length < needed : needed > 0 && planned.length === 0) {
        return closesProject ? 'Укажите дату и исполнителей каждой услуги.' : 'Укажите дату и исполнителей хотя бы одной услуги.';
      }
    }
    // An installation under way closes only when every service is done, so
    // one crew cannot close the work of another (Owner, 2026-10-10).
    if (!importing && closesProject && oldOrder.id !== undefined && SCHEDULED_PROJECT_STATUSES.includes(String(oldOrder.status))) {
      const progress = object(order.serviceProgress);
      if (serviceGroupIds(order).some(id => object(progress[id]).status !== 'done')) return 'Сначала отметьте выполненными все услуги проекта.';
    }
    // Once «Монтаж назначен», a planned service may change its specialist or
    // date but not lose them; a service added later is planned step by step.
    // A project planned as a whole counts as planned for every service, so its
    // first per-service plan must keep them all.
    if (schedulesChanged && SCHEDULED_PROJECT_STATUSES.includes(String(order.status))) {
      const services = serviceGroupIds(order);
      for (const before of projectPlans(oldOrder).filter(complete)) {
        const after = rows(order.serviceSchedules).find(plan => plan.id === before.id);
        // A plan leaves only with its service.
        if (after ? !complete({ ...after, stagesComplete: true }) : services.includes(before.id)) return 'Монтаж назначен: у услуги должны остаться исполнитель и дата.';
      }
    }
    // A done service stays in an open project: it is reopened before it can be
    // removed (its row, revenue and pay are its history; Owner, 2026-10-10).
    if (oldOrder.id !== undefined && !CLOSED_PROJECT_STATUSES.includes(String(oldOrder.status))) {
      const remaining = new Set(serviceGroupIds(order));
      const oldProgress = object(oldOrder.serviceProgress);
      // Reopened in this same save (the CRM saves a batch of edits at once).
      const reopened = (id: string) => rows(order.timeline).some(event => event.key === 'service_reopened' && event.serviceId === id
        && String(event.at || '') > String(object(oldProgress[id]).doneAt || ''));
      if (serviceGroupIds(oldOrder).some(id => object(oldProgress[id]).status === 'done' && !remaining.has(id) && !reopened(id))) return 'Услуга выполнена: её не удаляют. Сначала верните её в работу.';
    }
    // …nor is its work changed while it stays done (the CRM reopens it).
    if (oldOrder.id !== undefined && !CLOSED_PROJECT_STATUSES.includes(String(oldOrder.status))) {
      const oldProgress = object(oldOrder.serviceProgress);
      const newProgress = object(order.serviceProgress);
      for (const id of serviceGroupIds(order)) {
        if (object(oldProgress[id]).status !== 'done' || object(newProgress[id]).status !== 'done') continue;
        if (serviceGroupScope(oldOrder, id) !== serviceGroupScope(order, id)) return 'Услуга выполнена: её объём не меняют. Сначала верните её в работу.';
      }
    }
    // A done service keeps its specialist and date while the project is still
    // open: they are its history and its pay (Owner, 2026-10-10). Compare the
    // effective plan even for legacy projects without serviceSchedules, where
    // projectPlans falls back to the aggregate installerIds/installationAt.
    // Clearing/changing serviceProgress is not enough to bypass the freeze:
    // only an explicit reopen event recorded after the saved completion may.
    {
      const time = (plan?: Row) => { const at = Date.parse(String(plan?.installationAt ?? '')); return Number.isNaN(at) ? '' : new Date(at).toISOString(); };
      const crew = (plan?: Row) => (Array.isArray(plan?.installerIds) ? plan.installerIds.map(String).sort() : []).join('|');
      const oldPlans = projectPlans(oldOrder);
      const newPlans = projectPlans(order);
      const oldProgress = object(oldOrder.serviceProgress);
      const newProgress = object(order.serviceProgress);
      const explicitlyReopened = (id: string) => {
        if (object(oldProgress[id]).status !== 'done' || object(newProgress[id]).status === 'done') return false;
        const doneAt = String(object(oldProgress[id]).doneAt || '');
        return rows(order.timeline).some(event =>
          event.key === 'service_reopened' && event.serviceId === id && String(event.at || '') > doneAt);
      };
      for (const id of serviceGroupIds(order)) {
        if (object(oldProgress[id]).status !== 'done' || explicitlyReopened(id)) continue;
        const before = oldPlans.find(plan => plan.id === id);
        const after = newPlans.find(plan => plan.id === id);
        if (before && after && (crew(before) !== crew(after) || time(before) !== time(after))) {
          return 'Услуга выполнена: её исполнителя и дату не меняют. Сначала верните её в работу.';
        }
      }
    }
    // The progress of each service (Owner, 2026-10-10) is marked once
    // installation is scheduled, closes with the installation and then stays.
    const progressChanged = stableJson(order.serviceProgress ?? null) !== stableJson(oldOrder.serviceProgress ?? null);
    if (progressChanged) {
      if (order.serviceProgress !== undefined && (order.serviceProgress === null || typeof order.serviceProgress !== 'object' || Array.isArray(order.serviceProgress))) return 'Некорректный ход работ.';
      if (CLOSED_PROJECT_STATUSES.includes(String(oldOrder.status))) return 'Проект закрыт: ход работ не меняют.';
      const open = SCHEDULED_PROJECT_STATUSES.includes(String(order.status))
        || (CLOSED_PROJECT_STATUSES.includes(String(order.status)) && SCHEDULED_PROJECT_STATUSES.includes(String(oldOrder.status)));
      if (!open) return 'Ход работ отмечают после «Монтаж назначен».';
      const services = progressServiceIds(order);
      const progress: Row = {};
      for (const [id, value] of Object.entries(object(order.serviceProgress))) {
        if (!services.has(id)) continue; // a service that left the project
        const entry = object(value);
        if (entry.status !== 'in_progress' && entry.status !== 'done') return 'Некорректный ход работ.';
        for (const field of ['startedAt', 'doneAt']) {
          if (entry[field] !== undefined && (typeof entry[field] !== 'string' || Number.isNaN(Date.parse(entry[field] as string)))) return 'Некорректная дата хода работ.';
        }
        if (entry.status === 'done' && typeof entry.doneAt !== 'string') return 'Некорректная дата хода работ.';
        progress[id] = entry;
      }
      order.serviceProgress = progress;
    }
    // The progress of a service that left the project goes with it, whatever
    // else this save changed, so a remeasured service starts afresh.
    if (order.serviceProgress && typeof order.serviceProgress === 'object' && !Array.isArray(order.serviceProgress)) {
      const services = progressServiceIds(order);
      order.serviceProgress = Object.fromEntries(Object.entries(object(order.serviceProgress)).filter(([id]) => services.has(id)));
    }
    // A plan made at «КП принято» is a draft: the project crew and date (what
    // the client and the field crew see) follow it once installation is scheduled.
    if (Array.isArray(order.serviceSchedules) && order.serviceSchedules.length && SCHEDULED_PROJECT_STATUSES.includes(String(order.status))) {
      order.installerIds = [...new Set(rows(order.serviceSchedules).flatMap(plan => Array.isArray(plan.installerIds) ? plan.installerIds : []))];
      order.installationAt = rows(order.serviceSchedules).map(plan => plan.installationAt).filter(value => typeof value === 'string' && value !== '').sort()[0];
    }
    // Owner, 2026-11-27: «убери эти ограничения». Historical (imported) projects are
    // edited like any other: the manager, surveyor and installer on the project can
    // correct them, also after completion. Field saves are still cut down by
    // mergeFieldWorkspace to the person's own projects and working fields.
  }
  return null;
}
