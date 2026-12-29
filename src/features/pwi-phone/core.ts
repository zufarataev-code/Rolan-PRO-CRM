/**
 * What PWI Phone may ask this CRM (/phone-crm/v1): who a number belongs to, whether it may be called, and a place
 * for finished calls. Pure parts only: how clients (workspace record) and leads (table) become phone contacts.
 * The answers follow PWI Phone's published CRM contract, which rejects a whole answer for one malformed field.
 */

import { laInstant } from "@/features/client-hours/core";
import { durationLabel, type LeadCallRow } from "@/features/zadarma/lead-calls-core";

type Row = Record<string, unknown>;

export const E164 = /^\+[1-9][0-9]{6,14}$/;

/** (805) 555-0100, 805.555.0100 x12 and 18055550100 → +18055550100; null when it is not a full number. */
export function toE164(value: unknown) {
  const raw = String(value ?? "").trim().replace(/(?:x|ext|доб).*$/i, "");
  const digits = raw.replace(/\D/g, "");
  const number = raw.startsWith("+") ? `+${digits}` : digits.length === 10 ? `+1${digits}` : digits.length === 11 && digits.startsWith("1") ? `+${digits}` : "";
  return E164.test(number) ? number : null;
}

export type PhoneProject = {
  id: string; name: string | null; status: string | null; statusColor: null; statusType: null;
  nextAppointment: string | null; updatedAt: string | null;
};
export type PhoneContact = {
  id: string; name: string; phone: string | null; phones: { number: string }[]; emails: string[]; company: string | null;
  projects: PhoneProject[]; stageState: "none" | "single" | "multiple"; updatedAt: string | null; doNotCall: boolean;
};
export type PhoneLead = {
  lead_id: string; name: string; company_name: string | null; phone: string | null; email: string | null; updated_at: Date;
};

export const PAGE = 100;

// The same words as the project statuses of the working CRM.
const STATUS: Record<string, string> = {
  new: "Новый", consultation_scheduled: "Консультация назначена", measurement_scheduled: "Замер назначен", measurement_done: "Замер выполнен",
  proposal_sent: "КП отправлено", proposal_accepted: "КП принято", installation_scheduled: "Монтаж назначен",
  installation_accepted: "Специалист по установке принял", installation_en_route: "Бригада выехала", installation_in_progress: "Монтаж идёт",
  installation_done: "Монтаж завершён", act_signed: "Акт подписан", payment_received: "Оплата получена", completed: "Завершён", review_received: "Отзыв получен",
};

const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.filter((item): item is Row => Boolean(item) && typeof item === "object") : []);
const text = (value: unknown, max = 160) => String(value ?? "").replace(/[\x00-\x1f\x7f]+/g, " ").trim().slice(0, max);
const iso = (value: unknown) => {
  const date = value instanceof Date ? value : typeof value === "string" && value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toISOString() : null;
};
const numbers = (values: unknown[]) => [...new Set(values.map(toE164).filter((number): number is string => number !== null))];

/**
 * An appointment as an instant. The CRM saves some dates without a time zone («2026-12-28T09:00:00» is Los Angeles
 * time) and some measurements as a day only, written as noon UTC: that hour is not a real one, so it is not told.
 */
function appointment(value: unknown) {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw || raw.endsWith("T12:00:00.000Z")) return null;
  const local = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::\d\d(?:\.\d+)?)?$/.exec(raw);
  if (local) return iso(laInstant(Number(local[1]), Number(local[2]), Number(local[3]), Number(local[4]), Number(local[5])));
  return /T.*(?:Z|[+-]\d\d:?\d\d)$/.test(raw) ? iso(raw) : null;
}

/** Every number of a client card. */
export const clientNumbers = (client: Row) => numbers([client.phone, client.phone2, client.whatsappPhone]);

/** The numbers of cold-call companies marked «Не звонить» in the working CRM. */
export function coldDoNotCall(payload: unknown) {
  const list = rows((payload as Row | null)?.coldProspects).filter((item) => item.doNotCall === true || item.status === "do_not_call");
  return new Set(numbers(list.map((item) => item.phone)));
}

