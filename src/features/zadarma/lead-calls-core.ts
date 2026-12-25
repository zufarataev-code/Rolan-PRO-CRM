/**
 * «Позвонить» in a lead card (Owner, 2026-12-17): the manager taps the button on the phone or the computer,
 * the call goes at once, and the CRM keeps the call in the lead card. These are the pure parts: which Zadarma
 * extension a CRM user dials from, how a Zadarma call is matched to a lead and how it reads in the card.
 */

type Row = Record<string, unknown>;

/** Last ten digits of a phone: (805) 555-0100, +1 805 555 0100 and 18055550100 are one number. */
export function phoneKey(value: unknown) {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

/**
 * A US number Zadarma can call back: ten digits, or eleven starting with 1. Anything else (a foreign number,
 * an extension after the number) is "" — the device dials the stored number as it is.
 */
export function usPhoneDigits(value: unknown) {
  const digits = String(value ?? "").replace(/\D/g, "");
  if (digits.length === 10) return digits;
  if (digits.length === 11 && digits.startsWith("1")) return digits.slice(1);
  return "";
}

function workspaceUsers(payload: unknown): Row[] {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return [];
  const users = (payload as Row).users;
  return Array.isArray(users) ? users.filter((user): user is Row => Boolean(user) && typeof user === "object") : [];
}

function extensionOf(user: Row) {
  const value = String(user.zadarmaExtension ?? "").replace(/\D/g, "");
  return /^\d{3}$/.test(value) ? value : "";
}

/**
 * The internal Zadarma number of a CRM user, as the owner pinned it in Настройки → Интеграции → Zadarma
 * («Закрепить внутренний номер за сотрудником»). The workspace keeps CRM users under their legacy ids.
 */
export function extensionForUser(payload: unknown, legacyUserIds: readonly string[]) {
  const ids = new Set(legacyUserIds.filter(Boolean));
  const user = workspaceUsers(payload).find((item) => ids.has(String(item.id ?? "")) && extensionOf(item));
  return user ? extensionOf(user) : "";
}

/** Internal number → the employee's name, so the call history says who talked to the client. */
export function extensionNames(payload: unknown) {
  const names = new Map<string, string>();
  for (const user of workspaceUsers(payload)) {
    const extension = extensionOf(user);
    const name = String(user.name ?? "").trim();
    if (extension && name && !names.has(extension)) names.set(extension, name);
  }
  return names;
}

export type LeadCallStart = { mode: "callback"; extension: string; message: string } | { mode: "dial"; phone: string; message: string };

/**
 * How the call goes. With Zadarma keys on the server and the manager's internal number pinned, Zadarma first
 * rings the manager's Zadarma app (phone or computer), then the client, and records the call. Otherwise the
 * device dials the number itself (tel:), and the manager marks the outcome by hand.
 */
export function chooseLeadCallMode(input: { zadarmaReady: boolean; extension: string; phone: string }): "callback" | "dial" {
  return input.zadarmaReady && /^\d{3}$/.test(input.extension) && usPhoneDigits(input.phone) ? "callback" : "dial";
}

export const DIAL_REASON = {
  no_keys: "Zadarma на сервере не подключена — звонок пойдёт с вашего телефона, отметьте итог вручную.",
  no_extension: "За вами не закреплён внутренний номер Zadarma — звонок пойдёт с вашего телефона, отметьте итог вручную.",
  bad_phone: "Номер клиента не похож на американский — звонок пойдёт с вашего телефона.",
  failed: "Zadarma не приняла звонок — звонок пойдёт с вашего телефона, отметьте итог вручную.",
} as const;

export function dialReason(input: { zadarmaReady: boolean; extension: string; phone: string }) {
  if (!input.zadarmaReady) return DIAL_REASON.no_keys;
  if (!/^\d{3}$/.test(input.extension)) return DIAL_REASON.no_extension;
  return DIAL_REASON.bad_phone;
}

export type LeadCallRecord = {
  pbx_call_id: string;
  direction: string;
  phone_number: string;
  internal_number: string | null;
  disposition: string | null;
  duration_seconds: number;
  is_recorded: boolean;
  recording_id?: string | null;
  started_at: Date | string;
};

export type LeadCallClick = { at: Date | string; actor: string; mode: string };

export type LeadCallRow = {
  id: string;
  at: string;
  who: string;
  direction: "outgoing" | "incoming";
  /** Человеческий итог: «Разговор 3:12», «Не ответил», «Набор с телефона». */
  result: string;
  durationSeconds: number;
  recorded: boolean;
  /** Zadarma call id for the recording, "" for a tap that went through the phone. */
  pbxCallId: string;
  source: "zadarma" | "phone";
};

export function durationLabel(seconds: number) {
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

export function callResultLabel(call: Pick<LeadCallRecord, "disposition" | "duration_seconds" | "direction">) {
  const disposition = (call.disposition ?? "").toLowerCase();
  if (disposition === "answered" || call.duration_seconds > 0) {
    return call.duration_seconds > 0 ? `Разговор ${durationLabel(call.duration_seconds)}` : "Ответил";
  }
  if (disposition === "busy") return "Занято";
  if (["no answer", "noanswer", "cancel", "canceled", "cancelled"].includes(disposition)) return call.direction === "incoming" ? "Пропущенный" : "Не ответил";
  if (disposition) return "Не дозвонились";
  return "Идёт звонок";
}

const iso = (value: Date | string) => (value instanceof Date ? value : new Date(value)).toISOString();

/**
 * One history for the lead card: calls that Zadarma recorded, and taps that went through the phone (no
 * record from Zadarma, only the fact that the manager tapped «Позвонить»). A tap that Zadarma turned into a
 * call shows once, as the Zadarma call. Newest first.
 */
export function buildLeadCallHistory(calls: LeadCallRecord[], clicks: LeadCallClick[], names: Map<string, string>): LeadCallRow[] {
  const rows: LeadCallRow[] = calls.map((call) => ({
    id: call.pbx_call_id,
    at: iso(call.started_at),
    who: (call.internal_number && names.get(call.internal_number)) || (call.internal_number ? `вн. ${call.internal_number}` : ""),
    direction: call.direction === "incoming" ? "incoming" : "outgoing",
    result: callResultLabel(call),
    durationSeconds: call.duration_seconds,
    recorded: call.is_recorded || Boolean(call.recording_id) || (String(call.disposition || "").toLowerCase() === "answered" && call.duration_seconds > 0),
    pbxCallId: call.pbx_call_id,
    source: "zadarma",
  }));
  for (const click of clicks) {
    if (click.mode !== "dial") continue;
    rows.push({ id: `tap-${iso(click.at)}`, at: iso(click.at), who: click.actor, direction: "outgoing", result: "Набор с телефона", durationSeconds: 0, recorded: false, pbxCallId: "", source: "phone" });
  }
  return rows.sort((a, b) => b.at.localeCompare(a.at));
}
