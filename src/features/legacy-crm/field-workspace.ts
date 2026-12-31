import { ROLE_CODES } from "@/lib/auth/constants";
import { canonicalFilmCategory, projectServicesFinished, projectServicesStarted, serviceGroupIds, serviceGroupName, serviceGroupScope } from "@/features/legacy-crm/service-solutions";
import { resolveDirectoryMeasuredInstallerRate } from "../../../private/legacy/installer-rate-core.js";
import { mergeFieldProductionStages } from "@/features/legacy-crm/production-stages";

type JsonObject = Record<string, unknown>;

const FIELD_ROLE_NAMES = new Set(["measurer", "installer"]);
const FINANCIAL_KEY = /(?:price|retail|wholesale|cost|margin|profit|revenue|lifetimevalue|paid|payment|deposit|debt|stillowed|invoice|commission|discount|tax|subtotal|saleamount|refund|overhead|targetprofit|payout|payroll|laborShare|ratepersqft|amount)/i;
const FINANCIAL_TIMELINE_KEYS = new Set([
  "deposit_received",
  "payment_received",
  "stripe_paid",
  "payout_paid",
  "stripe_link_created",
  "invoice_sent",
  "premium_proposal_accepted",
  // UI stage 1 review r1 (b1): «расчёт изменён» lines are commercial — older ones carry the new
  // price or total. Field roles do not see them; a field save keeps them as saved.
  "project_estimate_reopened",
  // UI stage 1 review r2 (a4/b1): «расчёт подтверждён» carries the total and margin; «принят
  // оплатой» carries the paid sum. Same rule: hidden from field roles, kept on a field save.
  "project_estimate_approved",
  "accepted_by_payment",
  "old_order_still_owed",
  "old_order_paid_before",
  "installer_adjustment_added",
  "installer_adjustment_edited",
  "installer_adjustment_archived",
]);

const CLOSED_STATUSES = new Set(["installation_done", "act_signed", "payment_received", "completed", "review_received"]);
const SERVICE_TIMELINE_KEYS = new Set(["service_started", "service_done", "service_reopened"]);

const MUTABLE_ORDER_FIELDS = new Set([
  "status",
  "measurements",
  "timeline",
  "photos",
  "photoUrls",
  "attachments",
  "files",
  "notes",
  "technicalNotes",
  "measurerNotes",
  "installerNotes",
  "measurementAcceptedAt",
  "measurementDoneAt",
  "technicalSheet",
  "technicalSheetUpdatedAt",
  "installationAcceptedAt",
  "installationStartedAt",
  "installationDoneAt",
  "installationPhotos",
  "installationChecklist",
  "checklist",
  "issues",
  "signature",
  "serviceProgress",
  "productionStages",
  "installerWindowChecks",
  "complaints",
  "updatedAt",
]);

function isObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function serviceIdForWindow(order: JsonObject, window: JsonObject) {
  const offeringId = typeof window.offeringId === "string" ? window.offeringId : "";
  if (offeringId) return `offering:${offeringId}`;
  return `direction:${String(window.measureScope || order.serviceType || "solar_film")}`;
}

/**
 * A field browser may hold a stale copy of a completed service while editing
 * another service that is still open. Keep only the completed service windows
 * authoritative; do not replace the whole measurements tree, or legitimate
 * edits to unfinished services would be lost.
 */
function restoreCompletedServiceMeasurements(currentOrder: JsonObject, nextOrder: JsonObject) {
  const progress = isObject(currentOrder.serviceProgress) ? currentOrder.serviceProgress : {};
  const doneServiceIds = new Set(
    serviceGroupIds(currentOrder).filter((id) => isObject(progress[id]) && progress[id].status === "done"),
  );
  if (!doneServiceIds.size) return;

  const currentMeasurements = isObject(currentOrder.measurements) ? currentOrder.measurements : {};
  const nextMeasurements = isObject(nextOrder.measurements) ? clone(nextOrder.measurements) : {};
  const currentRooms = (Array.isArray(currentMeasurements.rooms) ? currentMeasurements.rooms : []).filter(isObject);
  const nextRooms = (Array.isArray(nextMeasurements.rooms) ? nextMeasurements.rooms : []).filter(isObject);
  const nextById = new Map(nextRooms.map((room) => [String(room.id || ""), room]));
  const savedWindows = new Map(
    currentRooms.flatMap((room) => (Array.isArray(room.windows) ? room.windows : []))
      .filter(isObject)
      .map((window) => [String(window.id || ""), window] as const),
  );

  // Classify an existing window by its saved identity, not by fields from a
  // stale/edited browser snapshot. A completed window is restored wholesale.
  // An unfinished window may keep new measurements, but it cannot be silently
  // reassigned into a service that is already completed.
  for (const room of nextRooms) {
    if (!Array.isArray(room.windows)) continue;
    room.windows = room.windows.filter((window) => {
      if (!isObject(window)) return true;
      const saved = savedWindows.get(String(window.id || ""));
      if (saved) {
        const savedServiceId = serviceIdForWindow(currentOrder, saved);
        if (doneServiceIds.has(savedServiceId)) return false;
        const submittedServiceId = serviceIdForWindow(currentOrder, window);
        if (doneServiceIds.has(submittedServiceId)) {
          if ("offeringId" in saved) window.offeringId = clone(saved.offeringId);
          else delete window.offeringId;
          if ("measureScope" in saved) window.measureScope = clone(saved.measureScope);
          else delete window.measureScope;
          if ("offeringName" in saved) window.offeringName = clone(saved.offeringName);
          else delete window.offeringName;
        }
        return true;
      }
      // A brand-new field window cannot be added directly to already-completed
      // work; the service must be reopened by a manager first.
      return !doneServiceIds.has(serviceIdForWindow(currentOrder, window));
    });
  }

  // Reinsert only the completed-service windows from the authoritative saved
  // project. Unfinished-service windows and room edits remain as submitted.
  for (const currentRoom of currentRooms) {
    const doneWindows = (Array.isArray(currentRoom.windows) ? currentRoom.windows : [])
      .filter(isObject)
      .filter((window) => doneServiceIds.has(serviceIdForWindow(currentOrder, window)))
      .map((window) => clone(window));
    if (!doneWindows.length) continue;

    const roomId = String(currentRoom.id || "");
    let target = nextById.get(roomId);
    if (!target) {
      target = { ...clone(currentRoom), windows: [] };
      nextRooms.push(target);
      nextById.set(roomId, target);
    }
    const kept = Array.isArray(target.windows) ? target.windows.filter(isObject) : [];
    target.windows = [...kept, ...doneWindows];
  }

  nextMeasurements.rooms = nextRooms;
  nextOrder.measurements = nextMeasurements;
}