function project(order: Row, now: Date): PhoneProject {
  const plans = rows(order.serviceSchedules).map((plan) => plan.installationAt);
  const next = [order.measurementAt, order.installationAt, ...plans].map(appointment)
    .filter((at): at is string => at !== null && at > now.toISOString()).sort()[0];
  return {
    id: String(order.id), name: text(order.number) || null, status: STATUS[String(order.status)] ?? null, statusColor: null, statusType: null,
    nextAppointment: next ?? null, updatedAt: iso(order.updatedAt) ?? iso(order.createdAt),
  };
}

const usableId = (id: string) => id.trim().length > 0 && id.length <= 120 && !/[\x00-\x1f\x7f]/.test(id);

/** All clients and leads as phone contacts, clients first, then leads from the newest. */
export function buildContacts(payload: unknown, leads: PhoneLead[], doNotCall: ReadonlySet<string>, now = new Date()): PhoneContact[] {
  const orders = new Map<string, Row[]>();
  for (const order of rows((payload as Row | null)?.orders)) {
    const key = String(order.clientId ?? "");
    if (key && usableId(String(order.id ?? ""))) orders.set(key, [...(orders.get(key) ?? []), order]);
  }
  const contact = (id: string, name: unknown, company: unknown, phones: string[], email: unknown[], projects: PhoneProject[], updatedAt: string | null): PhoneContact => ({
    id, name: text(name) || text(company) || phones[0] || "Без имени", phone: phones[0] ?? null, phones: phones.map((number) => ({ number })),
    emails: email.map((item) => text(item, 320)).filter(Boolean), company: text(company) || null, projects,
    stageState: projects.length === 0 ? "none" : projects.length === 1 ? "single" : "multiple", updatedAt, doNotCall: phones.some((number) => doNotCall.has(number)),
  });

  const clients = rows((payload as Row | null)?.clients).filter((client) => usableId(String(client.id ?? ""))).map((client) => {
    const own = (orders.get(String(client.id)) ?? []).map((order) => project(order, now))
      .sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "")).slice(0, 20);
    return contact(`client:${client.id}`, client.name, client.companyName, clientNumbers(client), [client.email, client.email2], own, iso(client.updatedAt) ?? iso(client.createdAt));
  });
  const fromLeads = [...leads].sort((a, b) => b.updated_at.getTime() - a.updated_at.getTime())
    .map((lead) => contact(`lead:${lead.lead_id}`, lead.name, lead.company_name, numbers([lead.phone]), [lead.email], [], iso(lead.updated_at)));
  return [...clients, ...fromLeads];
}

/**
 * The list a person sees, by name. A lead whose number already belongs to a client, or to a newer lead, is the same
 * person asking again: shown once, so a caller does not turn into two people. Old ids still open (contacts/detail).
 */
export function distinctPeople(contacts: PhoneContact[]) {
  const taken = new Set<string>();
  const shown = contacts.filter((item) => {
    if (!item.phone || (item.id.startsWith("lead:") && item.phones.some((phone) => taken.has(phone.number)))) return false;
    for (const phone of item.phones) taken.add(phone.number);
    return true;
  });
  return shown.sort((a, b) => a.name.localeCompare(b.name, "ru") || (a.id < b.id ? -1 : 1));
}

export function searchContacts(contacts: PhoneContact[], query: string) {
  const needle = query.trim().toLowerCase();
  const digits = needle.replace(/\D/g, "");
  if (!needle) return contacts;
  return contacts.filter((item) =>
    [item.name, item.company ?? "", ...item.emails].some((value) => value.toLowerCase().includes(needle)) ||
    (digits.length >= 3 && !/\p{L}/u.test(needle) && item.phones.some((phone) => phone.number.includes(digits))));
}

/** One page after `cursor` (the last contact of the page before); null when the cursor is not ours. */
export function directoryPage(contacts: PhoneContact[], cursor: string | null) {
  let start = 0;
  if (cursor) {
    const id = Buffer.from(cursor, "base64url").toString("utf8");
    start = contacts.findIndex((item) => item.id === id) + 1;
    if (!start) return null;
  }
  const page = contacts.slice(start, start + PAGE);
  const last = page.at(-1);
  return { contacts: page, nextCursor: last && start + PAGE < contacts.length ? Buffer.from(last.id, "utf8").toString("base64url") : null };
}

