"use client";

import Link from "next/link";
import { useMemo, useState, type CSSProperties } from "react";
import { ChevronLeftIcon, ChevronRightIcon, MapIcon, MapPinIcon, UsersIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { CalendarMap } from "@/features/crm-shell/calendar-map";
import { CALENDAR_KINDS, CALENDAR_WORK_LEGEND, INSTALLER_WORK_CHIPS, INSTALLER_WORK_LABELS, calendarDays, calendarEventColor, dayParts, eventMinutes, groupCalendarDay, installerCalendarEvents, installerEventWorkKinds, installerJobWorkCounts, rangeLabel, serviceCountLabel, shiftAnchor, todayKey, weekBlockLabel, weekGridHours, weekGridLanes, WEEK_GRID_BLOCK_MINUTES, type CalendarMode } from "@/features/crm-shell/calendar";
import { crmProjectOpenHref } from "@/features/crm-shell/return-to";
import type { CrmCalendar, CrmCalendarEvent } from "@/features/crm-shell/types";
import { LoadError, LoadingBlock, PageHeader } from "@/features/crm-shell/ui";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import { useCrmRole } from "@/features/crm-shell/shell";
import { useViewerToday } from "@/features/crm-shell/use-viewer-today";
import { cn } from "@/lib/utils";

/** The kind's colour as the tile's variable: the glow, frame, dot and bar of the event all take it. */
const kindStyle = (color: string) => ({ "--crm-cal": color }) as CSSProperties;

const eventPeople = (event: CrmCalendarEvent) => (event.people ? event.people.split(/,\s*/).filter(Boolean) : []);

/** Where a tap leads. A consultation booked from a lead opens that lead; the kanban shows projects only. */
function eventHref(event: CrmCalendarEvent) {
  // Installers and measurers work in their own project screens; the office opens the project in /crm.
  const role = typeof document !== "undefined" ? document.querySelector(".rp-crm")?.getAttribute("data-rp-crm-role") : "";
  const field = role === "installer" || role === "measurer";
  if (!event.projectId) {
    // The leads screen is office-only: a measurer opens the booked consultation in his own screens instead.
    if (field) return event.consultationId ? `/legacy-crm#/consultation/${encodeURIComponent(event.consultationId)}` : "";
    return event.leadId ? `/crm/leads#show=${encodeURIComponent(event.leadId)}` : "";
  }
  return field ? `/legacy-crm#/order/${encodeURIComponent(event.projectId)}` : crmProjectOpenHref(event.projectId, typeof window === "undefined" ? "/crm/calendar" : window.location.pathname + window.location.search);
}

/** The large card of one visit: time, type, the whole client name, the people and the address. Nothing is cut. */
function WorkTags({ event }: { event: CrmCalendarEvent }) {
  const kinds = installerEventWorkKinds(event);
  if (!kinds.length) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {kinds.map((kind) => (
        <span key={kind} className="crm-cal-chip rounded border px-1.5 py-0.5 text-[11px] font-semibold">{INSTALLER_WORK_LABELS[kind] || kind}</span>
      ))}
    </div>
  );
}

function EventCard({ event, installer = false }: { event: CrmCalendarEvent; installer?: boolean }) {
  const body = (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <b className="crm-cal-event-kind min-w-0 text-xs">
          {event.lead ? "Лид · " : ""}{event.title || event.service}
        </b>
        <span className="shrink-0 text-xs font-semibold tabular-nums">{event.time}</span>
      </div>
      <div className="mt-0.5 text-sm font-semibold wrap-anywhere">{event.client}</div>
      {installer ? <WorkTags event={event} /> : null}
      {event.note ? <div className="text-muted-foreground text-xs wrap-anywhere">{event.note}</div> : null}
      <div className="mt-1 flex flex-wrap gap-1">
        {eventPeople(event).map((person) => (
          <span key={person} className="crm-cal-chip inline-flex max-w-full items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-semibold">
            <UsersIcon className="size-3 shrink-0" />
            <span className="min-w-0 wrap-anywhere">{person}</span>
          </span>
        ))}
        {event.address ? (
          <span className="crm-cal-chip inline-flex max-w-full items-center gap-1 rounded border px-1.5 py-0.5 text-[11px]">
            <MapPinIcon className="size-3 shrink-0" />
            <span className="min-w-0 wrap-anywhere">{event.address}</span>
          </span>
        ) : null}
      </div>
    </>
  );
  // Owner, 2026-12-17: each kind its own colour, as the square glowing tiles of the main screen.
  const className = "bg-card crm-cal-event";
  const style = kindStyle(calendarEventColor(event));
  const href = eventHref(event);
  return href ? <Link href={href} className={className} style={style}>{body}</Link> : <div className={className} style={style}>{body}</div>;
}

function crewInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "";
  if (parts.length === 1) return parts[0].slice(0, 2);
  return `${parts[0][0] ?? ""}${parts[parts.length - 1][0] ?? ""}`;
}

/** One service inside its project's group: a compact row. The client stands once, in the head of the group. */
function ServiceRow({ event, installer = false }: { event: CrmCalendarEvent; installer?: boolean }) {
  const people = eventPeople(event);
  // A production stage has no service name: its own title comes in the note.
  const name = event.service || (event.kind === "install" && event.note) || event.title;
  const tip = [event.time, name, event.note === name ? "" : event.note, event.client, event.people, event.address].filter(Boolean).join(" · ");
  return (
    <Link href={eventHref(event)} className="crm-cal-row" style={kindStyle(calendarEventColor(event))} title={tip}>
      <span className="crm-cal-row-time">{event.time}</span>
      <span className="crm-cal-row-kind">{name}{installer ? installerEventWorkKinds(event).map((kind) => ` · ${INSTALLER_WORK_LABELS[kind] || kind}`).join("") : ""}</span>
      {people.length ? (
        <span className="crm-cal-row-crew" aria-hidden="true">
          {people.slice(0, 3).map((person) => (
            <i key={person}>{crewInitials(person)}</i>
          ))}
        </span>
      ) : null}
    </Link>
  );
}

/** Several services of one project on one day: one frame with the project, a compact row for each service. */
function ProjectGroup({ events, installer = false }: { events: CrmCalendarEvent[]; installer?: boolean }) {
  const { client, address } = events[0];
  return (
    <section className="bg-card crm-cal-event crm-cal-group" aria-label={`${client}, ${serviceCountLabel(events.length)}`}>
      <div className="text-sm font-semibold wrap-anywhere">{client}</div>
      <div className="text-muted-foreground text-xs">{serviceCountLabel(events.length)}</div>
      <div className="crm-cal-group-rows">
        {events.map((event) => (
          <ServiceRow key={event.id} event={event} installer={installer} />
        ))}
      </div>
      {address ? (
        <div className="mt-1.5 flex items-center gap-1 text-[11px]">
          <MapPinIcon className="size-3 shrink-0" />
          <span className="min-w-0 wrap-anywhere">{address}</span>
        </div>
      ) : null}
    </section>
  );
}

/** The cards of a day, the same in the day, the week and under the month. */
function DayCards({ events, className, installer = false }: { events: CrmCalendarEvent[]; className?: string; installer?: boolean }) {
  if (!events.length) return null;
  return (
    <div className={cn("grid grid-cols-[minmax(0,1fr)] items-start gap-2", className)}>
      {groupCalendarDay(events).map((group) =>
        group.length > 1 ? <ProjectGroup key={group[0].id} events={group} installer={installer} /> : <EventCard key={group[0].id} event={group[0]} installer={installer} />,
      )}
    </div>
  );
}

const HOUR_PX = 44;
const WEEK_COLUMNS = "1.4rem repeat(7, minmax(0, 1fr))";

