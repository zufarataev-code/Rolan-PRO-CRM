"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ChevronLeftIcon, ChevronRightIcon, MapIcon, MapPinIcon, UsersIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { CalendarMap } from "@/features/crm-shell/calendar-map";
import { CALENDAR_KINDS, calendarDays, calendarKindColor, dayParts, rangeLabel, shiftAnchor, todayKey, type CalendarMode } from "@/features/crm-shell/calendar";
import type { CrmCalendar, CrmCalendarEvent } from "@/features/crm-shell/types";
import { LoadError, LoadingBlock, PageHeader } from "@/features/crm-shell/ui";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import { useViewerToday } from "@/features/crm-shell/use-viewer-today";
import { cn } from "@/lib/utils";

/** The kind's colour as the tile's variable: the glow, frame, dot and bar of the event all take it. */
const kindStyle = (color: string) => ({ "--crm-cal": color }) as CSSProperties;

function EventCard({ event, compact }: { event: CrmCalendarEvent; compact?: boolean }) {
  const body = (
    <>
      <div className="flex items-baseline justify-between gap-2">
        <b className="crm-cal-event-kind min-w-0 truncate text-xs">
          {event.title}
        </b>
        <span className="shrink-0 text-xs font-semibold tabular-nums">{event.time}</span>
      </div>
      <div className="mt-0.5 truncate text-sm font-semibold">{event.client}</div>
      {event.note ? <div className="text-muted-foreground truncate text-xs">{event.note}</div> : null}
      <div className="text-muted-foreground mt-1 flex items-start gap-1 text-xs">
        <UsersIcon className="mt-0.5 size-3 shrink-0" />
        <span className={cn(compact && "line-clamp-2")}>{event.people}</span>
      </div>
      {event.address ? (
        <div className="text-muted-foreground mt-0.5 flex items-start gap-1 text-xs">
          <MapPinIcon className="mt-0.5 size-3 shrink-0" />
          <span className={cn(compact && "line-clamp-2")}>{event.address}</span>
        </div>
      ) : null}
    </>
  );
  // Owner, 2026-12-17: each kind its own colour, as the square glowing tiles of the main screen.
  const className = "bg-card crm-cal-event";
  const style = kindStyle(calendarKindColor(event.kind, event.color));
  // A consultation booked from a lead has no project to open yet.
  if (!event.projectId) return <div className={className} style={style}>{body}</div>;
  return (
    <Link href={`/crm/projects/${encodeURIComponent(event.projectId)}`} className={className} style={style}>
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

const MAP_PREF = "rp-crm-calendar-map";

/** The map is open unless this person closed it before. */
function readShowMap() {
  try {
    return window.localStorage.getItem(MAP_PREF) !== "0";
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
  const [kind, setKind] = useState("all");
  const [showMap, setShowMap] = useState(readShowMap);
  const [mapScope, setMapScope] = useState<"period" | "day">("period");
  const days = useMemo(() => calendarDays(anchor, mode), [anchor, mode]);
  const { data, error, loading, reload } = useCrmData<CrmCalendar>(`/api/v1/crm-ui/calendar?from=${days[0]}&to=${days[days.length - 1]}`);
  const today = data?.today ?? todayKey();

  const byDay = useMemo(() => {
    const map = new Map<string, CrmCalendarEvent[]>();
    for (const event of data?.events ?? []) {
      if (kind !== "all" && event.kind !== kind) continue;
      map.set(event.day, [...(map.get(event.day) ?? []), event]);
    }
    return map;
  }, [data, kind]);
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
      <PageHeader title="Календарь" sub={`${rangeLabel(days, anchor, mode)} · событий: ${total}`} loading={loading} onReload={() => void reload()}>
        <Button variant={showMap ? "default" : "outline"} aria-pressed={showMap} onClick={toggleMap}>
          <MapIcon /> {showMap ? "Скрыть карту" : "Карта"}
        </Button>
      </PageHeader>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" aria-label="Назад" onClick={() => move(-1)}>
            <ChevronLeftIcon />
          </Button>
          <Button variant="outline" onClick={goToday}>
            Сегодня
          </Button>
          <Button variant="outline" size="icon" aria-label="Вперёд" onClick={() => move(1)}>
            <ChevronRightIcon />
          </Button>
        </div>
        <div className="bg-muted ml-auto flex rounded-lg p-1" role="group" aria-label="Период">
          {(["day", "week", "month"] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={mode === value}
              onClick={() => chooseMode(value)}
              className={cn("min-h-8 rounded-md px-3 text-sm font-semibold", mode === value ? "bg-card shadow-xs" : "text-muted-foreground")}
            >
              {value === "day" ? "День" : value === "week" ? "Неделя" : "Месяц"}
            </button>
          ))}
        </div>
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

      <LoadError message={error} />
      {!data && loading ? <LoadingBlock /> : null}
      {data && showMap ? (
        <>
          <div className={cn("bg-muted mb-2 inline-flex rounded-lg p-1", mode === "day" && "hidden")} role="group" aria-label="Что показать на карте">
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
          <CalendarMap
            events={mapScope === "day" || mode === "day" ? dayEvents : periodEvents}
            config={data.map}
            routeDayLabel={dayParts(selectedDay).long}
            routeEvents={dayEvents}
          />
        </>
      ) : null}
      {data ? (
        <>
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
                      <i key={event.id} className="size-1.5 rounded-full" style={{ background: calendarKindColor(event.kind, event.color), boxShadow: `0 0 4px ${calendarKindColor(event.kind, event.color)}` }} />
                    ))}
                  </span>
                  <span className="hidden gap-0.5 lg:grid">
                    {events.slice(0, 3).map((event) => (
                      <span key={event.id} className="crm-cal-mini truncate px-1 text-[11px] font-medium" style={kindStyle(calendarKindColor(event.kind, event.color))}>
                        {event.time} {event.client}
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
            <div ref={boardRef} className="crm-cal-board flex snap-x snap-mandatory gap-2 overflow-x-auto pb-3 [scrollbar-width:thin] lg:grid lg:grid-cols-7 lg:overflow-visible lg:pb-0" aria-label="Неделя по дням">
              {days.map((day) => {
                const parts = dayParts(day);
                const events = byDay.get(day) ?? [];
                return (
                  <section
                    key={day}
                    data-day={day}
                    className={cn(
                      "bg-muted/60 w-[78%] max-w-[300px] min-w-0 shrink-0 snap-start rounded-xl p-2 sm:w-[44%] lg:w-auto lg:max-w-none",
                      day === today && "ring-primary ring-2 ring-inset",
                    )}
                  >
                    <h2 className="mb-2 px-1">
                      {/* Picking a day here chooses the day for the map and «Маршрут». */}
                      <button
                        type="button"
                        aria-pressed={day === selectedDay}
                        aria-label={`${parts.long}, событий: ${events.length}`}
                        onClick={() => setSelected(day)}
                        className={cn("flex w-full items-baseline gap-1.5 rounded-md px-1", day === selectedDay && showMap && "bg-accent")}
                      >
                        <span className="text-lg font-bold tabular-nums">{parts.day}</span>
                        <span className="text-muted-foreground text-xs uppercase">{parts.weekday}</span>
                        <span className="bg-card text-muted-foreground ml-auto rounded-full px-1.5 text-xs font-semibold tabular-nums">{events.length}</span>
                      </button>
                    </h2>
                    <DayList events={events} empty="—" />
                  </section>
                );
              })}
            </div>
          ) : null}
        </>
      ) : null}
    </>
  );
}
