"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { useSearchParams } from "next/navigation";
import { ChevronLeftIcon, ChevronRightIcon, MapIcon, MapPinIcon, UsersIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ColourChips } from "@/features/crm-shell/project-colour-chips";
import { CalendarMap } from "@/features/crm-shell/calendar-map";
import { CALENDAR_KINDS, CALENDAR_WORK_LEGEND, calendarDays, calendarEventColor, dayParts, groupCalendarDay, installerCalendarEvents, rangeLabel, serviceCountLabel, shiftAnchor, softHyphens, solidCardColors, todayKey, type CalendarMode } from "@/features/crm-shell/calendar";
import { calendarViewHref, readCalendarView, type CalendarView } from "@/features/crm-shell/calendar-view";
import { calendarEventHref } from "@/features/crm-shell/calendar-route";
import { CrmLink } from "@/features/crm-shell/crm-link";
import { TaskFormDialog } from "@/features/crm-shell/task-form-dialog";
import type { CrmCalendar, CrmCalendarEvent, CrmDistricts } from "@/features/crm-shell/types";
import { money } from "@/features/crm-shell/format";
import { LoadError, LoadingBlock, PageHeader } from "@/features/crm-shell/ui";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import { useCrmRole } from "@/features/crm-shell/shell";
import { useViewerToday } from "@/features/crm-shell/use-viewer-today";
import { cn } from "@/lib/utils";

/** The kind's colour as the tile's variable: the glow, frame, dot and bar of the event all take it. */
const kindStyle = (color: string) => ({ "--crm-cal": color }) as CSSProperties;

/** Fill and letters for a calendar card: the kind colour, and the ink that reads on it. */
function cardPaint(color: string) {
  const { bg, ink } = solidCardColors(color);
  return { ...kindStyle(color), "--crm-cal-bg": bg, "--crm-cal-ink": ink } as CSSProperties;
}

const eventPeople = (event: CrmCalendarEvent) => (event.people ? event.people.split(/,\s*/).filter(Boolean) : []);

/** Use the authenticated React role, not a DOM attribute which may not exist during hydration. */
const CalendarReturnContext = createContext("/crm/calendar");
function useEventHref(event: CrmCalendarEvent) {
  const role = useCrmRole();
  return calendarEventHref(event, role, useContext(CalendarReturnContext));
}

/** The large card of one visit: time, type, the whole client name, the people and the address. Nothing is cut. */
function EventCard({ event, onOpenTask }: { event: CrmCalendarEvent; onOpenTask?: (taskId: string) => void }) {
  const body = (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <b className="crm-cal-event-kind min-w-0 text-xs">
          {event.mapNumber ? <span className="crm-cal-num mr-1">{event.mapNumber}</span> : null}
          {event.lead ? "Лид · " : ""}{event.title || event.service}
        </b>
        <span className="shrink-0 text-xs font-semibold tabular-nums">{event.time}</span>
      </div>
      <div className="mt-0.5 text-sm font-semibold wrap-anywhere">{event.client}</div>
      <ColourChips directions={event.markerDirections} workKinds={event.markerWorkKinds} />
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
  // Owner, 2026-12-30: calendar cards are filled with the visit colour, the same colours as the counter chips.
  const className = "bg-card crm-cal-event";
  const style = cardPaint(calendarEventColor(event));
  const href = useEventHref(event);
  if (event.kind === "task" && onOpenTask) {
    return <div role="button" tabIndex={0} className={className} style={style} onClick={() => onOpenTask(event.id)} onKeyDown={(key) => { if (key.key === "Enter" || key.key === " ") { key.preventDefault(); onOpenTask(event.id); } }}>{body}</div>;
  }
  return href ? <CrmLink href={href} className={className} style={style}>{body}</CrmLink> : <div className={className} style={style}>{body}</div>;
}

function crewInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "";
  if (parts.length === 1) return parts[0].slice(0, 2);
  return `${parts[0][0] ?? ""}${parts[parts.length - 1][0] ?? ""}`;
}

