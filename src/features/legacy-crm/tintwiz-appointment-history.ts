import { isDeepStrictEqual } from "node:util";
import { createHash } from "node:crypto";

type Row = Record<string, unknown>;
type Kind = "consultation" | "measure" | "install";
type Appointment = {
  eventId: string;
  kind: Kind;
  scheduledAt: string;
  scheduledEnd: string | null;
  sourceAssignee: string;
  sourceLabel: string;
};
type History = {
  sourceCode: string;
  events: Appointment[];
  replacesInstallationAt: string | null;
  reviewedAt: string;
  reviewedBy: string;
  priorReviews?: { reviewedAt:string; reviewedBy:string; eventIds:string[] }[];
};
const rows = (x: unknown): Row[] => Array.isArray(x) ? x.filter((r): r is Row => !!r && typeof r === "object" && !Array.isArray(r)) : [];
const row = (x: unknown): Row => x && typeof x === "object" && !Array.isArray(x) ? x as Row : {};
const str = (x: unknown) => typeof x === "string" ? x.trim() : "";
const short = (x: unknown) => str(x).replace(/[<>\r\n\x00-\x1f]/g, " ").slice(0, 120);
const dayParts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" });
const day = (s: string) => { const d = new Date(s); if (!Number.isFinite(d.getTime())) return ""; const p = dayParts.formatToParts(d); return ["year", "month", "day"].map(k => p.find(x => x.type === k)?.value).join("-"); };
const zoneTime = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
function canonicalPacificInstant(value: unknown, now: Date) {
  const s = str(value);
  // Require the recorded Pacific wall clock and offset. No invented midnight/09:00 and no guessing a zone.
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00-0[78]:00$/.test(s)) return null;
  const date = new Date(s);
  if (!Number.isFinite(date.getTime()) || date >= now) return null;
  const p = zoneTime.formatToParts(date);
  const get = (k: string) => p.find(x => x.type === k)?.value;
  const local = `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
  return local === s.slice(0, 16) ? date.toISOString() : null;
}

export function planTintWizAppointmentHistory(workspace: Row, raw: unknown, now: Date) {
  const entries = rows(raw);
  if (!Array.isArray(raw) || !entries.length || entries.length !== raw.length || entries.length > 100) return { error: "invalid_rows" as const };
  const active = rows(workspace.orders);
  const archived = rows(workspace.archivedOrders);
  if (!Array.isArray(workspace.orders) || active.length !== workspace.orders.length || (workspace.archivedOrders !== undefined && (!Array.isArray(workspace.archivedOrders) || archived.length !== workspace.archivedOrders.length))) return { error: "invalid_workspace" as const };
  const all = [...active, ...archived];
  const used = new Map<string, string>();
  for (const o of all) for (const e of rows(row(o.tintwizAppointmentHistory).events)) {
    const id = str(e.eventId);
    if (!id || used.has(id)) return { error: "duplicate_existing_event" as const };
    used.set(id, str(o.id));
  }
  const requested = new Set<string>();
  const seen = new Set<string>();
  const changes: { orderId: string; number: string; sourceCode: string; existingPaid: number; events: Appointment[]; replacesInstallationAt: string | null; previous: History | null; unchanged: boolean }[] = [];
  for (const candidate of entries) {
    const orderId = str(candidate.orderId);
    const code = str(candidate.sourceCode);
    const order = active.find(o => o.id === orderId);
    if (!order || requested.has(orderId) || !/^\d{5,16}$/.test(code) || str(order._wizCode) !== code || order._importSource !== "wiz" || !["completed", "review_received"].includes(str(order.status)) || all.filter(o => str(o._wizCode) === code).length !== 1) return { error: "source_mismatch" as const, orderId };
    if (typeof candidate.existingPaid !== "number" || !Number.isFinite(candidate.existingPaid) || Number(order.paid ?? 0) !== candidate.existingPaid) return { error: "paid_changed" as const, orderId };
    if (rows(order.serviceSchedules).length || rows(order.productionStages).some(stage => str(stage.startsAt))) return { error: "existing_service_schedule" as const, orderId };
    requested.add(orderId);
    const requestedEvents = rows(candidate.events);
    if (!Array.isArray(candidate.events) || !requestedEvents.length || requestedEvents.length !== candidate.events.length || requestedEvents.length > 50) return { error: "invalid_events" as const, orderId };
    const events: Appointment[] = [];
    for (const e of requestedEvents) {
      const sourceId = str(e.eventId);
      const eventId = createHash("sha256").update(sourceId).digest("hex");
      const kind = str(e.kind) as Kind;
      const scheduledAt = canonicalPacificInstant(e.scheduledAt, now);
      const scheduledEnd = e.scheduledEnd == null ? null : canonicalPacificInstant(e.scheduledEnd, now);
      if (!/^[a-z0-9]{20,80}$/i.test(sourceId) || seen.has(eventId) || (used.has(eventId) && used.get(eventId) !== orderId) || !["consultation", "measure", "install"].includes(kind) || e.type !== "scheduled" || !scheduledAt || (e.scheduledEnd != null && !scheduledEnd) || (scheduledEnd && scheduledEnd <= scheduledAt)) return { error: "invalid_or_duplicate_event" as const, orderId };
      seen.add(eventId);
      events.push({ eventId, kind, scheduledAt, scheduledEnd, sourceAssignee: short(e.sourceAssignee), sourceLabel: short(e.sourceLabel) });
    }
    events.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt) || a.eventId.localeCompare(b.eventId));
    // A previous primary import may have a different clock, e.g. source 08:00 saved as 08:00Z.
    // Suppress only a specifically reviewed identical legacy value, on the same Pacific date.
    const replacesInstallationAt = str(candidate.replacesInstallationAt) || null;
    const existing = str(order.installationAt);
    if (existing && existing !== replacesInstallationAt) return { error: "existing_installation_needs_review" as const, orderId };
    if (replacesInstallationAt && (!existing || !events.some(e => e.kind === "install" && day(e.scheduledAt) === day(existing)))) return { error: "legacy_date_mismatch" as const, orderId };
    // Existing consultation / measurement fields are not quietly replaced.
    for (const [field, kind] of [["consultationAt", "consultation"], ["measurementAt", "measure"]] as const) {
      if (str(order[field]) && events.some(e => e.kind === kind && e.scheduledAt !== str(order[field]))) return { error: "existing_visit_conflict" as const, orderId };
    }
    const previous = order.tintwizAppointmentHistory == null ? null : order.tintwizAppointmentHistory as History;
    // jsonb reorders keys. A reimport may only append previously missing appointments.
    const proposed = new Map(events.map(e => [e.eventId,e]));
    if (previous && (previous.sourceCode !== code || previous.replacesInstallationAt !== replacesInstallationAt ||
        !Array.isArray(previous.events) || previous.events.some(old => !old || !isDeepStrictEqual(old,proposed.get(old.eventId))))) {
      return { error:"previous_review_conflict" as const, orderId };
    }
    const unchanged = !!previous && previous.events.length === events.length;
    if (!unchanged) {
      const slots = new Set((previous?.events ?? []).map(e=>e.kind+"|"+e.scheduledAt));
      for (const e of events) {
        if (used.has(e.eventId)) continue;
        const slot = e.kind+"|"+e.scheduledAt;
        if (slots.has(slot)) return { error:"invalid_or_duplicate_event" as const, orderId };
        slots.add(slot);
      }
    }
    changes.push({ orderId, number: str(order.number), sourceCode: code, existingPaid: Number(order.paid ?? 0), events, replacesInstallationAt, previous, unchanged });
  }
  return { changes };
}

export function tintWizAppointmentPreviewToken(revision: number, plan: { changes: unknown }) {
  return createHash("sha256").update(JSON.stringify([revision, plan.changes])).digest("hex");
}

export function applyTintWizAppointmentHistory(workspace: Row, changes: NonNullable<ReturnType<typeof planTintWizAppointmentHistory>["changes"]>, reviewedAt: string, reviewedBy: string) {
  const next = structuredClone(workspace);
  for (const change of changes) {
    if (change.unchanged) continue;
    const order = rows(next.orders).find(o => o.id === change.orderId)!;
    const prior = change.previous;
    order.tintwizAppointmentHistory = {
      sourceCode: change.sourceCode, events: change.events, replacesInstallationAt: change.replacesInstallationAt, reviewedAt, reviewedBy,
      ...(prior ? { priorReviews:[...(prior.priorReviews ?? []), {
        reviewedAt:prior.reviewedAt, reviewedBy:prior.reviewedBy, eventIds:prior.events.map(e=>e.eventId),
      }] } : {}),
    } satisfies History;
  }
  return next;
}

/** Ordinary workspace saves must preserve the reviewed appointment facts from the dedicated owner import. */
export function protectTintWizAppointmentHistory(current: Row, next: Row) {
  const old = new Map([...rows(current.orders), ...rows(current.archivedOrders)].map(o => [o.id, o]));
  for (const order of [...rows(next.orders), ...rows(next.archivedOrders)]) {
    const history = old.get(order.id)?.tintwizAppointmentHistory;
    const actual = old.get(order.id)?.historicalWorkVisits;
    if (actual == null) delete order.historicalWorkVisits; else order.historicalWorkVisits = actual;
    if (history == null) delete order.tintwizAppointmentHistory;
    else order.tintwizAppointmentHistory = history;
  }
}
