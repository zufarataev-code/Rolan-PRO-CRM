import type { CrmCalendarEvent } from "@/features/crm-shell/types";
import { safeCalendarReturnTo } from "./calendar-view";
import { crmProjectOpenHref } from "@/features/crm-shell/return-to";

export type CalendarViewerRole = "owner" | "manager" | "installer" | "measurer";

/** Every calendar surface opens the project itself, never the measurements list or form. */
export function calendarEventHref(event: Pick<CrmCalendarEvent, "projectId" | "consultationId" | "leadId"> & { kind?: string }, role: CalendarViewerRole, from = "/crm/calendar") {
  const field = role === "installer" || role === "measurer";
  const fieldReturn = safeCalendarReturnTo(from);
  const legacy = "/legacy-crm" + (fieldReturn ? "?returnTo=" + encodeURIComponent(fieldReturn) : "");
  if (event.kind === "task" && field) return `${legacy}#/tasks`;
  if (event.kind === "task" && !event.projectId) return "/crm/tasks";
  if (!event.projectId) {
    if (field) return event.consultationId ? `${legacy}#/consultation/${encodeURIComponent(event.consultationId)}` : "";
    return event.leadId ? `/crm/leads#show=${encodeURIComponent(event.leadId)}` : "";
  }
  return field ? `${legacy}#/order/${encodeURIComponent(event.projectId)}/card` : crmProjectOpenHref(event.projectId, from);
}

/** An address of the working CRM: one page, its sections differ only by «#…» (see CrmLink). */
export function opensWorkingCrm(href: string) {
  return /^\/legacy-crm(?:[?#]|$)/.test(href);
}

/** Events in the order they happen. */
export function sortByTime<T extends Pick<CrmCalendarEvent, "at">>(events: T[]) {
  return [...events].sort((a, b) => a.at.localeCompare(b.at));
}

/** Google Maps allows nine stops between the start and the end of a link. */
const MAX_WAYPOINTS = 9;

/**
 * «Маршрут дня»: a Google Maps driving route from the office through the day's
 * addresses in time order — the same link the working calendar builds. Empty
 * when the day has no address.
 */
export function routeHref(office: string, events: Pick<CrmCalendarEvent, "at" | "address">[]) {
  const stops: string[] = [];
  for (const event of sortByTime(events)) {
    const address = event.address.trim();
    if (address && stops[stops.length - 1] !== address) stops.push(address);
  }
  if (!stops.length) return "";
  const start = office.trim();
  const destination = stops[stops.length - 1];
  const middle = stops.slice(0, -1).slice(0, MAX_WAYPOINTS);
  const params = new URLSearchParams({ api: "1", destination, travelmode: "driving" });
  if (start) params.set("origin", start);
  if (middle.length) params.set("waypoints", middle.join("|"));
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}
