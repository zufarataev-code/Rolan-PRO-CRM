/**
 * Owner, 2026-12-28 (call): «у нас же есть прослушка в CRM. И нужно все записи туда дублировать». Until the PBX
 * notification address is entered in my.zadarma.com, the CRM learns about calls by reading Zadarma's PBX call
 * statistics with the API keys already on the server. These are the pure parts; history-sync.ts does the requests.
 */
import { normalizeZadarmaPhone } from "@/features/zadarma/service";

/** One line of GET /v1/statistics/pbx/ (version 2). Zadarma sends numbers or strings, so every field is loose. */
export type ZadarmaPbxStatRow = {
  call_id?: unknown;
  sip?: unknown;
  callstart?: unknown;
  clid?: unknown;
  destination?: unknown;
  disposition?: unknown;
  seconds?: unknown;
  is_recorded?: unknown;
  pbx_call_id?: unknown;
};

export type SyncedZadarmaCall = {
  pbx_call_id: string;
  direction: "incoming" | "outgoing";
  phone_number: string;
  internal_number: string | null;
  disposition: string | null;
  duration_seconds: number;
  is_recorded: boolean;
  recording_id: string | null;
  started_at: Date;
  ended_at: Date;
  /** How many statistics lines the call had: a call to 424 rings several extensions, one line each. */
  legs: number;
};

/** Zadarma limits statistics to 3 requests a minute and asks not to read them every minute. */
export const ZADARMA_STATS_GAP_MS = 21_000;
/** The newest calls are read again every cycle, so a call that was still going is finished on the next one. */
export const ZADARMA_SYNC_INTERVAL_MS = 10 * 60 * 1000;
export const ZADARMA_SYNC_RECENT_HOURS = 26;
/** Older calls are read once per server start, a month at a time, as far back as three months. */
export const ZADARMA_BACKFILL_DAYS = 90;
export const ZADARMA_BACKFILL_CHUNK_DAYS = 30;
export const ZADARMA_STATS_PAGE = 1000;

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

function text(value: unknown) {
  return value === null || value === undefined ? "" : String(value).trim();
}

/**
 * Statistics dates are in the account's own time zone. GET /v1/info/timezone/ answers the moment as unixtime and as
 * the account's local "YYYY-MM-DD HH:MM:SS"; the difference is the offset, rounded to a quarter of an hour.
 */
export function zadarmaOffsetMinutes(info: { unixtime?: unknown; datetime?: unknown }) {
  const unix = Number(info.unixtime);
  const local = parseLocal(text(info.datetime));
  if (!Number.isFinite(unix) || unix <= 0 || local === null) return 0;
  const minutes = (local - unix * 1000) / MINUTE;
  return Math.round(minutes / 15) * 15;
}

function parseLocal(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const [, y, mo, d, h, mi, s] = match.map(Number);
  return Date.UTC(y, mo - 1, d, h, mi, s);
}

