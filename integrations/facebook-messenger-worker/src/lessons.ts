/**
 * Daily learning for Gene (owner, 2026-12-28: «все боты, которые слушают звонки, которые ведут переписки,
 * они должны обучаться ежедневно»).
 *
 * Once a day the Worker reads yesterday's lessons from Danil's reviewed calls (the CRM's call-lessons pack,
 * docs/CALL_LESSONS.md) and Gene's own chats, asks the model for a few short lessons and keeps them in KV:
 *   lessons:active        — what Gene reads in every reply now;
 *   lessons:YYYY-MM-DD    — the set as it stood after that day's run, so any day can be put back.
 *
 * Hard limits, checked here in code and not left to the model:
 *   - a lesson never names a price, an amount, a discount, a guarantee or any promise to a client:
 *     such a lesson waits for the owner (pending) and never reaches Gene by itself;
 *   - a lesson never carries a client's name, phone, e-mail, address or link: it is dropped;
 *   - a lesson never changes the fixed rules (no prices, «stop», «call me» = yes); the prompt says so.
 */
import { postToCrm, signCrmBody, type CrmEnv } from "./crm";

export type Lesson = {
  id: string;
  text: string;
  /** Where the lesson came from: Danil's call reviews or Gene's own chats. */
  source: "calls" | "chats";
  /** The day the lesson was learned (YYYY-MM-DD, Pacific). */
  day: string;
};

export type LessonSet = {
  day: string;
  lessons: Lesson[];
  /** Lessons about prices or promises: shown to the owner, never given to Gene until he approves. */
  pending: Lesson[];
  /** What changed against the day before, for the owner's daily look. */
  added: string[];
  removed: string[];
};

export type LessonEnv = CrmEnv & {
  ANTHROPIC_API_KEY: string;
  CHAT: {
    get(key: string): Promise<string | null>;
    put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
    list?(options: { prefix: string; cursor?: string; limit?: number }): Promise<{
      keys: Array<{ name: string }>;
      list_complete: boolean;
      cursor?: string;
    }>;
  };
};

export const ACTIVE_KEY = "lessons:active";
export const MAX_ACTIVE_LESSONS = 20;
export const MAX_NEW_LESSONS_PER_DAY = 5;
const MAX_LESSON_CHARS = 220;
const SNAPSHOT_TTL_SECONDS = 90 * 24 * 3600;
const LESSON_MODEL = "claude-haiku-4-5-20251001";

const MONEY = /\$|\bUSD\b|\d[\d,.]*\s?(?:k\b|dollars?|bucks|долл|руб|%)|\b(?:price|prices|pricing|cost|costs|quote|quoted|estimate[sd]?|discount|discounts|coupon|promo|free|cheap|cheaper|expensive|deal|per\s+(?:sq|square))\b|цен|стоим|скидк|бесплатн|дешев|дорог|акци/i;
const PROMISE = /\b(?:guarantee[sd]?|warrant(?:y|ies)|promise[sd]?|we will (?:refund|replace|match)|money back|lifetime|same[- ]day|by tomorrow)\b|гарант|обеща|верн[её]м деньги/i;
const PERSONAL = /[\w.+-]+@[\w-]+\.[\w.]+|https?:\/\/|www\.|\+?\d[\d\s().-]{6,}\d|\b\d{2,6}\s+[A-Z][a-z]+\s+(?:St|Street|Ave|Avenue|Rd|Road|Blvd|Dr|Drive|Ln|Lane|Way|Ct|Pl)\b|\b(?:apt|suite|unit)\s*#?\d+/i;
const ANY_DIGITS = /\d{3,}/;

export type LessonVerdict = "ok" | "owner" | "drop";

/** Code, not the model, decides whether a lesson may reach Gene. */
export function judgeLesson(text: string): LessonVerdict {
  const clean = text.trim();
  if (!clean || clean.length > MAX_LESSON_CHARS) return "drop";
  if (PERSONAL.test(clean) || ANY_DIGITS.test(clean)) return "drop";
  if (MONEY.test(clean) || PROMISE.test(clean)) return "owner";
  return "ok";
}

/** Phones, e-mails and links are cut before any text is shown to the model. */
export function scrubPersonal(text: string) {
  return String(text ?? "")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]")
    .replace(/https?:\/\/\S+|www\.\S+/g, "[link]")
    .replace(/\+?\d[\d\s().-]{6,}\d/g, "[phone]")
    .replace(/\b\d{2,6}\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\s+(?:St|Street|Ave|Avenue|Rd|Road|Blvd|Dr|Drive|Ln|Lane|Way|Ct|Pl)\b\.?/g, "[address]");
}

