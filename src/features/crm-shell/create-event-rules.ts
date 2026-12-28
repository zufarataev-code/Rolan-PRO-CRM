import { CALENDAR_KIND_COLORS } from "@/features/crm-shell/calendar";
import type { CrmProjectsBoard } from "@/features/crm-shell/types";

/** The same list as «Создать событие» inside the project (private/legacy/calendar-events.js), in the calendar's colours. */
export const CREATE_EVENT_TYPES = [
  { id: "consultation", title: "Консультация", color: CALENDAR_KIND_COLORS.consultation },
  { id: "measure", title: "Замер", color: CALENDAR_KIND_COLORS.measure },
  { id: "extra", title: "Доп. замер", color: CALENDAR_KIND_COLORS.measure },
  { id: "install", title: "Монтаж", color: CALENDAR_KIND_COLORS.install },
  { id: "complaint", title: "Рекламация", color: CALENDAR_KIND_COLORS.complaint },
] as const;

export type EventProject = { id: string; client: string; number: string; address: string };

const plain = (value: string) => value.toLowerCase().replace(/ё/g, "е");

/** Every typed word must be in the client, the number or the address. With nothing typed the first projects of the board stand. */
export function findEventProjects(board: Pick<CrmProjectsBoard, "columns"> | null, query: string, limit = 6): EventProject[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  const found: EventProject[] = [];
  const seen = new Set<string>();
  for (const column of board?.columns ?? []) {
    for (const card of column.cards) {
      if (seen.has(card.id)) continue;
      const line = plain(`${card.client} ${card.number} ${card.address}`);
      if (!words.every((word) => line.includes(word))) continue;
      seen.add(card.id);
      found.push({ id: card.id, client: card.client, number: card.number, address: card.address });
      if (found.length === limit) return found;
    }
  }
  return found;
}
