// Owner, 2026-12-17 (voice): «Если я, допустим, в ночное время вношу какой-то новый заказ, клиента не нужно
// в это время сразу уведомлять. Мы клиентов должны уведомлять в рабочее время, условно с 8 утра до 6 вечера.»
//
// One rule for every message the CRM sends to a client (SMS, WhatsApp, email, КП link, broadcasts):
// outside the client hours the message waits in the queue and goes at the next start of the window.
// Staff notices are not touched. Pure functions only, so the rule is testable without a database.

export const CLIENT_HOURS_TIME_ZONE = "America/Los_Angeles";

export type ClientHoursSettings = {
  /** Off = send at any hour (the old behaviour). */
  enabled: boolean;
  /** First hour when a client may get a message, Los Angeles time (0–23). */
  startHour: number;
  /** Hour when sending stops, Los Angeles time (1–24, after startHour). */
  endHour: number;
  /** Saturday and Sunday are sending days too (same hours). */
  weekends: boolean;
};

// Owner, 2026-12-17: weekends only for projects where weekend work was agreed with the client.
// `weekends: true` means every client gets messages on Saturday and Sunday too.
export const DEFAULT_CLIENT_HOURS: ClientHoursSettings = { enabled: true, startHour: 8, endHour: 18, weekends: false };

/** A client who wrote to us within this many minutes is in a live conversation: replies go at once. */
export const LIVE_CONVERSATION_MINUTES = 60;

type Row = Record<string, unknown>;

function hourValue(value: unknown, min: number, max: number) {
  const number = typeof value === "string" && value.trim() ? Number(value) : value;
  if (typeof number !== "number" || !Number.isInteger(number)) return null;
  return number >= min && number <= max ? number : null;
}

export function normalizeClientHoursSettings(raw: unknown): ClientHoursSettings {
  const row = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Row) : {};
  const startHour = hourValue(row.startHour, 0, 23) ?? DEFAULT_CLIENT_HOURS.startHour;
  const endHour = hourValue(row.endHour, 1, 24) ?? DEFAULT_CLIENT_HOURS.endHour;
  const valid = endHour > startHour;
  return {
    enabled: row.enabled !== false,
    startHour: valid ? startHour : DEFAULT_CLIENT_HOURS.startHour,
    endHour: valid ? endHour : DEFAULT_CLIENT_HOURS.endHour,
    weekends: row.weekends === true,
  };
}

/** Wall clock in Los Angeles. weekday: 0 = Sunday … 6 = Saturday. */
export function laWallClock(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: CLIENT_HOURS_TIME_ZONE,
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? "0");
  const y = get("year");
  const m = get("month");
  const d = get("day");
  return { y, m, d, hour: get("hour"), minute: get("minute"), weekday: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}

/** The instant of a Los Angeles wall-clock time (daylight saving included). */
export function laInstant(y: number, m: number, d: number, hour: number, minute = 0) {
  const asUtc = Date.UTC(y, m - 1, d, hour, minute);
  let guess = asUtc;
  for (let pass = 0; pass < 3; pass++) {
    const wall = laWallClock(new Date(guess));
    const shownAsUtc = Date.UTC(wall.y, wall.m - 1, wall.d, wall.hour, wall.minute);
    guess = asUtc - (shownAsUtc - guess);
  }
  return new Date(guess);
}

function isSendingDay(weekday: number, settings: ClientHoursSettings) {
  return settings.weekends || (weekday !== 0 && weekday !== 6);
}

/** True when a client may get a message right now. */
export function isClientSendWindow(now: Date, raw: Partial<ClientHoursSettings> | ClientHoursSettings = DEFAULT_CLIENT_HOURS) {
  const settings = normalizeClientHoursSettings(raw);
  if (!settings.enabled) return true;
  const wall = laWallClock(now);
  if (!isSendingDay(wall.weekday, settings)) return false;
  return wall.hour >= settings.startHour && wall.hour < settings.endHour;
}

