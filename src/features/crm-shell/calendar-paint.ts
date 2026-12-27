import {
  calendarColorLegend,
  eventKindColor,
  serviceColor,
  uniqueMarks,
  workChipColor,
  type ColorMark,
} from "@/features/legacy-crm/service-colors";
import type { CrmCalendar, CrmCalendarEvent } from "@/features/crm-shell/types";

type CatalogOffering = { id?: unknown; name?: unknown; direction?: unknown; active?: unknown };

type ServiceHint = {
  offeringId?: string;
  name?: string;
  direction?: string;
  workKind?: string;
};

function hintsOf(event: CrmCalendarEvent): ServiceHint[] {
  if (Array.isArray(event.services) && event.services.length) return event.services;
  if (event.service || event.offeringId || event.direction || event.workKind) {
    return [{ offeringId: event.offeringId, name: event.service, direction: event.direction, workKind: event.workKind }];
  }
  return [];
}

function marksFor(event: CrmCalendarEvent): ColorMark[] {
  const hints = hintsOf(event);
  if (event.kind !== "install") {
    const kind: ColorMark = { id: `kind-${event.kind}`, title: event.title || event.kind, color: eventKindColor(event.kind) };
    const extra = hints.map((hint) => serviceColor({ ...hint, kind: event.kind }));
    return uniqueMarks([kind, ...extra]);
  }
  if (!hints.length) {
    return [{ id: "kind-install", title: event.service || event.title || "Монтаж", color: workChipColor(event.workKind || "film") }];
  }
  return uniqueMarks(hints.map((hint) => serviceColor({ ...hint, kind: "install" })));
}

/** Paint one calendar event from the shared service palette. */
export function paintCalendarEvent(event: CrmCalendarEvent): CrmCalendarEvent {
  const marks = marksFor(event);
  return { ...event, marks, color: marks[0]?.color || event.color };
}

export function paintCalendar(data: CrmCalendar, offerings: CatalogOffering[] = []): CrmCalendar {
  return {
    ...data,
    events: data.events.map(paintCalendarEvent),
    legend: calendarColorLegend(offerings),
  };
}
