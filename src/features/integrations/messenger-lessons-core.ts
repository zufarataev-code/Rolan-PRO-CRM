/**
 * What the CRM gives Gene's daily learning from the call reviews: only the coaching part of each review
 * (what the seller did well and badly, the next step, the score). No transcript, no summary, no phone,
 * no client name, no money: the Worker learns how to talk, not who called.
 */
export type LessonCallReview = {
  mistakes: string[];
  strengths: string[];
  next_step: string;
  score: number | null;
};

const MAX_REVIEWS = 30;
const MAX_ITEM_CHARS = 240;

export function parseLessonSourceRequest(value: unknown) {
  const body = (value && typeof value === "object" ? value : {}) as { since?: unknown; internal_numbers?: unknown };
  const sinceMs = Date.parse(String(body.since ?? ""));
  const weekAgo = Date.now() - 7 * 24 * 3600 * 1000;
  const since = new Date(Number.isFinite(sinceMs) ? Math.max(sinceMs, weekAgo) : Date.now() - 24 * 3600 * 1000);
  const internalNumbers = Array.isArray(body.internal_numbers)
    ? body.internal_numbers.map((item) => String(item).trim()).filter((item) => /^\d{1,6}$/.test(item)).slice(0, 10)
    : [];
  return { since, internalNumbers };
}

export function scrubLessonText(text: string) {
  return String(text ?? "")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]")
    .replace(/https?:\/\/\S+|www\.\S+/g, "[link]")
    .replace(/\+?\d[\d\s().-]{6,}\d/g, "[phone]")
    .replace(/(?:US)?\$\s?\d[\d,.]*(?:\s?k\b)?|\d[\d,.]*\s?(?:\$|USD|dollars?|долларов|доллара|доллар)/gi, "[amount]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_ITEM_CHARS);
}

function list(value: unknown) {
  return Array.isArray(value) ? value.map((item) => scrubLessonText(String(item))).filter(Boolean).slice(0, 8) : [];
}

/** analysis is the stored CallAnalysis JSON of a ZadarmaCall; anything that is not coaching is left out. */
export function lessonReviewFromAnalysis(analysis: unknown): LessonCallReview | null {
  if (!analysis || typeof analysis !== "object") return null;
  const value = analysis as Record<string, unknown>;
  const review: LessonCallReview = {
    mistakes: list(value.mistakes),
    strengths: list(value.strengths),
    next_step: scrubLessonText(String(value.nextStep ?? "")),
    score: typeof value.score === "number" && Number.isFinite(value.score) ? value.score : null,
  };
  return review.mistakes.length || review.strengths.length ? review : null;
}

export function lessonReviews(rows: Array<{ analysis: unknown }>) {
  return rows.map((row) => lessonReviewFromAnalysis(row.analysis)).filter((row): row is LessonCallReview => row !== null).slice(0, MAX_REVIEWS);
}

/** The owner's bell line after Gene's daily run: what Gene learned, what it dropped, what waits for him. */
export function lessonReportText(value: unknown) {
  const body = (value && typeof value === "object" ? value : {}) as { day?: unknown; added?: unknown; removed?: unknown; pending?: unknown };
  const lines = (items: unknown) => (Array.isArray(items) ? items.map((item) => scrubLessonText(String(item))).filter(Boolean).slice(0, 10) : []);
  const added = lines(body.added);
  const removed = lines(body.removed);
  const pending = lines(body.pending);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(body.day ?? "")) ? String(body.day) : "";
  if (!added.length && !removed.length && !pending.length) return null;
  const parts = [
    added.length ? `Новые уроки:\n${added.map((item) => `+ ${item}`).join("\n")}` : "",
    removed.length ? `Убраны:\n${removed.map((item) => `− ${item}`).join("\n")}` : "",
    pending.length ? `Ждут вас (про цены или обещания, Gene их не видит):\n${pending.map((item) => `? ${item}`).join("\n")}` : "",
    day ? `Откатить этот день можно одной командой (${day}).` : "",
  ].filter(Boolean);
  return { title: `Gene выучил за ${day || "день"}: +${added.length}, −${removed.length}`, message: parts.join("\n\n") };
}