/**
 * The week on a phone: all seven days at once, by the hour, as the week view of a phone's calendar.
 * Owner, 2026-12-26: «Зачем ты сделал недельный календарь вид как у дневного?» and, on day columns that
 * scroll sideways, «Ты прикалываешься?». Each visit is a block in its kind's colour; a tap opens it, a tap on
 * a day's head opens that day. Visits that overlap stand side by side; visits without a time stand on top.
 */
function PhoneWeek({ days, byDay, today, onOpenDay }: { days: string[]; byDay: Map<string, CrmCalendarEvent[]>; today: string; onOpenDay: (day: string) => void }) {
  const columns = days.map((day) => (byDay.get(day) ?? []).map((event) => ({ item: event, start: eventMinutes(event.time) })));
  const { start, end } = weekGridHours(columns.flat().map((entry) => entry.start));
  const hours = Array.from({ length: end - start }, (_, index) => start + index);
  const untimed = columns.map((list) => list.filter((entry) => entry.start === null).map((entry) => entry.item));
  const anyUntimed = untimed.some((list) => list.length);
  return (
    <div className="crm-wk lg:hidden" aria-label="Неделя по часам">
      <div className="crm-wk-head grid" style={{ gridTemplateColumns: WEEK_COLUMNS }}>
        <span />
        {days.map((day, index) => {
          const parts = dayParts(day);
          return (
            <button
              key={day}
              type="button"
              className="crm-wk-day"
              aria-current={day === today ? "date" : undefined}
              aria-label={`${parts.long}, событий: ${columns[index].length}. Открыть день`}
              onClick={() => onOpenDay(day)}
            >
              <span className="crm-wk-wd">{parts.weekday}</span>
              <span className="crm-wk-num">{parts.day}</span>
            </button>
          );
        })}
      </div>
      {anyUntimed ? (
        <div className="crm-wk-allday grid" style={{ gridTemplateColumns: WEEK_COLUMNS }}>
          <span className="crm-wk-hour">без<br />вр.</span>
          {untimed.map((list, index) => (
            <div key={days[index]} className="crm-wk-allday-col">
              {list.slice(0, 2).map((event) => (
                <WeekBlock key={event.id} event={event} label={weekBlockLabel(event.client || event.title, 2)} />
              ))}
              {list.length > 2 ? (
                <button type="button" className="crm-wk-more" onClick={() => onOpenDay(days[index])}>+{list.length - 2}</button>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
      <div className="crm-wk-body grid" style={{ gridTemplateColumns: WEEK_COLUMNS, height: hours.length * HOUR_PX }}>
        <div className="crm-wk-gutter">
          {hours.map((hour, index) => (
            <span key={hour} className="crm-wk-hour" style={{ top: index * HOUR_PX }}>{hour}</span>
          ))}
        </div>
        {days.map((day, index) => (
          <div key={day} className="crm-wk-col" data-day={day} data-today={day === today ? "" : undefined}>
            {weekGridLanes(columns[index].filter((entry): entry is { item: CrmCalendarEvent; start: number } => entry.start !== null)).map((block) => (
              <WeekBlock
                key={block.item.id}
                event={block.item}
                label={weekBlockLabel(block.item.client || block.item.title, block.lanes)}
                narrow={block.lanes > 1}
                style={{
                  top: ((block.start - start * 60) / 60) * HOUR_PX,
                  height: (WEEK_GRID_BLOCK_MINUTES / 60) * HOUR_PX - 2,
                  left: `${(block.lane / block.lanes) * 100}%`,
                  width: `calc(${100 / block.lanes}% - 2px)`,
                }}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** One visit on the phone week: a block in its kind's colour, the same tap target as its card. */
function WeekBlock({ event, label, style, narrow = false }: { event: CrmCalendarEvent; label: string; style?: CSSProperties; narrow?: boolean }) {
  const name = event.service || (event.kind === "install" && event.note) || event.title;
  const tip = [event.time, name, event.client, event.people, event.address].filter(Boolean).join(" · ");
  const className = cn("crm-wk-block", narrow && "crm-wk-narrow");
  const blockStyle = { ...kindStyle(calendarEventColor(event)), ...style };
  const href = eventHref(event);
  // A word a line, cut at the block's edge: a phone calendar's week view does the same.
  const lines = label.split(/\s+/).filter(Boolean).slice(0, 3).map((word, index) => <span key={index} className="crm-wk-line">{word}</span>);
  return href ? (
    <Link href={href} className={className} style={blockStyle} title={tip} aria-label={tip}>{lines}</Link>
  ) : (
    <div className={className} style={blockStyle} title={tip} aria-label={tip}>{lines}</div>
  );
}

const MAP_PREF = "rp-crm-calendar-map";

/**
 * The map is open on a computer and closed on a phone, unless this person chose before: the choice is kept.
 * Owner, 2026-12-21: «в мобильной версии нужна возможность скрыть карту» — on a phone the map pushed the cards
 * off the screen.
 */
function readShowMap() {
  try {
    const saved = window.localStorage.getItem(MAP_PREF);
    if (saved === "0" || saved === "1") return saved === "1";
  } catch {
    /* no saved choice */
  }
  try {
    return window.matchMedia("(min-width: 1024px)").matches;
  } catch {
    return true;
  }
}

export default function CrmCalendarPage() {
  // The week on the screen is the viewer's week, so it is drawn only in the browser.
  const viewerToday = useViewerToday();
  if (!viewerToday) {
    return (
      <>
        <PageHeader title="Календарь" loading />
        <LoadingBlock />
      </>
    );
  }
  return <CalendarScreen initialToday={viewerToday} />;
}

function CalendarScreen({ initialToday }: { initialToday: string }) {
  const [mode, setMode] = useState<CalendarMode>("week");
  const [anchor, setAnchor] = useState(initialToday);
  const [selected, setSelected] = useState(initialToday);
  const role = useCrmRole();
  const [kind, setKind] = useState("all");
  const installer = role === "installer";
  const [showMap, setShowMap] = useState(readShowMap);
  const [mapScope, setMapScope] = useState<"period" | "day">("period");
  const days = useMemo(() => calendarDays(anchor, mode), [anchor, mode]);
  // The projects period/stage/tag filter stays on the projects «Список».
  // The calendar keeps its own day / week / month and kind tiles, and does not
  // inherit a hidden projects filter from the URL or from this browser.
  const { data, error, loading, reload } = useCrmData<CrmCalendar>(`/api/v1/crm-ui/calendar?from=${days[0]}&to=${days[days.length - 1]}`);
  const today = data?.today ?? todayKey();

  const visibleEvents = useMemo(() => (installer ? installerCalendarEvents(data?.events ?? []) : (data?.events ?? [])), [data, installer]);
  const byDay = useMemo(() => {
    const map = new Map<string, CrmCalendarEvent[]>();
    for (const event of visibleEvents) {
      if (installer) {
        if (kind !== "all" && !(installerEventWorkKinds(event) as string[]).includes(kind)) continue;
      } else if (kind !== "all" && event.kind !== kind) continue;
      map.set(event.day, [...(map.get(event.day) ?? []), event]);
    }
    return map;
  }, [visibleEvents, kind, installer]);
  const total = [...byDay.values()].reduce((sum, list) => sum + list.length, 0);
  const kindCount = (id: string) => visibleEvents.filter((event) => id === "all" || event.kind === id).length;
  const workCounts = installerJobWorkCounts(visibleEvents);
  const selectedDay = days.includes(selected) ? selected : days.includes(today) ? today : days[0];

  const periodEvents = useMemo(() => [...byDay.values()].flat(), [byDay]);
  const dayEvents = useMemo(() => byDay.get(selectedDay) ?? [], [byDay, selectedDay]);
  const toggleMap = () => {
    setShowMap(!showMap);
    try {
      window.localStorage.setItem(MAP_PREF, showMap ? "0" : "1");
    } catch {
      /* the choice is only remembered where the browser allows it */
    }
  };

  // Owner, 2026-12-20: «неделя — 7 дней, 7 столбцов, в каждом карточки: консультации, замеры, монтажи;
  // в дне — карточки дня». The week is a board of seven day columns on every screen, the day its own cards.
  // Owner, 2026-12-26: «зачем ты сделал недельный календарь вид как у дневного» — on a phone the week is
  // all seven days at once by the hour (PhoneWeek), never one long list like the day view.
  const chooseMode = (next: CalendarMode) => {
    if (next === mode) return;
    if (next === "day") setAnchor(selectedDay);
    else if (mode === "day") setSelected(anchor);
    setMode(next);
  };
  const move = (direction: 1 | -1) => setAnchor(shiftAnchor(anchor, mode, direction));
  const openDay = (day: string) => {
    setAnchor(day);
    setSelected(day);
    setMode("day");
  };
  const goToday = () => {
    setAnchor(todayKey());
    setSelected(todayKey());
  };

  return (
    <div className={cn("crm-projects-skin", mode === "week" && "crm-cal-week")}>
      {/* The map button lives once, over the map, on every screen: the top bar is not shown on a phone. */}
      <PageHeader title="Календарь" sub={`${rangeLabel(days, anchor, mode)} · событий: ${total}`} loading={loading} onReload={() => void reload()} />

      {/* On a phone the arrows, «Сегодня» and the period fit in one row (Owner, 2026-12-21: «всё большое»). */}
      <div className={cn("mb-2 flex items-center gap-2", installer ? "crm-cal-installer-bar flex-nowrap" : "flex-wrap")}>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon-sm" className="sm:size-9" aria-label="Назад" onClick={() => move(-1)}>
            <ChevronLeftIcon />
          </Button>
          <Button variant="outline" size="sm" className="sm:h-9 sm:px-4" onClick={goToday}>
            Сегодня
          </Button>
          <Button variant="outline" size="icon-sm" className="sm:size-9" aria-label="Вперёд" onClick={() => move(1)}>
            <ChevronRightIcon />
          </Button>
        </div>
        <div className="bg-muted ml-auto flex rounded-lg p-0.5 sm:p-1" role="group" aria-label="Период">
          {(["day", "week", "month"] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={mode === value}
              onClick={() => chooseMode(value)}
              className={cn("min-h-7 rounded-md px-2 text-xs font-semibold sm:min-h-8 sm:px-3 sm:text-sm", mode === value ? "bg-card shadow-xs" : "text-muted-foreground")}
            >
              {value === "day" ? "День" : value === "week" ? "Неделя" : "Месяц"}
            </button>
          ))}
        </div>
      </div>

      {installer ? (
        <div className="crm-cal-kinds crm-cal-work-chips mb-2" aria-label="Тип работы">
          {INSTALLER_WORK_CHIPS.map((chip) => (
            <button
              key={chip.id}
              type="button"
              aria-pressed={kind === chip.id}
              onClick={() => setKind(chip.id)}
              className="crm-cal-work-chip"
              style={{ "--crm-source": chip.color } as CSSProperties}
            >
              <span>{chip.title}</span>
              <b>{data ? workCounts[chip.id] : "—"}</b>
            </button>
          ))}
          <button type="button" className="crm-cal-map-icon" aria-pressed={showMap} aria-label={showMap ? "Скрыть карту" : "Показать карту"} onClick={toggleMap}>
            <MapIcon className="size-4" />
          </button>
        </div>
      ) : (
        <>
          <div className="flex items-start gap-2">
            <ol className="crm-cal-legend" aria-label="Цвет работы">
              {CALENDAR_WORK_LEGEND.map((item) => (
                <li key={item.id}><i style={{ background: item.color }} />{item.title}</li>
              ))}
            </ol>
            {/* On a phone's week the map switch is a small icon here, so the week grid shows at once. */}
            {mode === "week" ? (
              <button type="button" className="crm-cal-map-icon lg:hidden" aria-pressed={showMap} aria-label={showMap ? "Скрыть карту" : "Показать карту"} onClick={toggleMap}>
                <MapIcon className="size-4" />
              </button>
            ) : null}
          </div>

          {/* The kinds are the legend and the filter at once: a square tile in the kind's colour, as the funnel. */}
          <ol className="crm-source-stages crm-cal-kinds" aria-label="Тип события">
            {CALENDAR_KINDS.map((chip) => (
              <li key={chip.id}>
                <button
                  type="button"
                  aria-pressed={kind === chip.id}
                  onClick={() => setKind(chip.id)}
                  className="crm-overview-stage crm-source-stage"
                  style={{ "--crm-source": chip.color } as CSSProperties}
                >
                  <span className="crm-overview-stage-name">{chip.title}</span>
                  <b className="crm-overview-stage-count">{data ? kindCount(chip.id) : "—"}</b>
                </button>
              </li>
            ))}
          </ol>
        </>
      )}

      <LoadError message={error} />
      {!data && loading ? <LoadingBlock /> : null}
      {/* On a phone the cards come first and the map after them; on a computer the map stays on top. */}
      <div className="flex flex-col">
      {data ? (
        <div className="order-last lg:order-none">
          <div className="crm-cal-map-bar mb-1 flex flex-wrap items-center gap-2">
          {showMap ? (
          <div className={cn("bg-muted inline-flex rounded-lg p-1", mode === "day" && "hidden")} role="group" aria-label="Что показать на карте">
            {(["period", "day"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={mapScope === value}
                onClick={() => setMapScope(value)}
                className={cn("min-h-8 rounded-md px-3 text-sm font-semibold", mapScope === value ? "bg-card shadow-xs" : "text-muted-foreground")}
              >
                {value === "period" ? (mode === "week" ? "Вся неделя" : "Весь месяц") : dayParts(selectedDay).long}
              </button>
            ))}
          </div>
          ) : null}
            {/* The map's own switch, on every screen: the one in the top bar is not shown on a phone. */}
            {installer ? null : (
            <Button variant="outline" size="sm" className="ml-auto hidden lg:inline-flex" aria-pressed={showMap} onClick={toggleMap}>
              <MapIcon /> {showMap ? "Скрыть карту" : "Показать карту"}
            </Button>
            )}
          </div>
          {showMap ? (
            <CalendarMap
              events={mapScope === "day" || mode === "day" ? dayEvents : periodEvents}
              config={data.map}
              routeDayLabel={dayParts(selectedDay).long}
              routeEvents={dayEvents}
            />
          ) : null}
        </div>
      ) : null}
      {data && !installer && mode !== "week" ? (
        <div className="crm-cal-map-bar mb-2 flex justify-end lg:hidden">
          <Button variant="outline" size="sm" aria-pressed={showMap} onClick={toggleMap}>
            <MapIcon /> {showMap ? "Скрыть карту" : "Показать карту"}
          </Button>
        </div>
      ) : null}
      {data ? (
        <div className="mb-4">
          {/* Days: the month is a seven-day grid; the week is seven columns, on a phone they scroll sideways. */}
          {mode === "month" ? (
            <div className="crm-cal-weekdays text-muted-foreground mb-1 hidden grid-cols-7 gap-1 px-1.5 text-[11px] font-semibold uppercase lg:grid">
              {days.slice(0, 7).map((day) => (
                <span key={day}>{dayParts(day).weekday}</span>
              ))}
            </div>
          ) : null}
          {mode === "month" ? (
          <div className="mb-4 grid grid-cols-7 gap-1">
            {days.map((day) => {
              const parts = dayParts(day);
              const events = byDay.get(day) ?? [];
              const outside = mode === "month" && day.slice(0, 7) !== anchor.slice(0, 7);
              return (
                <button
                  key={day}
                  type="button"
                  aria-pressed={day === selectedDay}
                  aria-label={`${parts.long}, событий: ${events.length}`}
                  onClick={() => setSelected(day)}
                  className={cn(
                    "flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-lg border text-center lg:min-h-20 lg:items-stretch lg:justify-start lg:p-1.5 lg:text-left",
                    day === selectedDay ? "border-primary bg-accent" : "bg-card",
                    outside && "crm-cal-outside",
                  )}
                >
                  <span className="text-muted-foreground text-[10px] uppercase lg:hidden">{parts.weekday}</span>
                  <span className={cn("text-sm font-bold tabular-nums", day === today && "bg-primary text-primary-foreground rounded-full px-1.5")}>{parts.day}</span>
                  <span className="flex h-1.5 items-center justify-center gap-0.5 lg:hidden">
                    {events.slice(0, 4).map((event) => (
                      <i key={event.id} className="size-1.5 rounded-full" style={{ background: calendarEventColor(event), boxShadow: `0 0 4px ${calendarEventColor(event)}` }} />
                    ))}
                  </span>
                  <span className="hidden gap-0.5 lg:grid">
                    {events.slice(0, 3).map((event) => (
                      <span key={event.id} className="crm-cal-mini truncate px-1 text-[11px] font-medium" style={kindStyle(calendarEventColor(event))}>
                        {event.time} {event.service || event.client}
                      </span>
                    ))}
                    {events.length > 3 ? <span className="text-muted-foreground text-[11px]">ещё {events.length - 3}</span> : null}
                  </span>
                </button>
              );
            })}
          </div>
          ) : null}

          {mode !== "week" ? (
            <section>
              <h2 className="mb-2 text-sm font-bold first-letter:uppercase">
                {dayParts(selectedDay).long}
                <span className="text-muted-foreground ml-2 font-semibold tabular-nums">{dayEvents.length}</span>
              </h2>
              {dayEvents.length ? (
                <DayCards events={dayEvents} installer={installer} className={mode === "day" ? "sm:grid-cols-2 lg:grid-cols-3" : undefined} />
              ) : (
                <p className="text-muted-foreground rounded-lg border border-dashed p-4 text-center text-xs">На этот день ничего не назначено.</p>
              )}
            </section>
          ) : null}

          {mode === "week" ? (
            <>
            <PhoneWeek days={days} byDay={byDay} today={today} onOpenDay={openDay} />
            {/* On a computer the week stays seven columns of cards. */}
            <div className="crm-cal-board hidden lg:grid lg:grid-cols-7 lg:items-start lg:gap-1" aria-label="Неделя по дням">
              {days.map((day) => {
                const parts = dayParts(day);
                const events = byDay.get(day) ?? [];
                return (
                  <section
                    key={day}
                    data-day={day}
                    className={cn(
                      "crm-cal-day bg-muted/60 min-w-0 rounded-md p-1",
                      day === today && "ring-primary ring-2 ring-inset",
                    )}
                  >
                    <h2 className="mb-1 px-0.5">
                      {/* Picking a day here chooses the day for the map and «Маршрут». */}
                      <button
                        type="button"
                        aria-pressed={day === selectedDay}
                        aria-label={`${parts.long}, событий: ${events.length}`}
                        onClick={() => setSelected(day)}
                        className={cn("flex w-full items-baseline gap-1 whitespace-nowrap rounded-md px-1", day === selectedDay && showMap && "bg-accent")}
                      >
                        <span className="text-sm font-bold tabular-nums">{parts.day}</span>
                        <span className="text-muted-foreground text-[11px] uppercase">{parts.weekday}</span>
                        <span className="bg-card text-muted-foreground ml-auto rounded-full px-1.5 text-[11px] font-semibold tabular-nums">{events.length}</span>
                      </button>
                    </h2>
                    <DayCards events={events} installer={installer} />
                  </section>
                );
              })}
            </div>
            </>
          ) : null}
        </div>
      ) : null}
      </div>
    </div>
  );
}