export function matchNumbers(contacts: PhoneContact[], wanted: string[]) {
  const used = new Map<string, PhoneContact>();
  const matches = wanted.map((number) => {
    const found = contacts.filter((item) => item.phones.some((phone) => phone.number === number));
    // PWI Phone accepts 200 contacts in one answer; what does not fit is said to be unknown, never "nobody".
    if (used.size + found.length > 200) return { number, contactIDs: [], state: "unknown" as const };
    for (const item of found) used.set(item.id, item);
    return { number, contactIDs: found.map((item) => item.id), state: found.length === 0 ? "none" as const : found.length === 1 ? "single" as const : "multiple" as const };
  });
  return { contacts: [...used.values()], matches };
}

export type PwiCallInput = {
  providerCallId: string; contactId: string | null; direction: "INBOUND" | "OUTBOUND" | null; fromPhone: string | null; toPhone: string | null;
  startedAt: string | null; endedAt: string | null; durationSeconds: number | null; status: "COMPLETED" | "FAILED" | "NO_ANSWER";
};

const isText = (value: unknown, max: number): value is string => typeof value === "string" && value.trim().length > 0 && value.length <= max && !/[\x00-\x1f\x7f]/.test(value);
const optional = (value: unknown, valid: (item: unknown) => boolean) => value === null || valid(value);
const isPhone = (value: unknown) => typeof value === "string" && E164.test(value);
const isTime = (value: unknown) => typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.test(value) && iso(value) !== null;

/** The request envelope, or null when it is not one PWI Phone sends for this operation. */
export function readRequest(operation: string, body: unknown): { organizationId: string; input: Row } | null {
  const { version, actor, input } = (body ?? {}) as { version?: unknown; actor?: Row; input?: Row };
  const kind = operation === "policy/check" ? "policy" : operation === "calls/upsert" ? "service" : "staff";
  if (version !== 1 || !actor || typeof actor !== "object" || !input || typeof input !== "object" || Array.isArray(input)) return null;
  if (actor.kind !== kind || !isText(actor.organizationId, 140)) return null;
  const query = (value: unknown) => typeof value === "string" && value.length <= 160;
  const valid: Record<string, () => boolean> = {
    "policy/check": () => isPhone(input.number),
    "contacts/search": () => query(input.query),
    "contacts/directory": () => (input.query === undefined || query(input.query)) && (input.cursor == null || (typeof input.cursor === "string" && input.cursor.length <= 4096)),
    "contacts/detail": () => isText(input.contactID, 140) && (input.projectID == null || isText(input.projectID, 140)),
    "contacts/batch": () => Array.isArray(input.numbers) && input.numbers.length >= 1 && input.numbers.length <= 50 && input.numbers.every(isPhone),
    "contacts/link": () => isText(input.contactID, 140),
    "calls/upsert": () => isText(input.providerCallId, 140) && optional(input.contactId, (value) => isText(value, 140)) &&
      optional(input.direction, (value) => value === "INBOUND" || value === "OUTBOUND") && optional(input.fromPhone, isPhone) && optional(input.toPhone, isPhone) &&
      optional(input.startedAt, isTime) && optional(input.endedAt, isTime) && optional(input.durationSeconds, (value) => Number.isInteger(value) && Number(value) >= 0 && Number(value) < 2 ** 31) &&
      ["COMPLETED", "FAILED", "NO_ANSWER"].includes(String(input.status)),
  };
  return Object.hasOwn(valid, operation) && valid[operation]() ? { organizationId: actor.organizationId, input } : null;
}

export type PwiCallRecord = { call_id: string; direction: string | null; status: string; duration_seconds: number | null; started_at: Date | null; created_at: Date };

/** PWI Phone calls as rows of the card's call history, next to the Zadarma ones. */
export function pwiCallRows(calls: PwiCallRecord[]): LeadCallRow[] {
  return calls.map((call) => {
    const inbound = call.direction === "INBOUND";
    const seconds = call.duration_seconds ?? 0;
    const missed = inbound ? "Пропущенный" : "Не ответил";
    return {
      id: `pwi-${call.call_id}`, at: (call.started_at ?? call.created_at).toISOString(), who: "PWI Phone", direction: inbound ? "incoming" : "outgoing",
      result: call.status === "COMPLETED" ? (seconds > 0 ? `Разговор ${durationLabel(seconds)}` : "Ответил") : call.status === "NO_ANSWER" ? missed : "Не дозвонились",
      durationSeconds: seconds, recorded: false, pbxCallId: "", source: "pwi_phone",
    };
  });
}
