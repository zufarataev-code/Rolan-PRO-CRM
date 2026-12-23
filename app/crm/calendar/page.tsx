"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ChevronLeftIcon, ChevronRightIcon, MapIcon, MapPinIcon, UsersIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { CalendarMap } from "@/features/crm-shell/calendar-map";
import { CALENDAR_KINDS, CALENDAR_WORK_LEGEND, calendarDays, calendarEventColor, dayParts, rangeLabel, shiftAnchor, todayKey, type CalendarMode } from "@/features/crm-shell/calendar";
import { crmProjectOpenHref } from "@/features/crm-shell/return-to";
import type { CrmCalendar, CrmCalendarEvent } from "@/features/crm-shell/types";
import { LoadError, LoadingBlock, PageHeader } from "@/features/crm-shell/ui";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import { useCrmRole } from "@/features/crm-shell/shell";
import { useViewerToday } from "@/features/crm-shell/use-viewer-today";
import { cn } from "@/lib/utils";

/** The kind's colour as the tile's variable: the glow, frame, dot and bar of the event all take it. */
const kindStyle = (color: string) => ({ "--crm-cal": color }) as CSSProperties;

function EventCard({ event, compact }: { event: CrmCalendarEvent; compact?: boolean }) {
  const body = (
    <>
      <div className="flex items-baseline justify-between gap-2">
        <b className="crm-cal-event-kind min-w-0 truncate text-xs">
          {event.lead ? "Лид · " : ""}{event.service || event.title}
        </b>
        <span className="shrink-0 text-xs font-semibold tabular-nums">{event.time}</span>
      </div>
      <div className="mt-0.5 truncate text-sm font-semibold">{event.client}</div>
      {!compact && event.note ? <div className="text-muted-foreground truncate text-xs">{event.note}</div> : null}
      <div className="mt-1 flex flex-wrap gap-1">
        {event.people ? event.people.split(/,\s*/).filter(Boolean).map((person) => (
          <span key={person} className="crm-cal-chip inline-flex max-w-full items-center gap-1 truncate rounded border px-1.5 py-0.5 text-[11px] font-semibold">
            <UsersIcon className="size-3 shrink-0" />
            {person}
          </span>
        )) : null}
        {event.address ? (
          <span className="crm-cal-chip inline-flex max-w-full items-center gap-1 truncate rounded border px-1.5 py-0.5 text-[11px]">
            <MapPinIcon className="size-3 shrink-0" />
            {event.address}
          </span>
        ) : null}
      </div>
    </>
  );
  // Owner, 2026-12-17: each kind its own colour, as the square glowing tiles of the main screen.
  const className = "bg-card crm-cal-event";
  const style = kindStyle(calendarEventColor(event));
  // A consultation booked from a lead opens that lead. The kanban shows projects only.
  if (!event.projectId && event.leadId) return <Link href={`/crm/leads#show=${encodeURIComponent(event.leadId)}`} className={className} style={style}>{body}</Link>;
  if (!event.projectId) return <div className={className} style={style}>{body}</div>;
  const installer = typeof document !== "undefined" && document.querySelector(".rp-crm")?.getAttribute("data-rp-crm-role") === "installer";
  const href = installer ? `/legacy-crm#/order/${encodeURIComponent(event.projectId)}` : crmProjectOpenHref(event.projectId, typeof window === "undefined" ? "/crm/calendar" : window.location.pathname + window.location.search);
  return (
    <Link href={href} className={className} style={style}>
      {body}
    </Link>
  );
}

function DayList({ events, empty }: { events: CrmCalendarEvent[]; empty: string }) {
  if (!events.length) return <p className="text-muted-foreground rounded-lg border border-dashed p-4 text-center text-xs">{empty}</p>;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
      {events.map((event) => (
        <EventCard key={event.id} event={event} compact />
      ))}
    </div>
  );
}

const WEEK_KIND_SHORT: Record<CrmCalendarEvent["kind"], string> = {
  consultation: "Конс",
  measure: "Замер",
  install: "Монтаж",
  complaint: "Рекл",
};
const WEEK_KIND_LETTER: Record<CrmCalendarEvent["kind"], string> = {
  consultation: "К",
  measure: "З",
  install: "М",
  complaint: "Р",
};

function crewInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "";
  if (parts.length === 1) return parts[0].slice(0, 2);
  return `${parts[0][0] ?? ""}${parts[parts.length - 1][0] ?? ""}`;
}

function weekEventTip(event: CrmCalendarEvent) {
  return [event.time, event.service || event.title, event.client, event.people, event.address].filter(Boolean).join(" · ");
}

/** Week board: one dense row. Address, full crew names and the type stay in the tooltip; a tap opens the project. */
function WeekEventRow({ event }: { event: CrmCalendarEvent }) {
  const people = event.people ? event.people.split(/,\s*/).filter(Boolean) : [];
  const tip = weekEventTip(event);
  const body = (
    <>
      <span className="crm-cal-row-time">{event.time}</span>
      <span className="crm-cal-row-kind crm-cal-row-kind-short">{event.lead ? "Л" : event.service ? event.service.slice(0, 1) : (WEEK_KIND_LETTER[event.kind] ?? "•")}</span>
      <span className="crm-cal-row-kind crm-cal-row-kind-long">{event.lead ? "Лид" : (event.service || WEEK_KIND_SHORT[event.kind] || event.title)}</span>
      <span className="crm-cal-row-client">{event.client}</span>
      {people.length ? (
        <span className="crm-cal-row-crew" aria-hidden="true">
          {people.slice(0, 3).map((person) => (
            <i key={person}>{crewInitials(person)}</i>
          ))}
        </span>
      ) : null}
    </>
  );
  const className = "crm-cal-row";
  const style = kindStyle(calendarEventColor(event));
  if (!event.projectId && event.leadId) return <Link href={`/crm/leads#show=${encodeURIComponent(event.leadId)}`} className={className} style={style} title={tip}>{body}</Link>;
  if (!event.projectId) return <div className={className} style={style} title={tip}>{body}</div>;
  return (
    <Link
      href={crmProjectOpenHref(event.projectId, typeof window === "undefined" ? "/crm/calendar" : window.location.pathname + window.location.search)}
      className={className}
      style={style}
      title={tip}
    >
      {body}
    </Link>
  );
}

