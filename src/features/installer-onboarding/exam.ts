/**
 * Экзамен курса монтажника. Вопросы, порядок вариантов и проверка живут на сервере:
 * в браузер уходит только текст, верный ответ туда не попадает.
 */
import { COURSE_LESSON_IDS, EXAM_PASS_PERCENT, EXAM_QUESTIONS_PER_LESSON, INSTALLER_COURSE } from "./course";

/** What is stored for the open exam: the question and how its options stand on the screen. */
export type AttemptItem = { id: string; order: number[] };
type Random = () => number;

const QUESTIONS = new Map(INSTALLER_COURSE.flatMap((lesson) => lesson.questions.map((question) => [question.id, { lesson, question }] as const)));

function shuffled<T>(items: readonly T[], random: Random): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

/** The exam opens only after every lesson was read. */
export function allLessonsRead(read: readonly string[]) {
  return COURSE_LESSON_IDS.every((id) => read.includes(id));
}

/** Some questions of every lesson, so no topic can be skipped; the lessons keep their order. */
export function newAttempt(random: Random = Math.random): AttemptItem[] {
  return INSTALLER_COURSE.flatMap((lesson) =>
    shuffled(lesson.questions, random)
      .slice(0, EXAM_QUESTIONS_PER_LESSON)
      .map((question) => ({ id: question.id, order: shuffled(question.options.map((_, index) => index), random) })),
  );
}

/** The stored attempt, or null when it does not fit the course any more (then a new one is issued). */
export function readAttempt(value: unknown): AttemptItem[] | null {
  if (!Array.isArray(value) || !value.length) return null;
  const items = value as Partial<AttemptItem>[];
  const valid = items.every((item) => {
    const known = QUESTIONS.get(String(item?.id));
    return known && Array.isArray(item.order) && [...item.order].sort().join() === known.question.options.map((_, index) => index).join();
  });
  return valid ? (items as AttemptItem[]) : null;
}

/** The exam as the installer sees it: no right answers. */
export function publicAttempt(attempt: readonly AttemptItem[]) {
  return attempt.map((item) => {
    const { lesson, question } = QUESTIONS.get(item.id)!;
    return { id: item.id, lesson: lesson.title, q: question.q, options: item.order.map((index) => question.options[index]) };
  });
}

/** `answers` = position on the screen by question id. Returns null while something is unanswered. */
export function gradeAttempt(attempt: readonly AttemptItem[], answers: Record<string, unknown>) {
  const mistakes: { q: string; explain: string; lessonId: string; lesson: string }[] = [];
  for (const item of attempt) {
    const position = answers[item.id];
    if (typeof position !== "number" || !Number.isInteger(position) || position < 0 || position >= item.order.length) return null;
    const { lesson, question } = QUESTIONS.get(item.id)!;
    if (item.order[position] !== question.correct) mistakes.push({ q: question.q, explain: question.explain, lessonId: lesson.id, lesson: lesson.title });
  }
  const total = attempt.length;
  const correct = total - mistakes.length;
  const score = Math.round((correct / total) * 100);
  // Compared before rounding: 79.6 % is not a pass.
  return { total, correct, score, passed: correct * 100 >= EXAM_PASS_PERCENT * total, mistakes };
}
