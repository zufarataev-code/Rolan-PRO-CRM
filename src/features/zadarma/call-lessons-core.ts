// The daily pack of lessons from reviewed calls, for the Facebook Messenger bot (Gene).
// Owner, 2026-12-28: «все боты, которые слушают звонки, которые ведут переписки, они должны обучаться ежедневно».
// Pure: no database here, so what leaves the CRM is unit-tested.

import { CALL_LESSON_KINDS, type CallAnalysis, type CallLesson, scrubLessonText } from "./call-analysis-core";
import { isTeamCall } from "./team-phones-core";

/** Danil's extension: the bot learns from the person who really sells on the phone. */
export const DEFAULT_LESSON_EXTENSIONS = ["100"];
export const MAX_LESSONS_PER_PACK = 60;
export const MAX_PACK_DAYS = 7;

export function lessonExtensions(env: Record<string, string | undefined> = process.env) {
  const list = String(env.ZADARMA_LESSON_EXTENSIONS ?? "")
    .split(/[\s,;]+/)
    .map((item) => item.trim())
    .filter((item) => /^\d{1,10}$/.test(item));
  return list.length ? list : DEFAULT_LESSON_EXTENSIONS;
}

/** The window the bot asks for: the last day by default, never more than a week back. */
export function lessonWindow(input: unknown, now = new Date()) {
  const body = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const until = now;
  const floor = new Date(now.getTime() - MAX_PACK_DAYS * 24 * 60 * 60 * 1000);
  const requested = typeof body.since === "string" ? new Date(body.since) : null;
  const since = requested && Number.isFinite(requested.getTime())
    ? new Date(Math.min(Math.max(requested.getTime(), floor.getTime()), until.getTime()))
    : new Date(now.getTime() - 24 * 60 * 60 * 1000);
  return { since, until };
}

export type ReviewedCallRow = {
  pbx_call_id: string;
  internal_number: string | null;
  phone_number: string | null;
  started_at: Date;
  analyzed_at: Date | null;
  analysis: unknown;
};

export type PackLesson = CallLesson & { score: number | null; callId: string; at: string };

export type CallLessonPack = {
  version: 1;
  since: string;
  until: string;
  extensions: string[];
  callsReviewed: number;
  /** What the reviews in this window cost, in cents; calls reviewed before costs were stored count as 0. */
  costCents: number;
  lessons: PackLesson[];
};

function key(lesson: CallLesson) {
  return `${lesson.kind}|${lesson.question}|${lesson.answer}`.toLowerCase().replace(/[^\p{L}\p{N}|]+/gu, " ").trim();
}

/** Lessons of the reviewed client calls of the given extensions, scrubbed again, without repeats; better calls first. */
export function buildCallLessonPack(
  rows: ReviewedCallRow[],
  window: { since: Date; until: Date },
  extensions: string[],
  teamKeys: ReadonlySet<string> = new Set(),
): CallLessonPack {
  const allowed = new Set(extensions);
  const seen = new Set<string>();
  const lessons: PackLesson[] = [];
  let callsReviewed = 0;
  let cost = 0;
  const calls = rows
    .filter((row) => row.analysis && row.internal_number && allowed.has(row.internal_number))
    // A talk with a colleague teaches the client bot nothing.
    .filter((row) => !isTeamCall(row, teamKeys))
    .map((row) => ({ row, analysis: row.analysis as CallAnalysis }))
    .sort((a, b) => (b.analysis.score ?? 0) - (a.analysis.score ?? 0) || b.row.started_at.getTime() - a.row.started_at.getTime());
  for (const { row, analysis } of calls) {
    callsReviewed += 1;
    cost += Number(analysis.usage?.costCents) || 0;
    for (const raw of Array.isArray(analysis.lessons) ? analysis.lessons : []) {
      if (!raw || !CALL_LESSON_KINDS.includes(raw.kind)) continue;
      const lesson = { kind: raw.kind, question: scrubLessonText(String(raw.question ?? "")), answer: scrubLessonText(String(raw.answer ?? "")) };
      if (lesson.answer.length < 8) continue;
      const id = key(lesson);
      if (seen.has(id)) continue;
      seen.add(id);
      if (lessons.length < MAX_LESSONS_PER_PACK) {
        lessons.push({ ...lesson, score: analysis.score ?? null, callId: row.pbx_call_id, at: row.started_at.toISOString() });
      }
    }
  }
  return {
    version: 1,
    since: window.since.toISOString(),
    until: window.until.toISOString(),
    extensions: [...allowed],
    callsReviewed,
    costCents: Math.round(cost * 100) / 100,
    lessons,
  };
}