/** One service inside its project's group: a compact row. The client stands once, in the head of the group. */
function ServiceRow({ event }: { event: CrmCalendarEvent }) {
  const people = eventPeople(event);
  // A production stage has no service name: its own title comes in the note.
  const name = event.service || (event.kind === "install" && event.note) || event.title;
  const tip = [event.time, name, event.note === name ? "" : event.note, event.client, event.people, event.address].filter(Boolean).join(" · ");
  return (
    <CrmLink href={useEventHref(event)} className="crm-cal-row" style={cardPaint(calendarEventColor(event))} title={tip}>
      <span className="crm-cal-row-time">{event.time}</span>
      <span className="crm-cal-row-kind">{event.mapNumber ? `${event.mapNumber} · ` : ""}{name}</span>
      <ColourChips directions={event.markerDirections} compact />
      {people.length ? (
        <span className="crm-cal-row-crew" aria-hidden="true">
          {people.slice(0, 3).map((person) => (
            <i key={person}>{crewInitials(person)}</i>
          ))}
        </span>
      ) : null}
    </CrmLink>
  );
}

/** Several services of one project on one day: one frame with the project, a compact row for each service. */
function ProjectGroup({ events }: { events: CrmCalendarEvent[] }) {
  const { client, address } = events[0];
  return (
    <section className="bg-card crm-cal-event crm-cal-group" aria-label={`${client}, ${serviceCountLabel(events.length)}`}>
      <div className="text-sm font-semibold wrap-anywhere">{client}</div>
      <div className="text-muted-foreground text-xs">{serviceCountLabel(events.length)}</div>
      <ColourChips directions={events.flatMap(event => event.markerDirections || [])} />
      <div className="crm-cal-group-rows">
        {events.map((event) => (
          <ServiceRow key={event.id} event={event} />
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
function DayCards({ events, className, onOpenTask }: { events: CrmCalendarEvent[]; className?: string; onOpenTask?: (taskId: string) => void }) {
  if (!events.length) return null;
  return (
    <div className={cn("grid grid-cols-[minmax(0,1fr)] items-start gap-2", className)}>
      {groupCalendarDay(events).map((group) =>
        group.length > 1 ? <ProjectGroup key={group[0].id} events={group} /> : <EventCard key={group[0].id} event={group[0]} onOpenTask={onOpenTask} />,
      )}
    </div>
  );
}

/**
 * A visit in the phone week: the same glowing card as on the computer week (kind dot and name, time, client,
 * neon line in the kind's colour), only narrower. Long kind words wrap at a syllable, never cut. People and
 * the address stay on the full card, which a tap opens.
 */
function WeekCard({ event, onOpenTask }: { event: CrmCalendarEvent; onOpenTask?: (taskId: string) => void }) {
  const kind = `${event.lead ? "Лид · " : ""}${event.title || event.service}`;
  const tip = [event.time, kind, event.client, event.address].filter(Boolean).join(" · ");
  // Owner, 2026-12-26: «фон должен быть полностью цветным». The whole card takes its kind's colour, with
  // letters in the ink that reads on it. Each word of the client stays whole on its own line; a word wider
  // than the column ends in «…» (the full name is in the tip and on the card a tap opens).
  const { bg, ink } = solidCardColors(calendarEventColor(event));
  const words = (event.client || "").split(/\s+/).filter(Boolean);
  const body = (<>
    <b className="crm-cal-event-kind crm-wk-kind">{event.mapNumber ? `${event.mapNumber} · ` : ""}{softHyphens(kind)}</b>
    <ColourChips directions={event.markerDirections} compact />
    {event.time ? <span className="crm-wk-time">{event.time}</span> : null}
    {words.length ? <span className="crm-wk-client">{words.map((word, i) => <span key={i} className="crm-wk-word">{word}</span>)}</span> : null}
  </>);
  const className = event.kind === "task" ? "bg-card crm-cal-event crm-wk-card crm-wk-task" : "bg-card crm-cal-event crm-wk-card";
  const style = { ...kindStyle(calendarEventColor(event)), "--crm-wk-bg": bg, "--crm-wk-card-ink": ink } as CSSProperties;
  const href = useEventHref(event);
  if (event.kind === "task" && onOpenTask) {
    return <div role="button" tabIndex={0} className={className} style={style} title={tip} aria-label={tip} onClick={() => onOpenTask(event.id)} onKeyDown={(key) => { if (key.key === "Enter" || key.key === " ") { key.preventDefault(); onOpenTask(event.id); } }}>{body}</div>;
  }
  return href ? <CrmLink href={href} className={className} style={style} title={tip} aria-label={tip}>{body}</CrmLink> : <div className={className} style={style} title={tip}>{body}</div>;
}

/**
 * The week on a phone: the computer week of cards brought onto the phone, seven day columns at once.
 * Owner, 2026-12-20: «неделя то 7 дней 7 столбов и в каждом столбе количество карточек»; 2026-12-26, on a
 * week that read as one day: «Зачем ты сделал недельный календарь вид как у дневного?», and on a grid by the
 * hour: «Это не тот дизайн у нас дизайн карточный». Each column has the day, its weekday and its count on top
 * (a tap opens that day), and the day's cards under it; a tap on a card opens it.
 */
function PhoneWeek({ days, byDay, today, onOpenDay, onEmptySlot, onOpenTask }: { days: string[]; byDay: Map<string, CrmCalendarEvent[]>; today: string; onOpenDay: (day: string) => void; onEmptySlot?: (day: string) => void; onOpenTask?: (taskId: string) => void }) {
  return (
    <div className="crm-wk lg:hidden" aria-label="Неделя по дням">
      {days.map((day) => {
        const parts = dayParts(day);
        const events = byDay.get(day) ?? [];
        return (
          <section key={day} data-day={day} data-today={day === today ? "true" : undefined} className="crm-cal-day bg-muted/60 crm-wk-col">
            <button
              type="button"
              className="crm-wk-day"
              aria-current={day === today ? "date" : undefined}
              aria-label={`${parts.long}, событий: ${events.length}. Открыть день`}
              onClick={() => onOpenDay(day)}
            >
              <span className="crm-wk-wd">{parts.weekday}</span>
              <span className="crm-wk-num">{parts.day}</span>
              <span className="crm-wk-count">{events.length}</span>
            </button>
            <div
              className="crm-wk-cards min-h-11"
              onClick={(click) => {
                if (click.target === click.currentTarget) onEmptySlot?.(day);
              }}
            >
              {events.map((event) => (
                <WeekCard key={event.id} event={event} onOpenTask={onOpenTask} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

const MAP_PREF = "rp-crm-calendar-map";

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
  // The router knows the incoming address before window.location is committed during client navigation.
  const incomingSearch = useSearchParams().toString();
  const [view, setView] = useState(() => readCalendarView(incomingSearch, initialToday, readShowMap()));
  const { mode, anchor, selected, kind, districtPeriod, district, showMap, mapScope } = view;
  const change = <K extends keyof CalendarView>(key: K, value: CalendarView[K]) => setView(current => ({ ...current, [key]: value }));
  const setMode = (value: CalendarMode) => change("mode", value);
  const setAnchor = (value: string) => change("anchor", value);
  const setSelected = (value: string) => change("selected", value);
  const setKind = (value: string) => change("kind", value);
  const setDistrictPeriod = (value: CalendarView["districtPeriod"]) => change("districtPeriod", value);
  const setDistrict = (value: string) => change("district", value);
  const setShowMap = (value: boolean) => change("showMap", value);
  const setMapScope = (value: CalendarView["mapScope"]) => change("mapScope", value);
  const role = useCrmRole();
  // Owner, 2026-12-26: «один в один» — the installer gets the owner's calendar screen; the data stays his own installs.
  const ownInstalls = role === "installer";
  const office = role === "owner" || role === "manager";
  const districts = useCrmData<CrmDistricts>(`/api/v1/crm-ui/districts?period=${districtPeriod}`, { enabled: office });
  const [taskForm, setTaskForm] = useState<{ day: string; time?: string; taskId?: string } | null>(null);
  const canCreateTask = role === "owner" || role === "manager";
  const openTaskForm = (day: string, time?: string, taskId?: string) => {
    if (!canCreateTask) return;
    setTaskForm({ day, time, taskId });
  };
  const days = useMemo(() => calendarDays(anchor, mode), [anchor, mode]);
  // The projects period/stage/tag filter stays on the projects «Список».
  // The calendar keeps its own day / week / month and kind tiles, and does not
  // inherit a hidden projects filter from the URL or from this browser.
  const { data, error, loading, reload } = useCrmData<CrmCalendar>(`/api/v1/crm-ui/calendar?from=${days[0]}&to=${days[days.length - 1]}`);
  const today = data?.today ?? todayKey();

  const visibleEvents = useMemo(() => (ownInstalls ? installerCalendarEvents(data?.events ?? []) : (data?.events ?? [])), [data, ownInstalls]);
  const byDay = useMemo(() => {
    const map = new Map<string, CrmCalendarEvent[]>();
    for (const event of visibleEvents) {
      if (kind !== "all" && event.kind !== kind) continue;
      map.set(event.day, [...(map.get(event.day) ?? []), event]);
    }
    return map;
  }, [visibleEvents, kind]);
  const total = [...byDay.values()].reduce((sum, list) => sum + list.length, 0);
  const kindCount = (id: string) => visibleEvents.filter((event) => id === "all" || event.kind === id).length;
  const selectedDay = days.includes(selected) ? selected : days.includes(today) ? today : days[0];
  // The effective selected day is explicit even after stepping out of the original period.
  const returnHref = calendarViewHref({ ...view, selected: selectedDay });
  useEffect(() => {
    // Replace, don't push: the browser's Back from the project is still one step.
    if (window.location.pathname === "/crm/calendar" && window.location.pathname + window.location.search !== returnHref)
      window.history.replaceState(window.history.state, "", returnHref);
  }, [returnHref]);
  useEffect(() => {
    const restore = () => setView(readCalendarView(window.location.search, initialToday, readShowMap()));
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [initialToday]);

  const initialReturn = useRef(returnHref);
  const rememberScroll = (event: MouseEvent<HTMLDivElement>) => {
    const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (!(link instanceof HTMLAnchorElement) || !(/\/crm\/projects\/|\/legacy-crm(?:[?#])/.test(link.getAttribute("href") || ""))) return;
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    try {
      const main = document.querySelector(".rp-main-brand");
      sessionStorage.setItem("rp-calendar-scroll:" + returnHref, JSON.stringify({ at: Date.now(), page: window.scrollY, main: main?.scrollTop || 0 }));
    } catch { /* navigation does not depend on storage */ }
  };
  const scrollRestored = useRef(false);
  useEffect(() => {
    if (!data || loading || scrollRestored.current) return;
    scrollRestored.current = true;
    try {
      const key = "rp-calendar-scroll:" + initialReturn.current;
      const raw = sessionStorage.getItem(key);
      sessionStorage.removeItem(key);
      if (!raw) return;
      const saved = JSON.parse(raw) as { at: number; page: number; main: number };
      if (!Number.isFinite(saved.at) || Date.now() - saved.at > 60 * 60 * 1000 || !Number.isFinite(saved.page) || !Number.isFinite(saved.main)) return;
      const frame = requestAnimationFrame(() => {
        window.scrollTo(0, Math.max(0, saved.page));
        document.querySelector(".rp-main-brand")?.scrollTo(0, Math.max(0, saved.main));
      });
      return () => cancelAnimationFrame(frame);
    } catch { /* optional scroll restoration */ }
  }, [data, loading]);


  const numberedByDay = useMemo(() => {
    if (!office) return byDay;
    const next = new Map<string, CrmCalendarEvent[]>();
    for (const [day, events] of byDay) {
      let mapNumber = 0;
      next.set(day, events.map((event) => (event.kind === "task" ? event : { ...event, mapNumber: ++mapNumber })));
    }
    return next;
  }, [byDay, office]);
  const periodEvents = useMemo(() => [...numberedByDay.values()].flat(), [numberedByDay]);
  const dayEvents = useMemo(() => numberedByDay.get(selectedDay) ?? [], [numberedByDay, selectedDay]);
  const districtIds = useMemo(() => new Set(districts.data?.rows.find((row) => row.name === district)?.projectIds ?? []), [districts.data, district]);
  const mapEvents = useMemo(() => {
    const source = mapScope === "day" || mode === "day" ? dayEvents : periodEvents;
    if (!district) return source;
    return source.filter((event) => event.projectId && districtIds.has(event.projectId));
  }, [mapScope, mode, dayEvents, periodEvents, district, districtIds]);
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
    <CalendarReturnContext.Provider value={returnHref}>
    <div onClickCapture={rememberScroll} className={cn("crm-projects-skin", mode === "week" && "crm-cal-week")}>
      {/* The map button lives once, over the map, on every screen: the top bar is not shown on a phone. */}
      <PageHeader title="Календарь" sub={`${rangeLabel(days, anchor, mode)} · событий: ${total}`} loading={loading} onReload={() => void reload()} />

      {canCreateTask ? (
        <div className="crm-cal-create mb-2">
          <button
            type="button"
            className="crm-cal-create-btn bg-primary min-h-11 rounded-lg px-4 text-sm font-bold"
            style={{ background: "var(--lg-accent, #004d4f)", color: "#f7f8f9" }}
            onClick={() => openTaskForm(selectedDay)}
          >
            Создать задачу
          </button>
        </div>
      ) : null}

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

      <LoadError message={error} />
      {!data && loading ? <LoadingBlock /> : null}
      {/* The week and the day stay under the counters. The map and the districts follow, on a computer and on a phone. */}
      <div className="flex flex-col">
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
                  onClick={() => {
                    setSelected(day);
                    if (canCreateTask && events.length === 0) openTaskForm(day);
                  }}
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
                      <span key={event.id} className="crm-cal-mini truncate px-1 text-[11px] font-medium" style={cardPaint(calendarEventColor(event))}>
                        {event.time} {event.service || event.client}<ColourChips directions={event.markerDirections} compact />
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
                <DayCards events={dayEvents} className={mode === "day" ? "sm:grid-cols-2 lg:grid-cols-3" : undefined} onOpenTask={(taskId) => openTaskForm(selectedDay, undefined, taskId)} />
              ) : (
                <button
                  type="button"
                  className="text-muted-foreground w-full rounded-lg border border-dashed p-4 text-center text-xs"
                  onClick={() => openTaskForm(selectedDay)}
                >
                  На этот день ничего не назначено.
                </button>
              )}
            </section>
          ) : null}

          {mode === "week" ? (
            <>
            <PhoneWeek days={days} byDay={numberedByDay} today={today} onOpenDay={openDay} onEmptySlot={(day) => openTaskForm(day)} onOpenTask={(taskId) => openTaskForm(selectedDay, undefined, taskId)} />
            {/* On a computer the week stays seven columns of cards. */}
            <div className="crm-cal-board hidden lg:grid lg:grid-cols-7 lg:items-start lg:gap-1" aria-label="Неделя по дням">
              {days.map((day) => {
                const parts = dayParts(day);
                const events = numberedByDay.get(day) ?? [];
                return (
                  <section
                    key={day}
                    data-day={day}
                    className={cn(
                      "crm-cal-day bg-muted/60 min-w-0 rounded-md p-1",
                      day === today && "ring-primary ring-2 ring-inset",
                    )}
                    onClick={(click) => {
                      if (click.target === click.currentTarget) openTaskForm(day);
                    }}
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
                    <DayCards events={events} onOpenTask={(taskId) => openTaskForm(day, undefined, taskId)} />
                  </section>
                );
              })}
            </div>
            </>
          ) : null}
        </div>
      ) : null}
      {data && mode !== "week" ? (
        <div className="crm-cal-map-bar mb-2 flex justify-end lg:hidden">
          <Button variant="outline" size="sm" aria-pressed={showMap} onClick={toggleMap}>
            <MapIcon /> {showMap ? "Скрыть карту" : "Показать карту"}
          </Button>
        </div>
      ) : null}
      {data ? (
        <div>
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
                {value === "period" ? (office ? (mode === "week" ? "Неделя" : "Месяц") : mode === "week" ? "Вся неделя" : "Весь месяц") : office ? dayParts(selectedDay).long : dayParts(selectedDay).long}
              </button>
            ))}
          </div>
          ) : null}
            {/* The map's own switch, on every screen: the one in the top bar is not shown on a phone. */}
            <Button variant="outline" size="sm" className="ml-auto hidden lg:inline-flex" aria-pressed={showMap} onClick={toggleMap}>
              <MapIcon /> {showMap ? "Скрыть карту" : "Показать карту"}
            </Button>
          </div>
          {showMap ? (
            <CalendarMap
              events={office ? mapEvents : mapScope === "day" || mode === "day" ? dayEvents : periodEvents}
              config={data.map}
              routeDayLabel={dayParts(selectedDay).long}
              routeEvents={dayEvents}
              neon={office}
              role={role}
            />
          ) : null}
          {office && showMap ? (
            <ol className="crm-cal-legend mt-2" aria-label="Цвет маркера">
              {CALENDAR_KINDS.filter((chip) => chip.id !== "all").map((chip) => (
                <li key={chip.id}><i style={{ background: chip.color }} />{chip.title}</li>
              ))}
            </ol>
          ) : null}
          {office ? (
            <section className="crm-cal-districts mt-3" aria-label="Районы">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold">Районы</h2>
                <div className="bg-muted ml-auto inline-flex rounded-lg p-0.5" role="group" aria-label="Период районов">
                  {([["3", "3 мес"], ["6", "6 мес"], ["12", "12 мес"], ["all", "Всё"]] as const).map(([id, label]) => (
                    <button key={id} type="button" aria-pressed={districtPeriod === id} onClick={() => { setDistrictPeriod(id); setDistrict(""); }} className={cn("min-h-8 rounded-md px-2 text-xs font-semibold", districtPeriod === id && "bg-card")}>{label}</button>
                  ))}
                </div>
              </div>
              {districts.error ? <p className="text-sm">{districts.error}</p> : null}
              {!districts.data && districts.loading ? <p className="text-sm">Считаю районы…</p> : null}
              {districts.data?.rows.length ? (
                <ol className="grid gap-2">
                  {districts.data.rows.map((row) => {
                    const max = districts.data?.rows[0]?.orders || 1;
                    return (
                      <li key={row.name}>
                        <button type="button" aria-pressed={district === row.name} onClick={() => setDistrict(district === row.name ? "" : row.name)} className="crm-cal-district w-full rounded-lg border px-3 py-2 text-left">
                          <span className="flex items-baseline justify-between gap-2">
                            <b className="min-w-0 wrap-anywhere">{row.name}</b>
                            <span className="shrink-0 text-xs font-semibold tabular-nums">{row.orders} зак.</span>
                          </span>
                          {districts.data?.showMoney && row.revenue != null ? (
                            <span className="mt-0.5 block text-xs">{money(row.revenue)} · средний {money(row.average || 0)}</span>
                          ) : null}
                          <span className="crm-cal-district-bar mt-1 block" style={{ width: `${Math.max(8, (row.orders / max) * 100)}%` }} />
                        </button>
                      </li>
                    );
                  })}
                </ol>
              ) : districts.data ? <p className="crm-cal-district-empty text-sm">За этот период районов нет.</p> : null}
            </section>
          ) : null}
        </div>
      ) : null}
      </div>
      <TaskFormDialog
        open={Boolean(taskForm)}
        day={taskForm?.day || selectedDay}
        time={taskForm?.time}
        taskId={taskForm?.taskId}
        calendar
        onClose={() => setTaskForm(null)}
        onSaved={() => void reload()}
      />
    </div>
    </CalendarReturnContext.Provider>
  );
}
