import { CALENDAR_KINDS, type CalendarMode } from "./calendar";

/** Calendar navigation is the same for every role. The URL never contains project/role data. */
export type CalendarView = {
  mode: CalendarMode;
  anchor: string;
  selected: string;
  kind: string;
  showMap: boolean;
  mapScope: "period" | "day";
  districtPeriod: "3" | "6" | "12" | "all";
  district: string;
};

const MODES = ["day", "week", "month"] as const;
const DISTRICT_PERIODS = ["3", "6", "12", "all"] as const;
const KINDS = new Set<string>(CALENDAR_KINDS.map(kind => kind.id));

function dateKey(value: string | null): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(value + "T00:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value ? value : null;
}

// A district can include spaces/non-ASCII letters. Keep the return link in the safe URL alphabet.
function encodeDistrict(value: string) {
  return btoa(String.fromCharCode(...new TextEncoder().encode(value.slice(0, 120)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function decodeDistrict(value: string | null) {
  if (!value || !/^[A-Za-z0-9_-]{1,640}$/.test(value)) return "";
  try {
    const bytes = Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).slice(0, 120);
  } catch { return ""; }
}

export function readCalendarView(search: string, today: string, defaultMap: boolean): CalendarView {
  const query = new URLSearchParams(search);
  const mode = MODES.find(item => item === query.get("mode")) ?? "week";
  const anchor = dateKey(query.get("day")) ?? today;
  const kind = query.get("kind") || "all";
  return {
    mode, anchor,
    selected: dateKey(query.get("selected")) ?? anchor,
    kind: KINDS.has(kind) ? kind : "all",
    showMap: query.get("map") === "1" ? true : query.get("map") === "0" ? false : defaultMap,
    mapScope: query.get("mapScope") === "day" ? "day" : "period",
    districtPeriod: DISTRICT_PERIODS.find(item => item === query.get("districtPeriod")) ?? "12",
    district: decodeDistrict(query.get("district64")),
  };
}

/** Date keys, enums and a bounded URL-safe token are the only serialized calendar state. */
export function calendarViewHref(view: CalendarView) {
  const params = new URLSearchParams({ mode: view.mode, day: view.anchor, selected: view.selected, kind: view.kind, map: view.showMap ? "1" : "0", mapScope: view.mapScope, districtPeriod: view.districtPeriod });
  if (view.district) params.set("district64", encodeDistrict(view.district));
  return "/crm/calendar?" + params.toString();
}

/** A field card is a legacy page; a return there may target only the shared Calendar. */
export function safeCalendarReturnTo(value: string | null | undefined) {
  if (!value || value.length > 1800 || !/^\/crm\/calendar(?:\?[A-Za-z0-9_=&-]+)?$/.test(value)) return null;
  return value;
}