export function pacificDay(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function snapshotKey(day: string) {
  return `lessons:${day}`;
}

export async function readActiveLessons(env: Pick<LessonEnv, "CHAT">): Promise<LessonSet | null> {
  const raw = await env.CHAT.get(ACTIVE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as LessonSet;
    return Array.isArray(parsed.lessons) ? parsed : null;
  } catch {
    return null;
  }
}

/** The «Lessons» block of Gene's prompt. Lessons are re-checked here too, in case KV was edited by hand. */
export function lessonsPrompt(set: LessonSet | null) {
  const lessons = (set?.lessons ?? []).filter((lesson) => judgeLesson(lesson.text) === "ok");
  if (!lessons.length) return "";
  return [
    "Lessons learned from Rolan PRO's own sales calls and chats (updated daily).",
    "Use them to sound and sell like the best person on the team. They never override the rules above:",
    "never name a price, always say yes to a call, and stop writing after «stop».",
    ...lessons.map((lesson) => `- ${lesson.text}`),
  ].join("\n");
}

/** One lesson of the CRM's call-lessons pack (version 1), as the model sees it: no call id, no time. */
type CallLesson = {
  kind: string;
  question: string;
  answer: string;
  score: number | null;
  /** The call lesson touches prices or promises: whatever Gene learns from it waits for the owner. */
  money_or_promise: boolean;
};

type CallLessonPack = {
  version?: number;
  lessons?: Array<{ kind?: unknown; question?: unknown; answer?: unknown; score?: unknown }>;
};

const CALL_LESSON_KINDS = ["product", "answer", "objection", "phrase", "avoid"];

type ChatTurn = { role: "user" | "assistant"; content: string };

/** Gene's chats touched since `since`: only the words, scrubbed, no ids or names. */
export async function recentChats(env: LessonEnv, since: number, limit = 25) {
  if (!env.CHAT.list) return [] as ChatTurn[][];
  const chats: ChatTurn[][] = [];
  // Chats are kept per platform: messenger:<id> and instagram:<id>.
  for (const prefix of ["messenger:", "instagram:"]) {
  let cursor: string | undefined;
  do {
    const page = await env.CHAT.list({ prefix, cursor, limit: 1000 });
    for (const { name } of page.keys) {
      if (chats.length >= limit) break;
      const raw = await env.CHAT.get(name);
      if (!raw) continue;
      try {
        const state = JSON.parse(raw) as { history?: ChatTurn[]; updated?: string };
        if (!state.updated || Date.parse(state.updated) < since) continue;
        const turns = (state.history ?? []).slice(-16).map((turn) => ({
          role: turn.role,
          content: scrubPersonal(String(turn.content)).slice(0, 600),
        }));
        if (turns.length >= 2) chats.push(turns);
      } catch {
        // A broken record teaches nothing.
      }
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor && chats.length < limit);
  }
  return chats;
}

/**
 * Yesterday's lessons from Danil's reviewed calls: POST /api/integrations/facebook-messenger/call-lessons
 * (signed; which extensions count is the CRM's ZADARMA_LESSON_EXTENSIONS, Danil's 100 by default).
 * Only kind, question, answer and score go on; the call id and time stay here. A pack of another version
 * teaches nothing rather than something misread.
 */
export async function recentCallLessons(env: LessonEnv, since: number): Promise<CallLesson[]> {
  const pack = await postToCrm<CallLessonPack>(env, "/api/integrations/facebook-messenger/call-lessons", {
    since: new Date(since).toISOString(),
  });
  if (pack.version !== 1 || !Array.isArray(pack.lessons)) return [];
  const lessons: CallLesson[] = [];
  for (const raw of pack.lessons) {
    const kind = String(raw?.kind ?? "");
    if (!CALL_LESSON_KINDS.includes(kind)) continue;
    const question = scrubPersonal(String(raw.question ?? "")).slice(0, 300);
    const answer = scrubPersonal(String(raw.answer ?? "")).slice(0, 400);
    if (answer.length < 8) continue;
    const text = `${question} ${answer}`;
    lessons.push({
      kind,
      question,
      answer,
      score: typeof raw.score === "number" && Number.isFinite(raw.score) ? raw.score : null,
      money_or_promise: MONEY.test(text) || PROMISE.test(text),
    });
    if (lessons.length >= 60) break;
  }
  return lessons;
}

const DISTILL_SYSTEM = `You coach Gene, the Facebook Messenger assistant of Rolan PRO (window film, Los Angeles).
You get yesterday's lessons from Danil's sales calls (kind: product, answer, objection, phrase or avoid; a client's question and how Danil answered; the call's score) and Gene's own chats.
Write at most ${MAX_NEW_LESSONS_PER_DAY} NEW short lessons for Gene, in English, each one sentence under 200 characters:
how to talk, what to ask, how to answer a doubt, what to say about the product.
Rules:
- Never write a price, a number, a discount, a guarantee or a promise to a client. If the lesson is about money or a promise, still write it but set "about_money_or_promise": true.
- A lesson you draw from a call lesson marked "money_or_promise": true always gets "about_money_or_promise": true.
- Never write a client's name, phone, e-mail, address or anything that identifies a person.
- Never contradict these rules: Gene never names prices; a request for a call always gets yes; after «stop» Gene stops writing.
- Do not repeat a lesson that is already in the current list. You may name current lessons that turned out wrong in "remove".
Answer only JSON: {"lessons":[{"text":"...","source":"calls"|"chats","about_money_or_promise":false}],"remove":["exact text of a current lesson"]}`;

type Distilled = {
  lessons?: Array<{ text?: string; source?: string; about_money_or_promise?: boolean }>;
  remove?: string[];
};

async function distill(env: LessonEnv, current: Lesson[], calls: CallLesson[], chats: ChatTurn[][]): Promise<Distilled> {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: LESSON_MODEL,
      max_tokens: 1200,
      system: DISTILL_SYSTEM,
      messages: [{
        role: "user",
        content: JSON.stringify({ current_lessons: current.map((lesson) => lesson.text), call_lessons: calls, gene_chats: chats }),
      }],
    }),
  });
  if (!response.ok) throw new Error(`Anthropic HTTP ${response.status}`);
  const data = await response.json() as { content?: Array<{ type: string; text?: string }> };
  const raw = (data.content ?? []).filter((item) => item.type === "text").map((item) => item.text ?? "").join("");
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return {};
  try {
    return JSON.parse(raw.slice(start, end + 1)) as Distilled;
  } catch {
    return {};
  }
}

