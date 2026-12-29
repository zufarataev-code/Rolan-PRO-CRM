/**
 * Owner, 2026-12-19: «в задачах пишется, что нужно сделать, но нет ссылки на клиента. В задаче, если написано
 * позвонить клиенту, то тут уже логично нужно нажать и перейти». The pieces of a task row that open what the task
 * is about and ring the number on it. The working CRM's own read model (crmShellTasks) says which client, lead,
 * project and cold contact a task belongs to; this file only completes it and builds the links.
 */
import type { CrmTaskRow } from "@/features/crm-shell/types";

export type TaskLead = { id: string; name: string; phone: string | null };

/**
 * A lead's task written before the task kept the lead's phone gets the phone from the lead itself (PostgreSQL).
 * Rows that already have a phone, and leads that are gone, stay as they are.
 */
export function fillLeadPhones<T extends Pick<CrmTaskRow, "leadId" | "phone">>(rows: T[], leads: TaskLead[]): T[] {
  const byId = new Map(leads.map((lead) => [lead.id, lead]));
  return rows.map((row) => {
    if (row.phone || !row.leadId) return row;
    const phone = byId.get(row.leadId)?.phone?.trim();
    return phone ? { ...row, phone } : row;
  });
}

/** Lead ids the tasks still need a phone for. */
export function leadIdsWithoutPhone(rows: Array<Pick<CrmTaskRow, "leadId" | "phone">>) {
  return [...new Set(rows.filter((row) => row.leadId && !row.phone).map((row) => row.leadId))];
}

/** A lead opens in «Новые лиды», scrolled to its card (the page reads #show=<id>). */
export function leadHref(leadId: string) {
  return `/crm/leads#show=${encodeURIComponent(leadId)}`;
}

/** A project opens on its own card. */
export function projectHref(projectId: string) {
  return `/crm/projects/${encodeURIComponent(projectId)}`;
}

/** One letter in «Почта», opened by its id however old it is. */
export function mailHref(messageId: string) {
  return `/crm/mail?message=${encodeURIComponent(messageId)}`;
}

/** The number for tel:, kept with its leading + so the phone dials it as written. */
export function telHref(phone: string) {
  const plus = phone.trim().startsWith("+");
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 7) return "";
  return `tel:${plus ? "+" : ""}${digits}`;
}

/** #show=<id> on «Новые лиды»: the lead to scroll to, or "". */
export function leadToShow(hash: string) {
  const match = /^#show=(.+)$/.exec(hash);
  if (!match) return "";
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}
