/**
 * Owner, 2026-12-26 and 2026-12-28: what the senior installer does on site, in order. The client is warned, he comes in with
 * shoe covers on, walks round with the owner or a representative, accepts the glass before any work (chips go to the
 * manager at once), asks before he moves anything, covers the floor and the furniture by the windows, puts the tools on the
 * film, and at the end shows the work, says thank you and asks for a review. A step is a record, never a lock: no step
 * holds up his work or his pay.
 */
export const SITE_STEPS = [
  { code: "call", when: "before", answers: ["company", "manager"] },
  { code: "shoes", when: "before", answers: [] },
  { code: "walk", when: "before", answers: ["owner", "person", "nobody"] },
  { code: "glass", when: "before", answers: ["clean", "marked"] },
  { code: "move", when: "before", answers: ["yes", "nothing", "no", "away"] },
  { code: "floor", when: "before", answers: [] },
  { code: "show", when: "after", answers: ["accepted", "remarks", "absent"] },
  { code: "thanks", when: "after", answers: ["asked", "absent"] },
] as const;
export type SiteStepCode = (typeof SITE_STEPS)[number]["code"];
export type SiteStep = { step: SiteStepCode; answer: string | null; note: string | null; at: string };
export type SiteStepInput = { step: SiteStepCode; answer: string | null; note: string | null; done: boolean };

/** These answers mean nothing without the words: where the scratch is, what the client did not like. */
const NEEDS_NOTE = new Set(["marked", "remarks"]);

/** What he pressed, checked. A string is the sentence for him. */
export function readSiteStep(body: Record<string, unknown>): SiteStepInput | string {
  const step = SITE_STEPS.find((item) => item.code === body.step);
  if (!step) return "Не понял, какой это шаг.";
  if (body.done === false) return { step: step.code, answer: null, note: null, done: false };
  const answers: readonly string[] = step.answers;
  const answer = typeof body.answer === "string" && answers.includes(body.answer) ? body.answer : null;
  if (answers.length && !answer) return "Выбери ответ.";
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) || null : null;
  if (answer && NEEDS_NOTE.has(answer) && !note) return answer === "marked" ? "Напиши, где и что на стекле." : "Напиши, что сказал клиент.";
  return { step: step.code, answer, note, done: true };
}

/** One line per step, in the order of work: the newest press counts, the older ones stay in the table. */
export function latestSteps(rows: readonly SiteStep[]): SiteStep[] {
  const last = new Map<SiteStepCode, SiteStep>();
  for (const row of rows) if (!last.has(row.step) || last.get(row.step)!.at <= row.at) last.set(row.step, row);
  return SITE_STEPS.flatMap((item) => (last.has(item.code) ? [last.get(item.code)!] : []));
}