function lessonId(day: string, text: string) {
  let hash = 0;
  for (const char of text) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return `${day}-${(hash >>> 0).toString(36)}`;
}

/** Pure merge of the model's answer into the current set; every lesson passes judgeLesson. */
export function mergeLessons(current: LessonSet | null, distilled: Distilled, day: string): LessonSet {
  const removeTexts = new Set((distilled.remove ?? []).map((text) => String(text).trim()));
  const kept = (current?.lessons ?? []).filter((lesson) => !removeTexts.has(lesson.text) && judgeLesson(lesson.text) === "ok");
  const pending = [...(current?.pending ?? [])];
  const known = new Set([...kept, ...pending].map((lesson) => lesson.text.toLowerCase()));
  const added: string[] = [];
  for (const item of (distilled.lessons ?? []).slice(0, MAX_NEW_LESSONS_PER_DAY)) {
    const text = String(item.text ?? "").replace(/\s+/g, " ").trim();
    if (!text || known.has(text.toLowerCase())) continue;
    const verdict = item.about_money_or_promise ? (judgeLesson(text) === "drop" ? "drop" : "owner") : judgeLesson(text);
    if (verdict === "drop") continue;
    const lesson: Lesson = { id: lessonId(day, text), text, source: item.source === "chats" ? "chats" : "calls", day };
    known.add(text.toLowerCase());
    if (verdict === "owner") pending.push(lesson);
    else {
      kept.push(lesson);
      added.push(text);
    }
  }
  // Oldest lessons give way first once the list is full.
  const lessons = kept.slice(-MAX_ACTIVE_LESSONS);
  const removed = (current?.lessons ?? []).map((lesson) => lesson.text).filter((text) => !lessons.some((lesson) => lesson.text === text));
  return { day, lessons, pending: pending.slice(-MAX_ACTIVE_LESSONS), added, removed };
}