function redactFinancialData(value: unknown, parentKey = ""): unknown {
  if (Array.isArray(value)) {
    const items = value.map((item) => redactFinancialData(item, parentKey));
    if (parentKey === "timeline") {
      return items.filter(
        (item) => !isObject(item) || !FINANCIAL_TIMELINE_KEYS.has(String(item.key || "")),
      );
    }
    return items;
  }

  if (!isObject(value)) return value;

  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !FINANCIAL_KEY.test(key))
      .map(([key, item]) => [key, redactFinancialData(item, key)]),
  );
}

function mergeOperationalValue(current: unknown, submitted: unknown): unknown {
  if (Array.isArray(submitted)) {
    if (!Array.isArray(current)) return redactFinancialData(clone(submitted));
    return submitted.map((item) => {
      if (!isObject(item) || !item.id) return redactFinancialData(clone(item));
      const currentItem = current.find(
        (candidate) => isObject(candidate) && String(candidate.id || "") === String(item.id),
      );
      return mergeOperationalValue(currentItem, item);
    });
  }
  if (!isObject(submitted)) return clone(submitted);
  const result = isObject(current) ? clone(current) : {};
  for (const [key, value] of Object.entries(submitted)) {
    if (FINANCIAL_KEY.test(key)) continue;
    result[key] = mergeOperationalValue(result[key], value);
  }
  return result;
}

function allowedFieldStatuses(roles: readonly string[]) {
  const statuses = new Set<string>();
  if (roles.includes(ROLE_CODES.CONSULTANT)) {
    for (const status of ["consultation_scheduled", "measurement_scheduled", "measurement_done"]) {
      statuses.add(status);
    }
  }
  if (roles.includes(ROLE_CODES.INSTALLER)) {
    for (const status of [
      "installation_scheduled",
      "installation_accepted",
      "installation_in_progress",
      "installation_done",
    ]) {
      statuses.add(status);
    }
  }
  return statuses;
}

function legacyRoleNames(roles: readonly string[]) {
  const result = new Set<string>();
  if (roles.includes(ROLE_CODES.CONSULTANT)) result.add("measurer");
  if (roles.includes(ROLE_CODES.INSTALLER)) result.add("installer");
  return result;
}

function fieldIdentityIds(payload: JsonObject, roles: readonly string[], legacyUserIds: readonly string[]) {
  if (legacyRoleNames(roles).size === 0) return new Set<string>();
  const users = Array.isArray(payload.users) ? payload.users : [];
  return new Set(
    users
      .filter(
        (user) =>
          isObject(user) &&
          legacyUserIds.includes(String(user.id || "")),
      )
      .map((user) => String((user as JsonObject).id)),
  );
}

/** An installer may update only the visit fields of a claim assigned to them. */
function mergeFieldClaims(currentOrder: JsonObject, submitted: unknown, identityIds: Set<string>) {
  const current = (Array.isArray(currentOrder.complaints) ? currentOrder.complaints : []).filter(isObject);
  const incoming = new Map(
    (Array.isArray(submitted) ? submitted : []).filter(isObject).map((claim) => [String(claim.id || ""), claim]),
  );
  return current.map((claim) => {
    if (!identityIds.has(String(claim.assigneeId || ""))) return claim;
    const next = incoming.get(String(claim.id || ""));
    if (!next) return claim;
    const status = String(next.status || claim.status || "");
    const allowed = new Set(["scheduled", "in_progress", "resolved"]);
    return {
      ...claim,
      status: allowed.has(status) ? status : claim.status,
      checklist: isObject(next.checklist) ? next.checklist : claim.checklist,
      photos: Array.isArray(next.photos) ? next.photos : claim.photos,
      videos: Array.isArray(next.videos) ? next.videos : claim.videos,
      actSignature: isObject(next.actSignature) ? next.actSignature : claim.actSignature,
      actSignedAt: typeof next.actSignedAt === "string" ? next.actSignedAt : claim.actSignedAt,
    };
  });
}

function orderAssignedTo(order: JsonObject, identityIds: Set<string>, roles: readonly string[]) {
  if (
    roles.includes(ROLE_CODES.CONSULTANT) &&
    identityIds.has(String(order.measurerId || ""))
  ) {
    return true;
  }
  if (roles.includes(ROLE_CODES.INSTALLER) && Array.isArray(order.installerIds)
    && order.installerIds.some((id) => identityIds.has(String(id)))) {
    return true;
  }
  const claims = Array.isArray(order.complaints) ? order.complaints : [];
  return roles.includes(ROLE_CODES.INSTALLER) && claims.some((claim) => {
    if (!claim || typeof claim !== "object") return false;
    const row = claim as JsonObject;
    if (row.archived) return false;
    return identityIds.has(String(row.assigneeId || ""));
  });
}

function effectiveLegacyRole(roles: readonly string[]) {
  if (roles.includes(ROLE_CODES.CONSULTANT)) return "measurer";
  if (roles.includes(ROLE_CODES.INSTALLER)) return "installer";
  return null;
}

function safeUser(user: JsonObject, own: boolean, roles: readonly string[]) {
  // An employee with several field roles has one card per role (surveyor card,
  // installer card); keep each own card's role instead of collapsing both.
  const heldRoles = legacyRoleNames(roles);
  const effectiveRole = own
    ? (heldRoles.has(String(user.role || "")) ? String(user.role) : effectiveLegacyRole(roles))
    : null;
  const result: JsonObject = {
    id: user.id,
    role: effectiveRole || user.role,
    name: user.name,
    title: user.title,
    phone: user.phone,
    email: user.email,
    lang: user.lang,
    active: user.active,
    photo: user.photo,
  };
  if (own && isObject(user.academyRecord)) result.academyRecord = clone(user.academyRecord);

  // An installer may see their own configured work rates, never another
  // employee's compensation settings.
  if (own && effectiveRole === "installer") {
    result.payConfig = clone(user.payConfig || {});
    const payout = isObject(user.payoutDetails) ? user.payoutDetails : {};
    result.payoutPublic = {
      method: String(payout.method || ""),
      zelle: maskStaffSecret(payout.zelle),
      account: maskStaffSecret(payout.account),
      routing: maskStaffSecret(payout.routing),
      bankName: String(payout.bankName || ""),
    };
    result.payoutHistory = (Array.isArray(user.payoutHistory) ? user.payoutHistory : []).filter(isObject).map((item) => ({
      at: item.at,
      method: item.method,
      masked: item.masked,
    }));
    result.staffDocuments = clone(Array.isArray(user.staffDocuments) ? user.staffDocuments : []);
    result.staffContracts = clone(Array.isArray(user.staffContracts) ? user.staffContracts : []);
  }
  return result;
}

