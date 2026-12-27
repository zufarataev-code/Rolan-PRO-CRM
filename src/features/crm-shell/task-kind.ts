import { DIRECTION_ALIASES, DIRECTIONS, type DirectionKey } from "@/features/legacy-crm/entity-tokens";

/** What the person has to do. Colour and icon follow this, and the word is always shown. */
export type TaskKind = "call" | "email" | "film" | "measure" | "install" | "claim" | "other";

export const TASK_KIND: Record<TaskKind, { label: string; tone: string }> = {
  call: { label: "Звонок", tone: "call" },
  email: { label: "Письмо", tone: "email" },
  film: { label: "Плёнка", tone: "film" },
  measure: { label: "Замер", tone: "measure" },
  install: { label: "Монтаж", tone: "install" },
  claim: { label: "Рекламация", tone: "claim" },
  other: { label: "Задача", tone: "other" },
};

const CALL = /позвон|перезвон|звонок|звонк|созвон|связаться|набрать|\bcall\b/i;
const EMAIL = /письм|email|e-mail|почт|\bmail\b|написать/i;
const FILM = /заказ\w*\s+плён|плёнк|film order|purchase|закуп/i;
const MEASURE = /замер|measure/i;
const INSTALL = /монтаж|install/i;
const CLAIM = /рекламац|претенз|claim/i;

/** Kind from the title, notes and source. A call wins: many call tasks also name the client or the project. */
export function taskKindOf(task: { title?: string; notes?: string; source?: string; call?: boolean }): TaskKind {
  const text = `${task.title || ""} ${task.notes || ""} ${task.source || ""}`;
  if (task.call || CALL.test(text) || /^lead_/.test(task.source || "")) return "call";
  if (CLAIM.test(text)) return "claim";
  if (EMAIL.test(text)) return "email";
  if (FILM.test(text) || /purchase|film/.test(task.source || "")) return "film";
  if (MEASURE.test(text)) return "measure";
  if (INSTALL.test(text)) return "install";
  return "other";
}

export function directionKeyOf(value: string): DirectionKey | null {
  return DIRECTION_ALIASES[value] ?? (value in DIRECTIONS ? (value as DirectionKey) : null);
}

export function directionTone(value: string) {
  const key = directionKeyOf(value);
  return key ? { key, ...DIRECTIONS[key] } : null;
}

export type TasksVariant = "a" | "b" | "c";

/** Review switch: `?tasksVariant=a|b|c`. Anything else, including a missing value, is the recommended C. */
export function tasksVariantOf(value: string | null | undefined): TasksVariant {
  const key = String(value || "").toLowerCase();
  return key === "a" || key === "b" || key === "c" ? key : "c";
}