/** The daily run (Cron Trigger). Two KV writes a day: the snapshot and the active set. */
export async function runDailyLearning(env: LessonEnv, now = new Date()) {
  const day = pacificDay(now);
  const since = now.getTime() - 24 * 3600 * 1000;
  const current = await readActiveLessons(env);
  if (current?.day === day) return { day, skipped: "already_ran" as const };
  const [calls, chats] = await Promise.all([
    recentCallLessons(env, since).catch((error) => {
      console.log(JSON.stringify({ event: "lessons_calls_unavailable", error: String(error) }));
      return [] as CallLesson[];
    }),
    recentChats(env, since),
  ]);
  if (!calls.length && !chats.length) return { day, skipped: "nothing_new" as const };
  const next = mergeLessons(current, await distill(env, current?.lessons ?? [], calls, chats), day);
  await env.CHAT.put(snapshotKey(day), JSON.stringify(next), { expirationTtl: SNAPSHOT_TTL_SECONDS });
  await env.CHAT.put(ACTIVE_KEY, JSON.stringify(next));
  // The owner sees the day's change in the CRM bell; a CRM that is down does not undo the learning.
  await postToCrm(env, "/api/integrations/facebook-messenger/lessons-report", {
    day,
    added: next.added,
    removed: next.removed,
    pending: next.pending.filter((lesson) => lesson.day === day).map((lesson) => lesson.text),
  }).catch((error) => console.log(JSON.stringify({ event: "lessons_report_failed", error: String(error) })));
  console.log(JSON.stringify({ event: "lessons_learned", day, added: next.added.length, removed: next.removed.length, pending: next.pending.length, calls: calls.length, chats: chats.length }));
  return { day, added: next.added, removed: next.removed, pending: next.pending.map((lesson) => lesson.text) };
}

/** Undo: put back the set as it stood after `day`. */
export async function rollbackLessons(env: Pick<LessonEnv, "CHAT">, day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new LessonRequestError("bad_day", "Day must be YYYY-MM-DD.");
  const raw = await env.CHAT.get(snapshotKey(day));
  if (!raw) throw new LessonRequestError("no_snapshot", `No lessons were saved for ${day}.`);
  const snapshot = JSON.parse(raw) as LessonSet;
  const restored: LessonSet = { ...snapshot, added: [], removed: [] };
  await env.CHAT.put(ACTIVE_KEY, JSON.stringify(restored));
  return restored;
}

/** The owner approves a pending lesson (about money or a promise) after reading it. */
export async function approvePendingLesson(env: Pick<LessonEnv, "CHAT">, id: string) {
  const current = await readActiveLessons(env);
  const lesson = current?.pending.find((item) => item.id === id);
  if (!current || !lesson) throw new LessonRequestError("no_lesson", "No such pending lesson.");
  const next: LessonSet = {
    ...current,
    pending: current.pending.filter((item) => item.id !== id),
    lessons: [...current.lessons, lesson].slice(-MAX_ACTIVE_LESSONS),
    added: [lesson.text],
    removed: [],
  };
  await env.CHAT.put(ACTIVE_KEY, JSON.stringify(next));
  return next;
}

export class LessonRequestError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
  }
}

/**
 * POST /crm/lessons, signed by the CRM with the shared secret:
 *   {action:"list"} → today's set; {action:"rollback", day}; {action:"approve", id}; {action:"run"}.
 */
export async function handleLessonsRequest(request: Request, env: LessonEnv) {
  const raw = await request.text();
  const timestamp = request.headers.get("x-rolanpro-timestamp") || "";
  const signature = request.headers.get("x-rolanpro-signature") || "";
  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!env.ROLANPRO_CRM_SHARED_SECRET || !/^\d+$/.test(timestamp) || !(age <= 300)
    || !timingSafeEqual(signature, await signCrmBody(raw, timestamp, env.ROLANPRO_CRM_SHARED_SECRET))) {
    return Response.json({ errors: [{ code: "forbidden", message: "Bad signature." }] }, { status: 403 });
  }
  try {
    const body = JSON.parse(raw || "{}") as { action?: string; day?: string; id?: string };
    if (body.action === "rollback") return Response.json({ data: await rollbackLessons(env, String(body.day ?? "")) });
    if (body.action === "approve") return Response.json({ data: await approvePendingLesson(env, String(body.id ?? "")) });
    if (body.action === "run") return Response.json({ data: await runDailyLearning(env) });
    return Response.json({ data: (await readActiveLessons(env)) ?? { day: null, lessons: [], pending: [], added: [], removed: [] } });
  } catch (error) {
    const code = error instanceof LessonRequestError ? error.code : "lessons_failed";
    return Response.json({ errors: [{ code, message: String(error instanceof Error ? error.message : error) }] }, { status: 400 });
  }
}

function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index += 1) diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return diff === 0;
}