/** When a message written now may go to the client: now inside the window, else the next window start. */
export function nextClientSendAt(now: Date, raw: Partial<ClientHoursSettings> | ClientHoursSettings = DEFAULT_CLIENT_HOURS) {
  const settings = normalizeClientHoursSettings(raw);
  if (isClientSendWindow(now, settings)) return now;
  const wall = laWallClock(now);
  let day = Date.UTC(wall.y, wall.m - 1, wall.d);
  if (wall.hour >= settings.startHour) day += 24 * 3600 * 1000;
  for (let step = 0; step < 7; step++) {
    const date = new Date(day);
    if (isSendingDay(date.getUTCDay(), settings)) {
      return laInstant(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), settings.startHour, 0);
    }
    day += 24 * 3600 * 1000;
  }
  return now;
}

const WEEKDAY_RU = ["в воскресенье", "в понедельник", "во вторник", "в среду", "в четверг", "в пятницу", "в субботу"];

/** «сегодня в 8:00», «завтра в 8:00», «в понедельник в 8:00» — for the manager, in Los Angeles time. */
export function clientSendAtLabel(sendAt: Date, now = new Date()) {
  const target = laWallClock(sendAt);
  const today = laWallClock(now);
  const time = `${target.hour}:${String(target.minute).padStart(2, "0")}`;
  const days = Math.round((Date.UTC(target.y, target.m - 1, target.d) - Date.UTC(today.y, today.m - 1, today.d)) / 86_400_000);
  if (days <= 0) return `сегодня в ${time}`;
  if (days === 1) return `завтра в ${time}`;
  return `${WEEKDAY_RU[target.weekday]} в ${time}`;
}

export type QueuedChatRow = {
  client_message_queue_id: string;
  channel: string;
  to_address: string;
  body: string;
  status: string;
  send_after: Date;
  last_error: string | null;
  legacy_order_id: string | null;
  legacy_client_id: string | null;
  actor_user_id: string | null;
  created_at: Date;
};

/** A queued SMS or WhatsApp in the shape of the CRM dialog's messages. It is never shown as sent. */
export function queuedChatMessage(row: QueuedChatRow, now = new Date()) {
  const failed = row.status === "failed";
  return {
    id: `queue_${row.client_message_queue_id}`,
    at: row.created_at.toISOString(),
    by: row.actor_user_id,
    orderId: row.legacy_order_id,
    clientId: row.legacy_client_id,
    channel: row.channel === "whatsapp" ? ("whatsapp" as const) : ("sms" as const),
    direction: "out" as const,
    status: failed ? ("failed" as const) : ("scheduled" as const),
    body: row.body,
    detail: failed ? row.last_error ?? "" : "",
    sendAt: row.send_after.toISOString(),
    sendAtLabel: failed ? null : clientSendAtLabel(row.send_after, now),
    media: [],
    meta: { to: row.to_address },
  };
}

/** The client wrote to us recently, so an answer now is a reply in a conversation, not a cold notice. */
export function isLiveConversation(lastInboundAt: Date | null | undefined, now = new Date()) {
  if (!lastInboundAt) return false;
  const age = now.getTime() - lastInboundAt.getTime();
  return age >= 0 && age <= LIVE_CONVERSATION_MINUTES * 60 * 1000;
}

/** Last 10 digits: «+1 (424) 325-0512», «4243250512» and «+14243250512» compare equal. */
export function phoneKey(value: unknown) {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : "";
}