/** "2026-12-28 08:43:00" in the account's time zone for a moment. */
export function formatZadarmaDate(date: Date, offsetMinutes: number) {
  const local = new Date(date.getTime() + offsetMinutes * MINUTE);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${local.getUTCFullYear()}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())} ${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}:${pad(local.getUTCSeconds())}`;
}

/** The moment of a statistics date written in the account's time zone, or null when it is not a date. */
export function parseZadarmaDate(value: unknown, offsetMinutes: number) {
  const local = parseLocal(text(value));
  return local === null ? null : new Date(local - offsetMinutes * MINUTE);
}

/** The newest window, read every cycle. */
export function recentSyncWindow(now: Date) {
  return { from: new Date(now.getTime() - ZADARMA_SYNC_RECENT_HOURS * 60 * MINUTE), to: now };
}

/**
 * After a completed backfill, a gap longer than the recent window would otherwise drop calls.
 * One catch-up window covers from the last successful read up to the recent window, at most 30 days.
 */
export function catchUpWindow(now: Date, lastSuccessAt: string | null) {
  if (!lastSuccessAt) return null;
  const last = new Date(lastSuccessAt);
  if (Number.isNaN(last.getTime())) return null;
  const recent = recentSyncWindow(now);
  if (last.getTime() >= recent.from.getTime()) return null;
  const oldest = now.getTime() - ZADARMA_BACKFILL_DAYS * DAY;
  const from = Math.max(oldest, last.getTime());
  const to = Math.min(recent.from.getTime(), from + ZADARMA_BACKFILL_CHUNK_DAYS * DAY);
  return to > from ? { from: new Date(from), to: new Date(to) } : null;
}

/** Older windows, newest first, that end where the recent window starts. */
export function backfillWindows(now: Date) {
  const windows: { from: Date; to: Date }[] = [];
  const oldest = now.getTime() - ZADARMA_BACKFILL_DAYS * DAY;
  let to = recentSyncWindow(now).from.getTime();
  while (to > oldest) {
    const from = Math.max(oldest, to - ZADARMA_BACKFILL_CHUNK_DAYS * DAY);
    windows.push({ from: new Date(from), to: new Date(to) });
    to = from;
  }
  return windows;
}

function extension(value: unknown) {
  const digits = text(value).replace(/\D/g, "");
  return /^\d{3,4}$/.test(digits) ? digits : "";
}

/** A client number: anything longer than an internal number. */
function outsidePhone(value: unknown) {
  const digits = text(value).replace(/\D/g, "");
  return digits.length >= 7 ? normalizeZadarmaPhone(text(value)) : "";
}

function recorded(value: unknown) {
  return value === true || ["1", "true", "yes"].includes(text(value).toLowerCase());
}

/**
 * Lines of the PBX statistics turned into one call each, keyed by Zadarma's permanent pbx_call_id (the same id the
 * notifications use, so a call already saved from a notification is updated, not saved twice). A call that rang
 * several extensions has a line per extension: the answered line names the employee and the talk time.
 * Calls between two internal numbers have no client and are left out.
 */
export function mergeZadarmaPbxStats(rows: ZadarmaPbxStatRow[], offsetMinutes: number): SyncedZadarmaCall[] {
  const groups = new Map<string, ZadarmaPbxStatRow[]>();
  for (const row of rows) {
    const id = text(row.pbx_call_id);
    if (!/^[\w.\-:]{3,100}$/.test(id)) continue;
    groups.set(id, [...(groups.get(id) ?? []), row]);
  }
  const calls: SyncedZadarmaCall[] = [];
  for (const [id, legs] of groups) {
    const outgoing = id.startsWith("out_") || (!id.startsWith("in_") && Boolean(extension(legs[0].clid)) && Boolean(outsidePhone(legs[0].destination)));
    const phone = legs.map((leg) => outsidePhone(outgoing ? leg.destination : leg.clid)).find(Boolean) ?? "";
    if (!phone) continue;
    const seconds = (leg: ZadarmaPbxStatRow) => Math.max(0, Math.floor(Number(text(leg.seconds)) || 0));
    const answered = legs
      .filter((leg) => text(leg.disposition).toLowerCase() === "answered")
      .sort((a, b) => seconds(b) - seconds(a))[0];
    const main = answered ?? legs[0];
    // A missed incoming call names no employee: it rang the main number, nobody took it.
    const internal = (outgoing ? extension(main.sip) || extension(main.clid) : answered ? extension(main.sip) || extension(main.destination) : "") || null;
    const starts = legs.map((leg) => parseZadarmaDate(leg.callstart, offsetMinutes)).filter((date): date is Date => date !== null);
    if (!starts.length) continue;
    const startedAt = new Date(Math.min(...starts.map((date) => date.getTime())));
    const duration = answered ? seconds(answered) : 0;
    const recordedLeg = legs.find((leg) => recorded(leg.is_recorded));
    calls.push({
      pbx_call_id: id,
      direction: outgoing ? "outgoing" : "incoming",
      phone_number: phone,
      internal_number: internal,
      disposition: text(main.disposition).toLowerCase() || null,
      duration_seconds: duration,
      is_recorded: Boolean(recordedLeg),
      recording_id: recordedLeg ? text(recordedLeg.call_id) || null : null,
      started_at: startedAt,
      ended_at: new Date(startedAt.getTime() + duration * 1000),
      legs: legs.length,
    });
  }
  return calls.sort((a, b) => a.started_at.getTime() - b.started_at.getTime());
}

/**
 * What a statistics line may change on a call already saved: it fills what the notifications have not said yet and
 * never removes what they did, and it never touches the transcript or the review.
 */
export function syncedCallUpdate(existing: { internal_number: string | null; disposition: string | null; duration_seconds: number; is_recorded: boolean; recording_id: string | null; ended_at: Date | null }, call: SyncedZadarmaCall) {
  const update: Record<string, unknown> = {};
  if (!existing.internal_number && call.internal_number) update.internal_number = call.internal_number;
  if (!existing.disposition && call.disposition) update.disposition = call.disposition;
  if (call.duration_seconds > existing.duration_seconds) update.duration_seconds = call.duration_seconds;
  if (!existing.is_recorded && call.is_recorded) update.is_recorded = true;
  if (!existing.recording_id && call.recording_id) update.recording_id = call.recording_id;
  if (!existing.ended_at) update.ended_at = call.ended_at;
  return update;
}