/**
 * Lessons passed and exams of the Academy, kept on the person's own card (Owner, 2026-12-25: every role has its own
 * section). Only known shapes come in: marks by lesson, and by stage a score with the answers' text left out.
 */
export function academyRecordFrom(value: unknown): JsonObject | null {
  if (!isObject(value)) return null;
  const key = /^[a-z0-9-]{1,60}$/;
  const lessons: JsonObject = {};
  for (const [id, passed] of Object.entries(isObject(value.lessons) ? value.lessons : {}).slice(0, 200)) {
    if (key.test(id)) lessons[id] = passed === true;
  }
  const exams: JsonObject = {};
  for (const [stage, result] of Object.entries(isObject(value.exams) ? value.exams : {}).slice(0, 20)) {
    if (!key.test(stage) || !isObject(result)) continue;
    const number = (input: unknown, max: number) => Math.min(max, Math.max(0, Math.round(Number(input) || 0)));
    exams[stage] = {
      score: number(result.score, 100),
      correct: number(result.correct, 100),
      total: number(result.total, 100),
      passed: result.passed === true,
      at: String(result.at || "").slice(0, 40),
    };
  }
  return { lessons, exams };
}

function maskStaffSecret(value: unknown) {
  const text = String(value || "").replace(/\s+/g, "");
  if (!text) return "";
  if (text.includes("@")) return `••••@${text.split("@").pop()}`;
  return `••••${text.slice(-4)}`;
}

function safeSettings(settings: JsonObject, roles: readonly string[]) {
  const allowed = [
    "companyName",
    "currency",
    "filmTypes",
    "catalog",
    "inputUnits",
    "displayUnit",
    "complexityCoefs",
    "defaultMapCenter",
    "officeAddress",
    "logoDataUrl",
    // Client tags on projects (Owner, 2026-11-28): the shared names and colours, so a
    // measurer or an installer sees «Не дозвонился», not an id. They only read them.
    "projectTags",
    // Links of the Academy's lesson videos: the office adds them, everyone watches.
    "academyVideoLinks",
    // Installer work rates (service and additional-work rates the owner sets in
    // «Услуги и цены») — the installer's own pay basis, not client prices.
    // Without them the installer's earnings and analytics fell back to defaults.
    ...(roles.includes(ROLE_CODES.INSTALLER) ? ["installerRates", "installerPayRules", "seniorInstallerBonusPct", "seniorInstallerBonusEnabled", "installerGeofenceEnabled", "installerGeofenceRadiusMiles", "installerAfterPhotosRequired", "calendarColors", "academyVideoLinks"] : []),
  ];
  return Object.fromEntries(
    allowed
      .filter((key) => key in settings)
      .map((key) => [key, redactFinancialData(clone(settings[key]), key)]),
  );
}

export function isPrivilegedLegacyWorkspaceRole(roles: readonly string[]) {
  return roles.includes(ROLE_CODES.OWNER) || roles.includes(ROLE_CODES.MANAGER);
}

/** Project only the input needed for the installer's own measured work.
 * The protected directory remains owner-only; this transient field is stripped by
 * FINANCIAL_KEY on field saves and is never written back to the workspace. */
function projectOwnInstallerRates(order: JsonObject, settings: JsonObject, ids: Set<string>) {
  const offerings = (Array.isArray(settings.serviceOfferings) ? settings.serviceOfferings : []).filter(isObject);
  const catalog = (Array.isArray(settings.catalog) ? settings.catalog : []).filter(isObject);
  const projectRate = (item: JsonObject, serviceId: string, measured: boolean) => {
    if (!serviceCrew(order, serviceId).some(id => ids.has(id)) || item.offeringInstallerRate != null) return;
    const offering = offerings.find(value => value.id === item.offeringId);
    const film = catalog.find(value => value.id === item.catalogId);
    const rate = item.offeringId
      ? Math.max(0, Number(offering?.installerRatePerSqft) || 0)
      : measured ? resolveDirectoryMeasuredInstallerRate(offerings, item.measureScope || item.serviceType || film?.category || order.serviceType, item.catalogId, canonicalFilmCategory) : null;
    if (rate != null) item.resolvedInstallerRatePerSqft = rate;
  };
  const measurement = isObject(order.measurements) ? order.measurements : {};
  for (const room of (Array.isArray(measurement.rooms) ? measurement.rooms : []).filter(isObject)) {
    for (const win of (Array.isArray(room.windows) ? room.windows : []).filter(isObject)) projectRate(win, serviceIdForWindow(order, win), true);
  }
  for (const line of (Array.isArray(order.extraServices) ? order.extraServices : []).filter(isObject)) projectRate(line, `line:${line.id}`, line.quickProjectLine === true && line.unit === "sqft");
}