export function emailKey(value: unknown) {
  const email = String(value ?? "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
}

export type StaffContacts = { phones: Set<string>; emails: Set<string> };

/** Phones and emails of the team in the working CRM (Настройки → Команда). */
export function staffContactsFromWorkspace(payload: unknown, extraEmails: string[] = []): StaffContacts {
  const phones = new Set<string>();
  const emails = new Set<string>();
  const row = payload && typeof payload === "object" && !Array.isArray(payload) ? (payload as Row) : {};
  const users = Array.isArray(row.users) ? row.users : [];
  for (const user of users) {
    if (!user || typeof user !== "object") continue;
    const person = user as Row;
    for (const key of ["phone", "smsPhone", "notifyPhone"]) {
      const phone = phoneKey(person[key]);
      if (phone) phones.add(phone);
    }
    for (const key of ["email", "login"]) {
      const email = emailKey(person[key]);
      if (email) emails.add(email);
    }
  }
  for (const email of extraEmails) {
    const key = emailKey(email);
    if (key) emails.add(key);
  }
  return { phones, emails };
}

/** Phones and emails of the clients in the working CRM, to tell a client from a supplier in the company mailbox. */
export function clientContactsFromWorkspace(payload: unknown): StaffContacts {
  const phones = new Set<string>();
  const emails = new Set<string>();
  const row = payload && typeof payload === "object" && !Array.isArray(payload) ? (payload as Row) : {};
  const clients = Array.isArray(row.clients) ? row.clients : [];
  for (const client of clients) {
    if (!client || typeof client !== "object") continue;
    const person = client as Row;
    for (const key of ["phone", "whatsappPhone", "phone2"]) {
      const phone = phoneKey(person[key]);
      if (phone) phones.add(phone);
    }
    for (const key of ["email", "email2"]) {
      const email = emailKey(person[key]);
      if (email) emails.add(email);
    }
  }
  return { phones, emails };
}

export function isStaffRecipient(to: { phone?: unknown; email?: unknown }, staff: StaffContacts) {
  const phone = phoneKey(to.phone);
  if (phone && staff.phones.has(phone)) return true;
  const email = emailKey(to.email);
  return Boolean(email && staff.emails.has(email));
}

/** Same hours on Saturday and Sunday for this message: all clients, or a project whose weekend work was agreed. */
export function withWeekendAgreed(settings: ClientHoursSettings, weekendAgreed: boolean | null | undefined): ClientHoursSettings {
  return weekendAgreed && !settings.weekends ? { ...settings, weekends: true } : settings;
}

const DAY_MS = 24 * 3600 * 1000;

function isLaWeekend(value: unknown) {
  if (typeof value !== "string" && !(value instanceof Date)) return false;
  const date = new Date(value as string);
  if (Number.isNaN(date.getTime())) return false;
  const weekday = laWallClock(date).weekday;
  return weekday === 0 || weekday === 6;
}

/**
 * Owner, 2026-12-17: «если выходные согласовали, то да, если нет, то нет».
 * A project's weekend messages are allowed when the manager ticked «Выходные согласованы»
 * (`weekendAgreed: true`), or, when nobody ticked it either way, when a measure or install of this
 * project is booked on a Saturday or Sunday within the coming week (the client agreed to that visit).
 * `weekendAgreed: false` set by hand always wins.
 */
export function orderWeekendAgreed(payload: unknown, orderId: string | null | undefined, now = new Date()) {
  if (!orderId || !payload || typeof payload !== "object") return false;
  const orders = (payload as { orders?: unknown }).orders;
  if (!Array.isArray(orders)) return false;
  const order = orders.find((row) => row && typeof row === "object" && (row as { id?: unknown }).id === orderId) as Record<string, unknown> | undefined;
  if (!order) return false;
  if (order.weekendAgreed === true) return true;
  if (order.weekendAgreed === false) return false;
  const from = now.getTime() - 2 * DAY_MS;
  const to = now.getTime() + 7 * DAY_MS;
  const plans = Array.isArray(order.serviceSchedules) ? (order.serviceSchedules as Array<Record<string, unknown>>) : [];
  const dates = [order.measurementAt, order.installationAt, ...plans.map((plan) => plan?.installationAt)];
  return dates.some((value) => {
    if (!isLaWeekend(value)) return false;
    const at = new Date(value as string).getTime();
    return at >= from && at <= to;
  });
}

export type ClientSendDecision =
  | { send: "now"; reason: "in_hours" | "hours_off" | "staff" | "live_conversation" }
  | { send: "later"; sendAt: Date };

/** The single decision every client send goes through. */
export function decideClientSend(input: {
  now: Date;
  settings: ClientHoursSettings;
  staff: boolean;
  lastInboundAt?: Date | null;
  /** The project's weekend work was agreed with the client (see orderWeekendAgreed). */
  weekendAgreed?: boolean;
}): ClientSendDecision {
  if (input.staff) return { send: "now", reason: "staff" };
  if (!input.settings.enabled) return { send: "now", reason: "hours_off" };
  const settings = withWeekendAgreed(input.settings, input.weekendAgreed);
  if (isClientSendWindow(input.now, settings)) return { send: "now", reason: "in_hours" };
  if (isLiveConversation(input.lastInboundAt, input.now)) return { send: "now", reason: "live_conversation" };
  return { send: "later", sendAt: nextClientSendAt(input.now, settings) };
}