function WeekDayList({ events }: { events: CrmCalendarEvent[] }) {
  if (!events.length) return null;
  return (
    <div className="crm-cal-week-list">
      {events.map((event) => (
        <WeekEventRow key={event.id} event={event} />
      ))}
    </div>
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
  const [mineOnly, setMineOnly] = useState(role === "installer");
  const [showMap, setShowMap] = useState(readShowMap);
  const [mapScope, setMapScope] = useState<"period" | "day">("period");
  const days = useMemo(() => calendarDays(anchor, mode), [anchor, mode]);
  const { data, error, loading, reload } = useCrmData<CrmCalendar>(`/api/v1/crm-ui/calendar?from=${days[0]}&to=${days[days.length - 1]}`);
  const today = data?.today ?? todayKey();

  const byDay = useMemo(() => {
    const map = new Map<string, CrmCalendarEvent[]>();
    for (const event of data?.events ?? []) {
      if (kind !== "all" && event.kind !== kind) continue;
      if (role === "installer" && mineOnly && event.mine === false) continue;
      map.set(event.day, [...(map.get(event.day) ?? []), event]);
    }
    return map;
  }, [data, kind, mineOnly, role]);
  const total = [...byDay.values()].reduce((sum, list) => sum + list.length, 0);
  const kindCount = (id: string) => (data?.events ?? []).filter((event) => id === "all" || event.kind === id).length;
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
  const chooseMode = (next: CalendarMode) => {
    if (next === mode) return;
    if (next === "day") setAnchor(selectedDay);
    else if (mode === "day") setSelected(anchor);
    setMode(next);
  };
  const boardRef = useRef<HTMLDivElement | null>(null);
  const weekKey = days[0];
  const hasData = Boolean(data);
  // On a phone the board scrolls sideways; a new week opens on the chosen day (today), not on Monday.
  useEffect(() => {
    const board = boardRef.current;
    if (!board || board.scrollWidth <= board.clientWidth) return;
    const column = board.querySelector<HTMLElement>(`[data-day="${selectedDay}"]`);
    if (column) board.scrollLeft += column.getBoundingClientRect().left - board.getBoundingClientRect().left;
    // Only when the week or the screen changes: picking a day in the board must not move it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, weekKey, hasData]);

  const move = (direction: 1 | -1) => setAnchor(shiftAnchor(anchor, mode, direction));
  const goToday = () => {
    setAnchor(todayKey());
    setSelected(todayKey());
  };

  return (
    <>
      {/* The map button lives once, over the map, on every screen: the top bar is not shown on a phone. */}
      <PageHeader title="Календарь" sub={`${rangeLabel(days, anchor, mode)} · событий: ${total}`} loading={loading} onReload={() => void reload()} />

      {/* On a phone the arrows, «Сегодня» and the period fit in one row (Owner, 2026-12-21: «всё большое»). */}
      <div className="mb-2 flex flex-wrap items-center gap-2">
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

      {role === "installer" ? (
        <div className="mb-2 flex flex-wrap gap-2">
          <button type="button" aria-pressed={mineOnly} className={cn("min-h-9 rounded-lg border px-3 text-sm font-semibold", mineOnly ? "border-primary bg-primary/15" : "")} onClick={() => setMineOnly(true)}>Мои монтажи</button>
          {(data?.events ?? []).some((event) => event.mine === false) ? (
            <button type="button" aria-pressed={!mineOnly} className={cn("min-h-9 rounded-lg border px-3 text-sm font-semibold", !mineOnly ? "border-primary bg-primary/15" : "")} onClick={() => setMineOnly(false)}>Все монтажи команды</button>
          ) : null}
        </div>
      ) : null}

      <ol className="crm-cal-legend" aria-label="Цвет работы">
        {CALENDAR_WORK_LEGEND.map((item) => (
          <li key={item.id}><i style={{ background: item.color }} />{item.title}</li>
        ))}
      </ol>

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

      <LoadError message={error} />
      {!data && loading ? <LoadingBlock /> : null}
      {/* On a phone the cards come first and the map after them; on a computer the map stays on top. */}
      <div className="flex flex-col">
      {data ? (
        <div className="order-last lg:order-none">
          <div className="mb-1 flex flex-wrap items-center gap-2">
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
            <Button variant="outline" size="sm" className="ml-auto" aria-pressed={showMap} onClick={toggleMap}>
              <MapIcon /> {showMap ? "Скрыть карту" : "Показать карту"}
            </Button>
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
      {data ? (
        <div className="mb-4">
          {/* Days: a strip on a phone and in the month view; the week on a computer is seven columns. */}
          {mode === "month" ? (
            <div className="text-muted-foreground mb-1 hidden grid-cols-7 gap-1 px-1.5 text-[11px] font-semibold uppercase lg:grid">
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
                    outside && "opacity-45",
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
              {mode === "day" && dayEvents.length ? (
                <div className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {dayEvents.map((event) => (
                    <EventCard key={event.id} event={event} />
                  ))}
                </div>
              ) : (
                <DayList events={dayEvents} empty="На этот день ничего не назначено." />
              )}
            </section>
          ) : null}

          {mode === "week" ? (
            // Seven day columns on every screen; on a phone they scroll sideways, a column at a time.
            <div ref={boardRef} className="crm-cal-board flex snap-x snap-mandatory items-start gap-1 overflow-x-auto pb-2 [scrollbar-width:thin] lg:grid lg:grid-cols-7 lg:items-start lg:overflow-visible lg:pb-0" aria-label="Неделя по дням">
              {days.map((day) => {
                const parts = dayParts(day);
                const events = byDay.get(day) ?? [];
                return (
                  <section
                    key={day}
                    data-day={day}
                    className={cn(
                      "crm-cal-day bg-muted/60 w-[78%] max-w-[300px] min-w-0 shrink-0 snap-start rounded-md p-1 sm:w-[44%] lg:w-auto lg:max-w-none",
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
                    <WeekDayList events={events} />
                  </section>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}
      </div>
    </>
  );
}