export function createFieldWorkspace(
  payload: JsonObject,
  roles: readonly string[],
  legacyUserIds: readonly string[],
) {
  const identityIds = fieldIdentityIds(payload, roles, legacyUserIds);
  const allOrders = (Array.isArray(payload.orders) ? payload.orders : []).filter(isObject);
  const assignedOrders = allOrders.filter((order) => orderAssignedTo(order, identityIds, roles));
  const orderIds = new Set(assignedOrders.map((order) => String(order.id || "")));
  const clientIds = new Set(assignedOrders.map((order) => String(order.clientId || "")).filter(Boolean));
  const referencedUserIds = new Set(identityIds);
  for (const order of assignedOrders) {
    for (const id of [order.managerId, order.measurerId]) {
      if (id) referencedUserIds.add(String(id));
    }
    if (Array.isArray(order.installerIds)) {
      for (const id of order.installerIds) referencedUserIds.add(String(id));
    }
  }

  const linkedRecord = (record: JsonObject) => {
    const orderId = String(record.orderId || record.order_id || "");
    const clientId = String(record.clientId || record.client_id || "");
    const userId = String(record.userId || record.user_id || record.assigneeId || "");
    const teamIds = Array.isArray(record.teamIds) ? record.teamIds.map(String) : [];
    return (
      orderIds.has(orderId) ||
      clientIds.has(clientId) ||
      identityIds.has(userId) ||
      identityIds.has(String(record.responsibleId || "")) ||
      teamIds.some((id) => identityIds.has(id))
    );
  };

  const users = (Array.isArray(payload.users) ? payload.users : [])
    .filter(isObject)
    .filter((user) => referencedUserIds.has(String(user.id || "")))
    .map((user) => safeUser(user, identityIds.has(String(user.id || "")), roles));
  const clients = (Array.isArray(payload.clients) ? payload.clients : [])
    .filter(isObject)
    .filter((client) => clientIds.has(String(client.id || "")))
    .map((client) => redactFinancialData(clone(client)));
  const settings = isObject(payload.settings) ? safeSettings(payload.settings, roles) : {};
  if (roles.includes(ROLE_CODES.INSTALLER) && isObject(payload.settings) && isObject(payload.settings.automations)) settings.automations = { payrollPieceRate: payload.settings.automations.payrollPieceRate === true };

  return {
    _allowedLegacyUserIds: [...identityIds],
    users,
    clients,
    orders: assignedOrders.map((order) => {
      const safe = redactFinancialData(clone(order)) as JsonObject;
      // The installer sees their own extra payment. Other people's amounts stay hidden,
      // and a field save cannot change these rows.
      if (roles.includes(ROLE_CODES.INSTALLER)) {
        projectOwnInstallerRates(safe, isObject(payload.settings) ? payload.settings : {}, identityIds);
        safe.installerAdjustments = (Array.isArray(order.installerAdjustments) ? order.installerAdjustments : [])
          .filter(isObject)
          .filter((item) => identityIds.has(String(item.userId || "")) && item.archived !== true)
          .map((item) => ({
            id: item.id,
            userId: item.userId,
            amount: Number(item.amount) || 0,
            date: item.date,
            reason: item.reason || "",
            alreadyPaid: item.alreadyPaid === true,
          }));
      }
      if (roles.includes(ROLE_CODES.INSTALLER) && Array.isArray(safe.productionStages)) {
        safe.productionStages = safe.productionStages.filter(isObject).map(stage => {
          const saved = (Array.isArray(order.productionStages) ? order.productionStages : []).filter(isObject).find(value => value.id === stage.id);
          const ownEarnings = (Array.isArray(saved?.payroll) ? saved.payroll : []).filter(isObject)
            .filter(row => identityIds.has(String(row.userId))).reduce((sum, row) => sum + Number(row.amount || 0), 0);
          return { ...stage, ownEarnings };
        });
      }
      return safe;
    }),
    notifications: (Array.isArray(payload.notifications) ? payload.notifications : [])
      .filter(isObject)
      .filter(linkedRecord)
      .map((record) => redactFinancialData(clone(record))),
    tasks: (Array.isArray(payload.tasks) ? payload.tasks : [])
      .filter(isObject)
      .filter(linkedRecord)
      .map((record) => redactFinancialData(clone(record))),
    reviews: [],
    // Owner, 2026-12-03: the owner's bonus is shown in the employee's own cabinet as a separate
    // line «бонус сверх сделки». Each specialist gets only their own; a field save never writes it.
    payrollBonuses: (Array.isArray(payload.payrollBonuses) ? payload.payrollBonuses : [])
      .filter(isObject)
      .filter((bonus) => identityIds.has(String(bonus.userId || "")))
      .map((bonus) => ({ id: bonus.id, userId: bonus.userId, amount: Number(bonus.amount) || 0, date: bonus.date, note: bonus.note || "" })),
    settings,
    geocache: clone(payload.geocache || {}),
    schemaVersion: payload.schemaVersion,
  };
}

/**
 * The crew of one service of a project (projectServiceAssignment): its saved
 * per-service plan, or — for a project planned as a whole — a quick line's own
 * crew or the project crew.
 */
function serviceCrew(order: JsonObject, serviceId: string): string[] {
  const plans = (Array.isArray(order.serviceSchedules) ? order.serviceSchedules : []).filter(isObject);
  if (plans.length) {
    const plan = plans.find((item) => String(item.id || "") === serviceId);
    return Array.isArray(plan?.installerIds) ? plan.installerIds.map(String) : [];
  }
  const lineId = serviceId.startsWith("line:") ? serviceId.slice(5) : "";
  const line = (Array.isArray(order.extraServices) ? order.extraServices : [])
    .filter(isObject)
    .find((item) => String(item.id || "") === lineId);
  if (Array.isArray(line?.installerIds) && line.installerIds.length) return line.installerIds.map(String);
  return Array.isArray(order.installerIds) ? order.installerIds.map(String) : [];
}

/**
 * A field specialist marks the progress of their own services only (Owner,
 * 2026-10-10). Only the requested status is taken from the browser; who and
 * when are stamped here from the signed-in specialist and the server clock.
 */
function mergeFieldServiceProgress(
  currentOrder: JsonObject,
  submitted: unknown,
  identityIds: Set<string>,
  events: JsonObject[] = [],
  now = new Date().toISOString(),
): JsonObject {
  const result: JsonObject = isObject(currentOrder.serviceProgress) ? clone(currentOrder.serviceProgress) : {};
  if (!isObject(submitted)) return result;
  // Only the project's own services are marked.
  const services = new Set(serviceGroupIds(currentOrder));
  for (const serviceId of new Set([...Object.keys(result), ...Object.keys(submitted)])) {
    if (!services.has(serviceId)) continue;
    const actor = serviceCrew(currentOrder, serviceId).find((member) => identityIds.has(member));
    if (!actor) continue;
    const before = isObject(result[serviceId]) ? (result[serviceId] as JsonObject) : null;
    const requested = isObject(submitted[serviceId]) ? String((submitted[serviceId] as JsonObject).status || "") : "";
    // Reopening a done service is the manager's call.
    if (before?.status === "done") continue;
    if (requested === String(before?.status || "")) continue;
    if (requested === "in_progress") {
      result[serviceId] = { status: "in_progress", startedAt: before?.startedAt || now, startedBy: before?.startedBy || actor };
      events.push({ at: now, key: "service_started", by: actor, serviceId });
    } else if (requested === "done") {
      result[serviceId] = { status: "done", startedAt: before?.startedAt || now, startedBy: before?.startedBy || actor, doneAt: now, doneBy: actor };
      events.push({ at: now, key: "service_done", by: actor, serviceId });
    }
    // Anything else (a missing or unknown status) keeps the saved mark: a
    // started service is not taken back from the field.
  }
  return result;
}

