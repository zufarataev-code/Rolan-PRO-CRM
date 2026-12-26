/**
 * «Звонки команды» (Owner, 2026-12-19): «мне нужно контролировать сотрудников, о чём они говорят». One list of
 * every Zadarma call of the team: who talked, with which client, how long, the recording and the review.
 * These are the pure parts; the page reads the calls and the leads through team-calls.ts.
 */
import type { CallAnalysis } from "@/features/zadarma/call-analysis-core";
import { callResultLabel, phoneKey, type LeadCallRecord } from "@/features/zadarma/lead-calls-core";

export type TeamCallLead = { lead_id: string; name: string | null; phone: string | null };

export type TeamCallRecord = LeadCallRecord & { analyzed_at: Date | string | null; analysis?: unknown };

export type TeamCallRow = {
  pbxCallId: string;
  at: string;
  direction: "outgoing" | "incoming";
  /** Internal number of the employee, "" when Zadarma did not say (a missed call to the main number). */
  extension: string;
  /** The employee's name from Настройки → Zadarma, or «вн. 100» until the owner pins a name. */
  who: string;
  phone: string;
  /** The lead with this phone, so the owner opens its card from the call. */
  leadId: string;
  client: string;
  result: string;
  durationSeconds: number;
  recorded: boolean;
  reviewed: boolean;
  /** The review in one look, when the call has one: what happened, the score, the client's mood, the next step. */
  summary: string;
  score: number | null;
  clientMood: string;
  nextStepAgreed: boolean | null;
};

/** The short part of a stored review for the list; the full review and the text open one call at a time. */
export function reviewHeadline(value: unknown) {
  const analysis = value && typeof value === "object" && !Array.isArray(value) ? (value as Partial<CallAnalysis>) : null;
  return {
    summary: typeof analysis?.summary === "string" ? analysis.summary : "",
    score: typeof analysis?.score === "number" ? analysis.score : null,
    clientMood: typeof analysis?.clientMood === "string" ? analysis.clientMood : "",
    nextStepAgreed: typeof analysis?.nextStepAgreed === "boolean" ? analysis.nextStepAgreed : null,
  };
}

/** The list shows at most this many newest calls; the totals still count the whole period. */
export const TEAM_CALL_LIST_LIMIT = 300;

export type TeamCallRange = { from: Date | null; to: Date | null };

/** A moment the page sent (ISO time with its zone); anything else is no border. */
function periodBorder(value: unknown) {
  const text = String(value ?? "");
  if (!/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(text)) return null;
  const at = new Date(text);
  return Number.isNaN(at.getTime()) ? null : at;
}

/**
 * The period of the page, [from, to). The browser counts the borders of its day, week, month or year
 * (project-period.ts), so the server's own time zone never moves a call to another day. No borders is «Всё».
 */
export function teamCallRange(from: unknown, to: unknown): TeamCallRange {
  return { from: periodBorder(from), to: periodBorder(to) };
}

/** What the page asks for: the same borders and the employee, as one query string. */
export function teamCallQuery(range: [Date, Date] | null, extension: string) {
  const params = new URLSearchParams();
  if (range) {
    params.set("from", range[0].toISOString());
    params.set("to", range[1].toISOString());
  }
  if (extension) params.set("extension", extension);
  const query = params.toString();
  return query ? `?${query}` : "";
}

/** «100» or "" — a filter by employee is an internal number of three digits, anything else shows everyone. */
export function teamCallExtension(value: unknown) {
  const digits = String(value ?? "").replace(/\D/g, "");
  return /^\d{3}$/.test(digits) ? digits : "";
}

/** Last four digits of every call's phone: the leads are looked up by them and matched by the full number. */
export function leadLookupTails(calls: Pick<LeadCallRecord, "phone_number">[]) {
  const tails = new Set<string>();
  for (const call of calls) {
    const key = phoneKey(call.phone_number);
    if (key.length === 10) tails.add(key.slice(-4));
  }
  return [...tails];
}

/** Phone key → the newest lead with that phone (leads come newest first). */
export function leadsByPhone(leads: TeamCallLead[]) {
  const map = new Map<string, TeamCallLead>();
  for (const lead of leads) {
    const key = phoneKey(lead.phone);
    if (key.length === 10 && !map.has(key)) map.set(key, lead);
  }
  return map;
}

const iso = (value: Date | string) => (value instanceof Date ? value : new Date(value)).toISOString();

export function buildTeamCallRows(calls: TeamCallRecord[], names: Map<string, string>, leads: Map<string, TeamCallLead>): TeamCallRow[] {
  return calls
    .map((call) => {
      const extension = (call.internal_number ?? "").replace(/\D/g, "");
      const lead = leads.get(phoneKey(call.phone_number));
      return {
        pbxCallId: call.pbx_call_id,
        at: iso(call.started_at),
        direction: call.direction === "incoming" ? ("incoming" as const) : ("outgoing" as const),
        extension,
        who: (extension && names.get(extension)) || (extension ? `вн. ${extension}` : ""),
        phone: call.phone_number,
        leadId: lead?.lead_id ?? "",
        client: (lead?.name ?? "").trim(),
        result: callResultLabel(call),
        durationSeconds: call.duration_seconds,
        recorded: call.is_recorded,
        reviewed: Boolean(call.analyzed_at),
        ...reviewHeadline(call.analysis),
      };
    })
    .sort((a, b) => b.at.localeCompare(a.at));
}

/** Calls of one internal number in the period, as the database counts them (not limited by the list). */
export type TeamCallGroup = { internal_number: string | null; calls: number; talks: number; seconds: number };

/** Totals for the top of the page: calls, talks, minutes of talk, per employee, over the whole period. */
export function teamCallTotalsFromGroups(groups: TeamCallGroup[], names: Map<string, string>) {
  const people = new Map<string, { who: string; calls: number; talks: number; seconds: number }>();
  for (const group of groups) {
    const extension = (group.internal_number ?? "").replace(/\D/g, "");
    const key = extension || "—";
    const who = (extension && names.get(extension)) || (extension ? `вн. ${extension}` : "Без внутреннего номера");
    const person = people.get(key) ?? { who, calls: 0, talks: 0, seconds: 0 };
    person.calls += group.calls;
    person.talks += group.talks;
    person.seconds += group.seconds;
    people.set(key, person);
  }
  return [...people.entries()].map(([extension, person]) => ({ extension, ...person })).sort((a, b) => b.seconds - a.seconds);
}

/** The same totals from rows already loaded (used by tests and small lists). */
export function teamCallTotals(rows: TeamCallRow[]) {
  const names = new Map(rows.filter((row) => row.extension && row.who).map((row) => [row.extension, row.who] as const));
  return teamCallTotalsFromGroups(
    rows.map((row) => ({ internal_number: row.extension || null, calls: 1, talks: row.durationSeconds > 0 ? 1 : 0, seconds: row.durationSeconds })),
    names,
  );
}
