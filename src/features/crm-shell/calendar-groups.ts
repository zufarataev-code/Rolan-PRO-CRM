/**
 * Compact calendar cards: one project per day. The working calendar still
 * emits one event per service, so the map, filters and opening a service stay
 * per visit. The screen groups the install services of one project on one day.
 */

import type { CrmCalendarEvent } from "./types";

export type CalendarProjectCard = {
  key: string;
  day: string;
  projectId: string;
  number: string;
  client: string;
  city: string;
  startTime: string;
  endTime: string;
  lead: boolean;
  leadId: string;
  events: CrmCalendarEvent[];
};

const timeValue = (value: string) => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value || "");
  return match ? Number(match[1]) * 60 + Number(match[2]) : 0;
};

/** «1 услуга», «3 услуги», «5 услуг». */
export function calendarServiceCountLabel(count: number) {
  const n = Math.abs(count) % 100;
  const last = n % 10;
  if (n > 10 && n < 20) return `${count} услуг`;
  if (last === 1) return `${count} услуга`;
  if (last >= 2 && last <= 4) return `${count} услуги`;
  return `${count} услуг`;
}

export function calendarClientShort(name: string) {
  const text = String(name || "").trim() || "Без клиента";
  const parts = text.split(/\s+/).filter(Boolean);
  if (parts.length <= 2) return text;
  return parts[0];
}

export function calendarServiceChip(event: Pick<CrmCalendarEvent, "service" | "title" | "qty" | "unit" | "note">) {
  const service = String(event.service || "").trim();
  const note = String(event.note || "").trim();
  const title = String(event.title || "").trim();
  // Production stages put the stage name in note and leave service empty. The generic title is «Монтаж».
  const name = service || (note && note !== title ? note : "") || title || note || "Работа";
  const qty = Number(event.qty) || 0;
  if (!(qty > 0)) return name;
  const unit = event.unit === "sqft" || event.unit === "sq ft" ? "sq ft" : String(event.unit || "").trim();
  const amount = Number.isInteger(qty) ? String(qty) : String(Math.round(qty));
  return unit ? `${name} ${amount} ${unit}` : `${name} ${amount}`;
}

export function calendarTimeRange(start: string, end: string) {
  if (start && end && end !== start) return `${start}–${end}`;
  return start || end || "";
}

function cardKey(event: CrmCalendarEvent) {
  if (event.lead || !event.projectId) return `event:${event.id}`;
  if (event.kind === "install") return `project:${event.projectId}:${event.day}:install`;
  return `event:${event.id}`;
}

/** Install services of one project on one day become one card. Leads and other visits stay their own card. */
export function groupCalendarDay(events: CrmCalendarEvent[]): CalendarProjectCard[] {
  const cards: CalendarProjectCard[] = [];
  const index = new Map<string, CalendarProjectCard>();
  for (const event of events) {
    const key = cardKey(event);
    const existing = index.get(key);
    if (existing) {
      existing.events.push(event);
      continue;
    }
    const card: CalendarProjectCard = {
      key,
      day: event.day,
      projectId: event.projectId,
      number: event.number,
      client: event.client,
      city: event.city || "",
      startTime: event.time,
      endTime: event.endTime || "",
      lead: Boolean(event.lead),
      leadId: event.leadId || "",
      events: [event],
    };
    index.set(key, card);
    cards.push(card);
  }
  for (const card of cards) {
    card.events.sort((a, b) => timeValue(a.time) - timeValue(b.time) || a.id.localeCompare(b.id));
    card.startTime = card.events[0]?.time || "";
    const ends = card.events.map((event) => event.endTime || event.time).filter(Boolean);
    card.endTime = ends.sort((a, b) => timeValue(a) - timeValue(b)).at(-1) || "";
    card.number = card.events.find((event) => event.number)?.number || card.number;
    card.client = card.events.find((event) => event.client)?.client || card.client;
    card.city = card.events.find((event) => event.city)?.city || card.city;
  }
  return cards.sort((a, b) => timeValue(a.startTime) - timeValue(b.startTime) || a.key.localeCompare(b.key));
}