// P0, 2026-12-06: the installer's act signature (R-002 was signed twice: the server
// dropped it). It is not a generic mutable field: only these limits are accepted, and
// the date, the collector and the history record are the server's own.
const ACT_SIGNATURE_EVENT_KEYS = new Set(["act_signature", "act_signed"]);
const POST_ACT_STATUSES = new Set(["act_signed", "payment_received", "completed", "review_received"]);
const ACT_NAME_MAX = 120;
const ACT_IMAGE_MAX = 400_000; // characters of the data URL (a 600×220 line drawing is a few KB)
const ACT_WORK_MAX_LINES = 40;
const ACT_WORK_LINE_MAX = 300;
const ACT_IMAGE_PREFIX = "data:image/png;base64,";
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function validActSignature(value: unknown): { name: string; image: string; work: string[] } | null {
  if (!isObject(value)) return null;
  const name = typeof value.name === "string" ? value.name.trim() : "";
  if (!name || name.length > ACT_NAME_MAX) return null;
  const image = typeof value.image === "string" ? value.image : "";
  if (!image.startsWith(ACT_IMAGE_PREFIX) || image.length > ACT_IMAGE_MAX) return null;
  const base64 = image.slice(ACT_IMAGE_PREFIX.length);
  if (!base64 || base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return null;
  const bytes = Buffer.from(base64.slice(0, 16), "base64");
  if (bytes.length < PNG_SIGNATURE.length || PNG_SIGNATURE.some((byte, index) => bytes[index] !== byte)) return null;
  const work = value.work === undefined ? [] : value.work;
  if (!Array.isArray(work) || work.length > ACT_WORK_MAX_LINES) return null;
  if (work.some((line) => typeof line !== "string" || line.length > ACT_WORK_LINE_MAX)) return null;
  return { name, image, work: work as string[] };
}

const ACT_ATTEMPT_ID = /^[A-Za-z0-9_-]{6,64}$/;

/** The browser's signing attempt (order.actSignatureAttempt): never stored as the act itself. */
function actSignatureAttemptId(submitted: unknown): string | null {
  if (!isObject(submitted) || !isObject(submitted.actSignatureAttempt)) return null;
  const id = submitted.actSignatureAttempt.attemptId;
  return typeof id === "string" && ACT_ATTEMPT_ID.test(id) ? id : null;
}

/**
 * The employee's own active installer cards: the cards the server directory resolves for
 * this employee (as GET does), whose saved role is «installer» and which are not switched off.
 * A surveyor card of the same employee, or a shared legacy id, does not sign.
 */
function activeInstallerCardIds(payload: JsonObject, signerIds: Set<string>) {
  const users = Array.isArray(payload.users) ? payload.users : [];
  return new Set(users
    .filter((user) => isObject(user) && signerIds.has(String(user.id || "")) && user.role === "installer" && user.active !== false)
    .map((user) => String((user as JsonObject).id)));
}

/**
 * Accepts the act signature only from an installer whose own active installer card is on
 * the saved crew of a project whose installation is done and not signed yet. Returns the
 * signing installer's card id when accepted.
 */
function mergeFieldActSignature(
  currentOrder: JsonObject,
  submitted: JsonObject,
  next: JsonObject,
  roles: readonly string[],
  installerCardIds: Set<string>,
  now: string,
): string | null {
  if (!roles.includes(ROLE_CODES.INSTALLER)) return null;
  if (String(currentOrder.status || "") !== "installation_done") return null;
  if (currentOrder.actSignature) return null;
  const attemptId = actSignatureAttemptId(submitted);
  if (!attemptId) return null;
  const savedCrew = Array.isArray(currentOrder.installerIds) ? currentOrder.installerIds.map(String) : [];
  const actor = savedCrew.find((id) => installerCardIds.has(id));
  if (!actor) return null;
  const signature = validActSignature(submitted.actSignatureAttempt);
  if (!signature) return null;
  next.actSignature = { ...signature, attemptId, signedAt: now, collectedBy: actor };
  next.actSignedAt = now;
  next.status = "act_signed";
  return actor;
}

export type FieldActSignatureResult = {
  id: string;
  attemptId: string;
  accepted: boolean;
  reason?: "already_signed" | "not_assigned" | "not_ready" | "refused";
  actSignature?: unknown;
  actSignedAt?: unknown;
  status?: unknown;
};

/**
 * P0, 2026-12-06: the server's explicit answer to each signing attempt in a field save,
 * per project and attempt id. The saved act is returned only for a project the employee
 * still sees; a retried attempt that the server already took is answered «accepted».
 */
export function fieldActSignatureResults(
  submittedPayload: unknown,
  savedPayload: JsonObject,
  visibleOrderIds: Set<string>,
): FieldActSignatureResult[] {
  const submittedOrders = isObject(submittedPayload) && Array.isArray(submittedPayload.orders) ? submittedPayload.orders : [];
  const savedOrders = (Array.isArray(savedPayload.orders) ? savedPayload.orders : []).filter(isObject);
  const results: FieldActSignatureResult[] = [];
  for (const submitted of submittedOrders) {
    const attemptId = actSignatureAttemptId(submitted);
    if (!attemptId) continue;
    const id = String((submitted as JsonObject).id || "");
    const saved = savedOrders.find((order) => String(order.id || "") === id);
    if (!saved || !visibleOrderIds.has(id)) {
      results.push({ id, attemptId, accepted: false, reason: "not_assigned" });
      continue;
    }
    const signature = isObject(saved.actSignature) ? saved.actSignature : null;
    const own = { actSignature: signature ? clone(signature) : null, actSignedAt: saved.actSignedAt ?? null, status: saved.status };
    if (signature && signature.attemptId === attemptId) results.push({ id, attemptId, accepted: true, ...own });
    else if (signature) results.push({ id, attemptId, accepted: false, reason: "already_signed", ...own });
    else results.push({ id, attemptId, accepted: false, reason: String(saved.status || "") === "installation_done" ? "refused" : "not_ready", status: saved.status });
  }
  return results;
}

function ownerTaskRecipient(payload: JsonObject, id: string) {
  const user = (Array.isArray(payload.users) ? payload.users : []).find((candidate) => isObject(candidate) && String(candidate.id || "") === id);
  return isObject(user) && (user.role === "owner" || user.role === "manager");
}

const MEASURE_VISIT_EVENT_KEYS = new Set(["measure_en_route", "measure_visit_started", "measure_visit_finished"]);

/** Keep the first real field stamps when a phone retries or saves a stale copy.
 * A surveyor can clock only their own assigned, scheduled measurement. Checkout
 * does not complete the project or assert that a measurement has been submitted. */
function mergeFieldMeasureVisit(current: JsonObject, submitted: unknown, roles: readonly string[], ids: Set<string>, events: JsonObject[]) {
  const saved = isObject(current.measureVisit) ? clone(current.measureVisit) : null;
  const actor = String(current.measurerId || "");
  if (!roles.includes(ROLE_CODES.CONSULTANT) || !ids.has(actor) ||
      current.status !== "measurement_scheduled" || !isObject(submitted)) return saved;
  const visit: JsonObject = saved ?? {};
  const stamp = (value: unknown) => {
    const ms = typeof value === "string" ? Date.parse(value) : NaN;
    const created = Date.parse(String(current.createdAt || ""));
    return Number.isFinite(ms) && ms <= Date.now() + 5 * 60_000 &&
      (!Number.isFinite(created) || ms >= created) ? ms : null;
  };
  const append = (key: string, at: number, note: string) => {
    events.push({ key, at: new Date(at).toISOString(), by: actor, note });
  };
  const depart = stamp(submitted.enRouteAt);
  const start = stamp(submitted.startedAt);
  if (!visit.enRouteAt && !visit.startedAt && depart !== null && submitted.enRouteBy === actor &&
      (start === null || depart <= start)) {
    visit.enRouteAt = new Date(depart).toISOString();
    visit.enRouteBy = actor;
    append("measure_en_route", depart, "Замерщик выехал к клиенту");
  }
  const departedAt = stamp(visit.enRouteAt);
  if (!visit.startedAt && start !== null && submitted.startedBy === actor && (departedAt === null || start >= departedAt)) {
    visit.startedAt = new Date(start).toISOString();
    visit.startedBy = actor;
    const scheduled = Date.parse(String(current.measurementAt || ""));
    const until = Date.parse(String(current.measurementWindowEndAt || ""));
    const end = Number.isFinite(until) && until > scheduled ? until : scheduled;
    visit.lateMinutes = Number.isFinite(end) && start >= end + 60000 ? Math.max(1, Math.round((start - end) / 60000)) : 0;
    visit.finishedAt = null;
    visit.minutes = null;
    append("measure_visit_started", start, "Замерщик на объекте");
  }
  const began = stamp(visit.startedAt);
  const finish = stamp(submitted.finishedAt);
  // Finishing someone else's visit, or submitting a finish based on a different
  // (stale) start, is not allowed from a field account.
  if (!visit.finishedAt && began !== null && finish !== null && finish >= began &&
      visit.startedBy === actor && submitted.finishedBy === actor && start === began) {
    visit.finishedAt = new Date(finish).toISOString();
    visit.finishedBy = actor;
    visit.minutes = Math.round((finish - began) / 60000);
    append("measure_visit_finished", finish, "Выезд закончен · время на объекте " + visit.minutes + " мин");
  }
  return Object.keys(visit).length ? visit : null;
}

export function mergeFieldWorkspace(
  currentPayload: JsonObject,
  submittedPayload: JsonObject,
  roles: readonly string[],
  legacyUserIds: readonly string[],
  options: { actSignerLegacyIds?: readonly string[] } = {},
) {
  const identityIds = fieldIdentityIds(currentPayload, roles, legacyUserIds);
  // The act is signed only through the employee's own active installer cards, resolved by
  // the server directory like GET does (P0 review #2).
  const installerCardIds = activeInstallerCardIds(currentPayload,
    fieldIdentityIds(currentPayload, roles, options.actSignerLegacyIds ?? legacyUserIds));
  const currentOrders = (Array.isArray(currentPayload.orders) ? currentPayload.orders : []).filter(isObject);
  const submittedOrders = new Map(
    (Array.isArray(submittedPayload.orders) ? submittedPayload.orders : [])
      .filter(isObject)
      .map((order) => [String(order.id || ""), order]),
  );
  const allowedStatuses = allowedFieldStatuses(roles);
  const assignedOrders = currentOrders.filter((order) => orderAssignedTo(order, identityIds, roles));
  const orderIds = new Set(assignedOrders.map((order) => String(order.id || "")));
  const clientIds = new Set(assignedOrders.map((order) => String(order.clientId || "")).filter(Boolean));

  const mergedOrders = currentOrders.map((currentOrder) => {
    if (!orderAssignedTo(currentOrder, identityIds, roles)) return currentOrder;
    const submitted = submittedOrders.get(String(currentOrder.id || ""));
    if (!submitted) return currentOrder;

    const next = clone(currentOrder);
    const serviceEvents: JsonObject[] = [];
    const visitEvents: JsonObject[] = [];
    const measureVisit = mergeFieldMeasureVisit(currentOrder, submitted.measureVisit, roles, identityIds, visitEvents);
    if (measureVisit) next.measureVisit = measureVisit;
    for (const key of MUTABLE_ORDER_FIELDS) {
      if (!(key in submitted)) continue;
      if (key === "productionStages") {
        next.productionStages = mergeFieldProductionStages(currentOrder, submitted.productionStages, identityIds);
        continue;
      }
      if (key === "status") {
        const status = String(submitted.status || "");
        if (allowedStatuses.has(status)) next.status = status;
        continue;
      }
      if (key === "serviceProgress") {
        next.serviceProgress = mergeFieldServiceProgress(currentOrder, submitted.serviceProgress, identityIds, serviceEvents);
        continue;
      }
      if (key === "complaints") {
        next.complaints = mergeFieldClaims(currentOrder, submitted.complaints, identityIds);
        continue;
      }
      if (key === "installerWindowChecks") {
        const currentChecks = isObject(currentOrder.installerWindowChecks) ? currentOrder.installerWindowChecks : {};
        const submittedChecks = isObject(submitted.installerWindowChecks) ? submitted.installerWindowChecks : {};
        const mergedChecks: JsonObject = { ...clone(currentChecks) };
        for (const id of identityIds) {
          if (isObject(submittedChecks[id])) mergedChecks[id] = clone(submittedChecks[id]);
        }
        next.installerWindowChecks = mergedChecks;
        continue;
      }
      if (key === "timeline") {
        const currentTimeline = Array.isArray(currentOrder.timeline) ? currentOrder.timeline : [];
        const submittedTimeline = redactFinancialData(submitted.timeline, "timeline");
        const protectedEvents = currentTimeline.filter(
          (event) => isObject(event) && FINANCIAL_TIMELINE_KEYS.has(String(event.key || "")),
        );
        // Staff notes stay as the office saved them. A field save cannot add, edit or archive them.
        const keptNotes = currentTimeline.filter((event) => isObject(event) && String(event.key || "") === "notes");
        const submittedWithoutNotes = (Array.isArray(submittedTimeline) ? submittedTimeline : []).filter(
          (event) => !(isObject(event) && String(event.key || "") === "notes"),
        );
        next.timeline = [
          ...submittedWithoutNotes,
          ...clone(keptNotes),
          ...clone(protectedEvents),
        ].sort((a, b) =>
          String(isObject(a) ? a.at || "" : "").localeCompare(String(isObject(b) ? b.at || "" : "")),
        );
        continue;
      }
      next[key] = mergeOperationalValue(currentOrder[key], submitted[key]);
    }
    // The work of a done service is not changed from the field: only a
    // manager reopens it. Restore only completed-service windows so legitimate
    // edits to other, unfinished services survive a stale field save.
    if (!CLOSED_STATUSES.has(String(currentOrder.status)) && isObject(currentOrder.serviceProgress)) {
      const savedProgress = currentOrder.serviceProgress;
      const touched = serviceGroupIds(currentOrder).some((id) =>
        isObject(savedProgress[id]) && savedProgress[id].status === "done" && serviceGroupScope(currentOrder, id) !== serviceGroupScope(next, id));
      if (touched) restoreCompletedServiceMeasurements(currentOrder, next);
    }
    // A closed project is reopened by a manager, not by a field save from a
    // browser that has not seen it close.
    if (CLOSED_STATUSES.has(String(currentOrder.status)) && !CLOSED_STATUSES.has(String(next.status))) next.status = currentOrder.status;
    // The service marks in the history, and the project steps they make, come
    // from the accepted marks, named and dated here; the browser's own copies
    // of them are not taken, and a browser that has not seen them keeps them.
    // The act signature records (act_signature, act_signed) are the server's too.
    const serverEvent = (event: unknown) =>
      isObject(event) && (SERVICE_TIMELINE_KEYS.has(String(event.key || "")) || event.source === "services"
        || ACT_SIGNATURE_EVENT_KEYS.has(String(event.key || "")) || MEASURE_VISIT_EVENT_KEYS.has(String(event.key || "")));
    const timeline: unknown[] = [
      ...(Array.isArray(next.timeline) ? next.timeline : []).filter((event) => !serverEvent(event)),
      ...clone((Array.isArray(currentOrder.timeline) ? currentOrder.timeline : []).filter(serverEvent)),
      ...serviceEvents.map((event) => ({ ...event, note: serviceGroupName(next, String(event.serviceId), currentPayload) })),
      ...visitEvents,
    ].sort((a, b) => String(isObject(a) ? a.at || "" : "").localeCompare(String(isObject(b) ? b.at || "" : "")));
    next.timeline = timeline;
    // The project follows its services, whatever the browser sent: the last
    // service done closes it, a service begun keeps it under way.
    // Only the project's current services date it (a service that left keeps
    // its mark until the server drops it).
    const services = new Set(serviceGroupIds(next));
    const currentProgress = Object.entries(isObject(next.serviceProgress) ? next.serviceProgress : {})
      .filter(([id, entry]) => services.has(id) && isObject(entry))
      .map(([, entry]) => entry as JsonObject);
    if (projectServicesFinished(next, currentPayload)) {
      const last = [...currentProgress]
        .sort((a, b) => String(a.doneAt || "").localeCompare(String(b.doneAt || "")))
        .pop();
      next.status = "installation_done";
      timeline.push({ at: last?.doneAt, key: "installation_done", by: last?.doneBy, note: "Все услуги выполнены", source: "services" });
    } else if (projectServicesStarted(next)) {
      // A stale save of a project already under way only keeps its status.
      const restarted = currentOrder.status !== "installation_in_progress";
      next.status = "installation_in_progress";
      if (restarted) timeline.push({ at: new Date().toISOString(), key: "installation_in_progress", by: serviceEvents[0]?.by ?? [...identityIds][0], source: "services" });
    }
    // The installer's act signature: accepted once, stamped here (see mergeFieldActSignature).
    const signedAt = new Date().toISOString();
    const signer = mergeFieldActSignature(currentOrder, submitted, next, roles, installerCardIds, signedAt);
    if (signer) {
      const signature = next.actSignature as JsonObject;
      timeline.push({ at: signedAt, key: "act_signature", by: signer, note: `Акт подписан клиентом: ${String(signature.name)}` });
      timeline.push({ at: signedAt, key: "act_signed", by: signer });
    }
    // A signed act stays signed: a stale or repeated field save keeps the first signature,
    // its date and a status of «Акт подписан» or later.
    if (currentOrder.actSignature) next.actSignature = clone(currentOrder.actSignature);
    else if (!signer) delete next.actSignature;
    if (currentOrder.actSignedAt) next.actSignedAt = currentOrder.actSignedAt;
    else if (!signer) delete next.actSignedAt;
    if (POST_ACT_STATUSES.has(String(currentOrder.status)) && !POST_ACT_STATUSES.has(String(next.status))) next.status = currentOrder.status;
    // «act_signed» stays a server step: a field browser cannot set it without an accepted signature.
    if (String(next.status) === "act_signed" && !signer && String(currentOrder.status) !== "act_signed") next.status = currentOrder.status;
    // A field close is announced, and its film written off, by the
    // owner/manager CRM that claims this mark (a field CRM cannot send staff
    // notices or change stock).
    if (CLOSED_STATUSES.has(String(next.status)) && !CLOSED_STATUSES.has(String(currentOrder.status))) next.servicesClosedNotice = "pending";
    // Closing through the services: the completion date is the last service's
    // server-stamped time, not a submitted one.
    if (CLOSED_STATUSES.has(String(next.status)) && !CLOSED_STATUSES.has(String(currentOrder.status))) {
      const doneTimes = currentProgress
        .map((entry) => String(entry.doneAt || ""))
        .filter(Boolean)
        .sort();
      if (doneTimes.length) next.installationDoneAt = doneTimes[doneTimes.length - 1];
    }
    return next;
  });

  const currentTasks = (Array.isArray(currentPayload.tasks) ? currentPayload.tasks : []).filter(isObject);
  const submittedTasks = new Map(
    (Array.isArray(submittedPayload.tasks) ? submittedPayload.tasks : [])
      .filter(isObject)
      .map((task) => [String(task.id || ""), task]),
  );
  const taskAssigned = (task: JsonObject) => {
    const teamIds = Array.isArray(task.teamIds) ? task.teamIds.map(String) : [];
    return (
      identityIds.has(String(task.responsibleId || "")) ||
      teamIds.some((id) => identityIds.has(id)) ||
      orderIds.has(String(task.orderId || "")) ||
      clientIds.has(String(task.clientId || ""))
    );
  };
  const mergedTasks = currentTasks.flatMap((currentTask) => {
    if (!taskAssigned(currentTask)) return [currentTask];
    const submitted = submittedTasks.get(String(currentTask.id || ""));
    if (!submitted) {
      return identityIds.has(String(currentTask.createdBy || "")) ? [] : [currentTask];
    }
    const next = clone(currentTask);
    if (submitted.status === "open" || submitted.status === "done") next.status = submitted.status;
    if ("doneAt" in submitted) next.doneAt = submitted.doneAt;
    if (typeof submitted.notes === "string") next.notes = submitted.notes;
    return [next];
  });
  const existingTaskIds = new Set(currentTasks.map((task) => String(task.id || "")));
  for (const submitted of submittedTasks.values()) {
    if (existingTaskIds.has(String(submitted.id || ""))) continue;
    const teamIds = Array.isArray(submitted.teamIds) ? submitted.teamIds.map(String) : [];
    const responsibleId = String(submitted.responsibleId || "");
    const clientId = String(submitted.clientId || "");
    if (
      !identityIds.has(String(submitted.createdBy || "")) ||
      !(identityIds.has(responsibleId) || ownerTaskRecipient(currentPayload, responsibleId)) ||
      teamIds.some((id) => !identityIds.has(id) && !ownerTaskRecipient(currentPayload, id)) ||
      (clientId && !clientIds.has(clientId))
    ) continue;
    mergedTasks.push(clone(redactFinancialData(submitted)) as JsonObject);
  }

  const submittedUsers = new Map(
    (Array.isArray(submittedPayload.users) ? submittedPayload.users : [])
      .filter(isObject)
      .map((user) => [String(user.id || ""), user]),
  );
  const mergedUsers = (Array.isArray(currentPayload.users) ? currentPayload.users : []).map((user) => {
    if (!isObject(user) || !identityIds.has(String(user.id || ""))) return user;
    const submitted = submittedUsers.get(String(user.id || ""));
    if (!submitted) return user;
    const next = clone(user);
    if (typeof submitted.photo === "string") next.photo = submitted.photo;
    const academyRecord = academyRecordFrom(submitted.academyRecord);
    if (academyRecord) next.academyRecord = academyRecord;
    if (roles.includes(ROLE_CODES.INSTALLER) && isObject(submitted.payoutDetails)) {
      const payout = submitted.payoutDetails;
      const method = String(payout.method || "");
      const zelle = String(payout.zelle || "");
      const account = String(payout.account || "");
      if (method && (zelle || account)) {
        next.payoutDetails = {
          method,
          zelle,
          bankName: String(payout.bankName || ""),
          account,
          routing: String(payout.routing || ""),
          updatedAt: new Date().toISOString(),
        };
        const history = Array.isArray(next.payoutHistory) ? next.payoutHistory.filter(isObject) : [];
        history.push({ at: (next.payoutDetails as JsonObject).updatedAt, method, masked: maskStaffSecret(method === "Zelle" ? zelle : account) });
        next.payoutHistory = history;
      }
    }
    if (Array.isArray(submitted.staffDocuments)) next.staffDocuments = clone(submitted.staffDocuments);
    return next;
  });

  const currentNotes = (Array.isArray(currentPayload.notifications) ? currentPayload.notifications : []).filter(isObject);
  const noteIds = new Set(currentNotes.map((note) => String(note.id || "")));
  const ownerIds = new Set(
    (Array.isArray(currentPayload.users) ? currentPayload.users : [])
      .filter(isObject)
      .filter((user) => user.role === "owner" || user.role === "manager")
      .map((user) => String(user.id || "")),
  );
  const mergedNotes = [...currentNotes];
  for (const note of (Array.isArray(submittedPayload.notifications) ? submittedPayload.notifications : []).filter(isObject)) {
    if (noteIds.has(String(note.id || ""))) continue;
    if (!ownerIds.has(String(note.userId || ""))) continue;
    if (String(note.title || "") !== "Реквизиты обновлены" && String(note.title || "") !== "Проблема на объекте") continue;
    mergedNotes.push(clone(note));
  }

  return { ...clone(currentPayload), users: mergedUsers, orders: mergedOrders, tasks: mergedTasks, notifications: mergedNotes };
}

export function hasFieldWorkspaceRole(roles: readonly string[]) {
  return roles.some((role) => role === ROLE_CODES.CONSULTANT || role === ROLE_CODES.INSTALLER);
}

export function hasUsableFieldIdentity(payload: JsonObject, roles: readonly string[], ids: readonly string[]) {
  return [...fieldIdentityIds(payload, roles, ids)].some((id) => {
    const user = (Array.isArray(payload.users) ? payload.users : []).find(
      (candidate) => isObject(candidate) && String(candidate.id || "") === id,
    );
    return isObject(user) && FIELD_ROLE_NAMES.has(String(user.role || ""));
  });
}
