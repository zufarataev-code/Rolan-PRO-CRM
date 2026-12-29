"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { NavigationIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { CrmCalendarEvent, CrmCalendarMap } from "@/features/crm-shell/types";
import { calendarKindColor } from "@/features/crm-shell/calendar";
import { calendarEventHref, routeHref, sortByTime, type CalendarViewerRole } from "@/features/crm-shell/calendar-route";
import { googleMapsErrorCode, googleMapsErrorReason } from "@/features/crm-shell/calendar-map-errors";

const cnMap = (neon: boolean) => neon
  ? "crm-cal-neon-map bg-card mb-4 overflow-hidden rounded-xl border"
  : "bg-card mb-4 overflow-hidden rounded-xl border";

/*
 * The calendar map of the new interface — the same Google Map the working
 * calendar shows beside its schedule. Points the working map already found come
 * with the events (db.geocache); the rest are looked up here once and kept in
 * this browser, the way the working calendar does it.
 *
 * When Google refuses the key (Owner, 2026-12-20: «For development purposes only» and «При загрузке
 * Google Карт возникла проблема»), the same points are drawn on the free OpenStreetMap map — the one the
 * working calendar falls back to — and the screen says why Google refused.
 */

type Point = { lat: number; lng: number };
type GoogleMaps = any;

declare global {
  interface Window {
    __rolanproCrmMapsPromise?: Promise<GoogleMaps>;
    __rolanproCrmMapsReady?: () => void;
    /** The first error Google reported for the key in this visit. */
    __rolanproMapsError?: string;
    __rolanproMapsWatching?: boolean;
    __rolanproLeafletPromise?: Promise<GoogleMaps>;
    L?: GoogleMaps;
  }
}

const MAP_ERROR_EVENT = "rolanpro-maps-error";
// The same Leaflet build the working calendar loads, checked by its published hashes.
const LEAFLET_JS = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
const LEAFLET_JS_SRI = "sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=";
const LEAFLET_CSS = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
const LEAFLET_CSS_SRI = "sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=";

function reportMapsError(code: string) {
  if (window.__rolanproMapsError) return;
  window.__rolanproMapsError = code;
  window.dispatchEvent(new Event(MAP_ERROR_EVENT));
}

/** Google says why it refused the key only in the console; the calendar listens for that line. */
function watchGoogleErrors() {
  if (window.__rolanproMapsWatching) return;
  window.__rolanproMapsWatching = true;
  const original = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    try {
      const code = googleMapsErrorCode(args.map((arg) => (typeof arg === "string" ? arg : arg instanceof Error ? arg.message : "")).join(" "));
      if (code) reportMapsError(code);
    } catch {
      /* never stop the console */
    }
    original(...args);
  };
  (window as Window & { gm_authFailure?: () => void }).gm_authFailure = () => reportMapsError("AuthFailure");
}

function loadLeaflet(): Promise<GoogleMaps> {
  if (window.L?.map) return Promise.resolve(window.L);
  if (window.__rolanproLeafletPromise) return window.__rolanproLeafletPromise;
  window.__rolanproLeafletPromise = new Promise((resolve, reject) => {
    if (!document.getElementById("rolanpro-crm-leaflet-css")) {
      const link = document.createElement("link");
      link.id = "rolanpro-crm-leaflet-css";
      link.rel = "stylesheet";
      link.href = LEAFLET_CSS;
      link.integrity = LEAFLET_CSS_SRI;
      link.crossOrigin = "";
      document.head.appendChild(link);
    }
    const script = document.createElement("script");
    script.id = "rolanpro-crm-leaflet";
    script.async = true;
    script.src = LEAFLET_JS;
    script.integrity = LEAFLET_JS_SRI;
    script.crossOrigin = "";
    script.onload = () => (window.L?.map ? resolve(window.L) : reject(new Error("Резервная карта не запустилась")));
    script.onerror = () => {
      window.__rolanproLeafletPromise = undefined;
      script.remove();
      reject(new Error("Резервная карта не загрузилась"));
    };
    document.head.appendChild(script);
  });
  return window.__rolanproLeafletPromise;
}

const safeColor = (color: string) => (/^#[0-9a-f]{3,8}$/i.test(color) ? color : "#64748b");

/** A round pin with a number (or ★ for the office) in the event's colour, for the free map. */
function leafletPin(L: GoogleMaps, text: string, color: string, size: number) {
  const pin = document.createElement("span");
  pin.textContent = text;
  pin.style.cssText = `display:flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;border-radius:50%;background:${safeColor(color)};color:#fff;font:800 11px/1 system-ui,sans-serif;border:2px solid #fff;box-shadow:0 1px 5px rgba(0,0,0,.4)`;
  return L.divIcon({ className: "", html: pin.outerHTML, iconSize: [size, size], iconAnchor: [size / 2, size / 2], popupAnchor: [0, -size / 2] });
}

const CACHE_KEY = "rp-crm-geocache:v1";
const SCRIPT_ID = "rolanpro-crm-google-maps";

function readCache(): Record<string, Point | null> {
  try {
    return JSON.parse(window.localStorage.getItem(CACHE_KEY) || "{}") as Record<string, Point | null>;
  } catch {
    return {};
  }
}

function writeCache(cache: Record<string, Point | null>) {
  try {
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    /* private window: the map still works, it only looks addresses up again next time */
  }
}

function loadGoogleMaps(key: string): Promise<GoogleMaps> {
  const w = window as Window & { google?: { maps?: GoogleMaps } };
  if (w.google?.maps?.Map) return Promise.resolve(w.google.maps);
  if (window.__rolanproCrmMapsPromise) return window.__rolanproCrmMapsPromise;
  window.__rolanproCrmMapsPromise = new Promise((resolve, reject) => {
    window.__rolanproCrmMapsReady = () => (w.google?.maps?.Map ? resolve(w.google.maps) : reject(new Error("Google Maps не запустилась")));
    if (document.getElementById(SCRIPT_ID)) return;
    const script = document.createElement("script");
    script.id = SCRIPT_ID;
    script.async = true;
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&loading=async&callback=__rolanproCrmMapsReady`;
    script.onerror = () => {
      window.__rolanproCrmMapsPromise = undefined;
      // Drop the failed tag so the next open downloads the script again instead of waiting forever.
      script.remove();
      reject(new Error("Google Maps не загрузилась"));
    };
    document.head.appendChild(script);
  });
  return window.__rolanproCrmMapsPromise;
}

let lastNominatimAt = 0;
/** The working calendar's own free lookup (OpenStreetMap), used when Google refuses to geocode with this key. */
async function nominatim(address: string): Promise<Point | null> {
  const wait = Math.max(0, 1100 - (Date.now() - lastNominatimAt));
  if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
  lastNominatimAt = Date.now();
  try {
    const response = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(address)}`, { headers: { Accept: "application/json" } });
    if (!response.ok) return null;
    const rows = (await response.json()) as { lat: string; lon: string }[];
    return rows[0] ? { lat: Number(rows[0].lat), lng: Number(rows[0].lon) } : null;
  } catch {
    return null;
  }
}

function googleGeocode(geocoder: GoogleMaps, address: string): Promise<{ point: Point | null; denied: boolean }> {
  return new Promise((resolve) => {
    geocoder.geocode({ address }, (results: { geometry?: { location?: { lat(): number; lng(): number } } }[] | null, status: string) => {
      const location = results?.[0]?.geometry?.location;
      if (status === "OK" && location) resolve({ point: { lat: location.lat(), lng: location.lng() }, denied: false });
      else resolve({ point: null, denied: status === "REQUEST_DENIED" });
    });
  });
}

function infoContent(event: CrmCalendarEvent, index: number, role: CalendarViewerRole) {
  const root = document.createElement("div");
  root.style.cssText = "font:13px/1.4 system-ui,sans-serif;max-width:240px;color:#1f2a24";
  const line = (text: string, bold = false, color = "") => {
    if (!text) return;
    const row = document.createElement("div");
    row.textContent = text;
    if (bold) row.style.fontWeight = "700";
    if (color) row.style.color = color;
    root.appendChild(row);
  };
  line(`${index}. ${event.time} · ${event.title}`, true, calendarKindColor(event.kind, event.color));
  line(event.client, true);
  line(event.address);
  line(event.people);
  const links = document.createElement("div");
  links.style.cssText = "display:flex;gap:12px;margin-top:6px";
  if (event.projectId) {
    const open = document.createElement("a");
    open.href = calendarEventHref(event, role, window.location.pathname + window.location.search);
    open.textContent = "Открыть проект";
    open.style.fontWeight = "600";
    links.appendChild(open);
  }
  const nav = document.createElement("a");
  nav.href = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(event.address)}`;
  nav.target = "_blank";
  nav.rel = "noreferrer";
  nav.textContent = "Навигация";
  links.appendChild(nav);
  root.appendChild(links);
  return root;
}

/** Dark emerald map. Settings may replace this JSON or name a Google Map ID. */
export const NEON_MAP_STYLES = [
  { elementType: "geometry", stylers: [{ color: "#06241f" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#d7f6ea" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#041614" }] },
  { featureType: "road", elementType: "geometry", stylers: [{ color: "#0d3b34" }] },
  { featureType: "road", elementType: "geometry.stroke", stylers: [{ color: "#8fd0b4" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#031614" }] },
  { featureType: "poi", stylers: [{ visibility: "off" }] },
  { featureType: "transit", stylers: [{ visibility: "off" }] },
];

function hideGoogleErrorBox(root: HTMLElement | null) {
  const boxes = document.querySelectorAll(".gm-err-container, .dismissButton");
  boxes.forEach((node) => {
    (node as HTMLElement).style.display = "none";
  });
  if (root) root.querySelectorAll(".gm-err-container").forEach((node) => {
    (node as HTMLElement).style.display = "none";
  });
}

export function CalendarMap({ events, config, routeDayLabel, routeEvents, neon = false, role = "owner" }: {
  /** Events to put on the map (already filtered by the chips). */
  events: CrmCalendarEvent[];
  config: CrmCalendarMap | undefined;
  routeDayLabel: string;
  /** The selected day's events, for «Маршрут дня». */
  routeEvents: CrmCalendarEvent[];
  /** Owner and manager map: dark neon style, and an emerald card if Google cannot draw. */
  neon?: boolean;
  role?: CalendarViewerRole;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<{ provider: "google" | "free"; map: GoogleMaps; el: HTMLElement } | null>(null);
  const markersRef = useRef<GoogleMaps[]>([]);
  const [status, setStatus] = useState("");
  const [failed, setFailed] = useState("");
  const key = config?.key?.trim() ?? "";
  const officeAddress = config?.office?.trim() ?? "";
  // Why Google is not drawing: its own error, a script that did not load, or no key on the server.
  const [googleError, setGoogleError] = useState(() => (key ? (typeof window === "undefined" ? "" : window.__rolanproMapsError ?? "") : "NoKey"));
  const googleReady = Boolean(key && !googleError);
  const provider: "google" | "free" | "unavailable" = googleReady ? "google" : neon ? "unavailable" : "free";

  const placed = useMemo(() => {
    const rows = events.filter((event) => event.address.trim());
    return neon ? rows : sortByTime(rows);
  }, [events, neon]);
  const route = useMemo(() => routeHref(officeAddress, routeEvents), [officeAddress, routeEvents]);

  useEffect(() => {
    if (!key) return;
    watchGoogleErrors();
    const sync = () => setGoogleError(window.__rolanproMapsError ?? "");
    sync();
    window.addEventListener(MAP_ERROR_EVENT, sync);
    return () => window.removeEventListener(MAP_ERROR_EVENT, sync);
  }, [key]);

  // The free map lives outside React; take it down when the calendar closes.
  // A zoom still running on a closed map reads a pane that is already gone.
  useEffect(() => () => {
    const current = mapRef.current;
    if (current?.provider === "free") {
      current.map.stop?.();
      current.map.remove();
    }
    mapRef.current = null;
  }, []);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    let cancelled = false;
    (async () => {
      if (provider !== "google" && provider !== "free") return;
      let maps: GoogleMaps;
      try {
        maps = provider === "google" ? await loadGoogleMaps(key) : await loadLeaflet();
      } catch (error) {
        if (cancelled) return;
        if (provider === "google") reportMapsError("LoadFailed");
        else setFailed(error instanceof Error ? error.message : "Карта не загрузилась");
        return;
      }
      if (cancelled || rootRef.current !== el) return;
      const center = { lat: config?.lat ?? 34.0522, lng: config?.lon ?? -118.2437 };
      if (mapRef.current && mapRef.current.el !== el) {
        // Google refused after drawing: its map is gone with its box, the free map takes the new box.
        if (mapRef.current.provider === "free") {
          mapRef.current.map.stop?.();
          mapRef.current.map.remove();
        }
        mapRef.current = null;
        markersRef.current = [];
      }
      if (!mapRef.current) {
        const mapId = config?.mapId?.trim() || "";
        const styles = Array.isArray(config?.styles) && config.styles.length ? config.styles : NEON_MAP_STYLES;
        const map = provider === "google"
          ? new maps.Map(el, {
            center,
            zoom: config?.zoom ?? 10,
            mapTypeControl: false,
            streetViewControl: false,
            fullscreenControl: true,
            ...(neon && mapId ? { mapId } : neon ? { styles } : {}),
          })
          : maps.map(el, { scrollWheelZoom: false }).setView([center.lat, center.lng], config?.zoom ?? 10);
        if (neon) hideGoogleErrorBox(el);
        if (provider === "free") {
          maps.tileLayer("https://{s}.basemaps.cartocdn.com/voyager/{z}/{x}/{y}@2x.png", {
            maxZoom: 19,
            subdomains: "abcd",
            attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> © <a href="https://carto.com/attributions">CARTO</a>',
          }).addTo(map);
          window.setTimeout(() => {
            if (mapRef.current?.map === map && map.getContainer?.()?.isConnected) map.invalidateSize();
          }, 250);
        }
        mapRef.current = { provider, map, el };
      }
      const map = mapRef.current.map;
      markersRef.current.forEach((marker) => (provider === "google" ? marker.setMap(null) : marker.remove()));
      markersRef.current = [];
      const info = provider === "google" ? new maps.InfoWindow() : null;
      const points: Point[] = [];
      const cache = readCache();
      const geocoder = provider === "google" ? new maps.Geocoder() : null;
      let googleDenied = !geocoder;
      const locate = async (address: string, known: Point | null) => {
        if (known) return known;
        const cacheKey = address.trim().toLowerCase();
        // Only found points are remembered: a lookup that failed (network, quota) is tried again next time.
        if (cache[cacheKey]) return cache[cacheKey];
        let point: Point | null = null;
        if (!googleDenied) {
          const found = await googleGeocode(geocoder, address);
          point = found.point;
          googleDenied = found.denied;
        }
        if (!point && googleDenied) point = await nominatim(address);
        if (point) {
          cache[cacheKey] = point;
          writeCache(cache);
        }
        return point;
      };
      const pin = (point: Point, text: string, color: string, title: string, size: number, content?: () => HTMLElement) => {
        if (provider === "google") {
          const marker = new maps.Marker({
            map,
            position: point,
            title,
            label: { text, color: "#fff", fontWeight: "800", fontSize: "11px" },
            zIndex: text === "★" ? 1000 : undefined,
            icon: neon
              ? { url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${size + 10}" height="${size + 10}"><circle cx="${(size + 10) / 2}" cy="${(size + 10) / 2}" r="${size / 2}" fill="${safeColor(color)}" stroke="#eafff6" stroke-width="2"/><text x="50%" y="54%" text-anchor="middle" fill="#041614" font-size="12" font-weight="800" font-family="system-ui">${text}</text></svg>`)}`, scaledSize: new maps.Size(size + 10, size + 10), anchor: new maps.Point((size + 10) / 2, (size + 10) / 2) }
              : { path: maps.SymbolPath.CIRCLE, scale: size / 2, fillColor: color, fillOpacity: 0.95, strokeColor: "#fff", strokeWeight: 2 },
          });
          if (content) marker.addListener("click", () => {
            info.setContent(content());
            info.open({ map, anchor: marker });
          });
          markersRef.current.push(marker);
        } else {
          const marker = maps.marker([point.lat, point.lng], { icon: leafletPin(maps, text, color, size), title, zIndexOffset: text === "★" ? 1000 : 0 }).addTo(map);
          if (content) marker.bindPopup(() => content());
          markersRef.current.push(marker);
        }
        points.push(point);
      };

      let shown = 0;
      if (officeAddress) {
        const office = await locate(officeAddress, null);
        if (cancelled) return;
        if (office) pin(office, "★", "#1f2a24", `Офис: ${officeAddress}`, 22);
      }
      setStatus(placed.length ? "Ищу адреса на карте…" : "");
      for (const [index, event] of placed.entries()) {
        const known = event.lat != null && event.lon != null ? { lat: event.lat, lng: event.lon } : null;
        const point = await locate(event.address, known);
        if (cancelled) return;
        if (!point) continue;
        shown += 1;
        const number = event.mapNumber || index + 1;
        pin(point, String(number), calendarKindColor(event.kind, event.color), `${event.time} · ${event.client} · ${event.address}`, neon ? 28 : 24, () => infoContent(event, number, role));
      }
      if (cancelled) return;
      if (neon) hideGoogleErrorBox(rootRef.current);
      if (shown) {
        if (provider === "google") {
          const bounds = new maps.LatLngBounds();
          points.forEach((point) => bounds.extend(point));
          map.fitBounds(bounds, 48);
        } else {
          map.fitBounds(points.map((point) => [point.lat, point.lng]), { padding: [40, 40], maxZoom: 15 });
        }
      }
      const missing = placed.length - shown;
      setStatus(placed.length ? `На карте: ${shown} из ${placed.length}${missing ? ` (адрес не найден: ${missing})` : ""}` : "В этом периоде нет событий с адресом.");
    })();
    return () => {
      cancelled = true;
      const current = mapRef.current;
      if (current?.provider === "free") current.map.stop?.();
    };
  }, [provider, key, placed, config?.lat, config?.lon, config?.zoom, config?.mapId, config?.styles, officeAddress, neon, role]);

  if (neon && provider === "unavailable") {
    return (
      <section className="crm-cal-map-fallback mb-4 rounded-xl border px-4 py-6" aria-label="Карта заказов">
        <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center">
          <div className="min-w-0 sm:flex-1">
            <p className="text-base font-bold">Карта временно недоступна</p>
            <p className="mt-1 text-sm">Календарь и районы работают без карты.</p>
          </div>
          {route ? (
            <Button asChild size="sm" variant="outline" className="max-w-full">
              <a href={route} target="_blank" rel="noreferrer" className="max-w-full whitespace-normal">
                <NavigationIcon /> Маршрут: {routeDayLabel}
              </a>
            </Button>
          ) : null}
        </div>
      </section>
    );
  }

  return (
    <section className={cnMap(neon)} aria-label={neon ? "Карта заказов" : "Карта событий"}>
      <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
        <span className="text-sm font-bold">{neon ? "Карта заказов" : "Карта"}</span>
        {status ? <span className="text-muted-foreground text-xs">{status}</span> : null}
        <span className="flex-1" />
        {route ? (
          <Button asChild size="sm" variant="outline">
            <a href={route} target="_blank" rel="noreferrer">
              <NavigationIcon /> Маршрут: {routeDayLabel}
            </a>
          </Button>
        ) : null}
      </div>
      {provider === "free" ? (
        <p className="text-muted-foreground border-b px-3 py-1.5 text-xs" data-maps-error={googleError}>
          Бесплатная карта OpenStreetMap. Google Maps не открылась: {googleMapsErrorReason(googleError)}
          {googleError && !["NoKey", "LoadFailed", "AuthFailure"].includes(googleError) ? (
            <span className="hidden sm:inline"> (код Google: {googleError})</span>
          ) : null}
          .
        </p>
      ) : null}
      {failed ? (
        neon ? (
          <div className="crm-cal-map-fallback px-4 py-6">
            <p className="text-base font-bold">Карта временно недоступна</p>
            <p className="mt-1 text-sm">Календарь и районы работают без карты.</p>
          </div>
        ) : (
          <p className="text-destructive p-4 text-sm">{failed}. Маршрут дня всё равно открывается в Google Maps.</p>
        )
      ) : (
        // The box is new for each kind of map; isolate keeps the free map's layers under the CRM's bars.
        <div key={provider} ref={rootRef} className="bg-muted isolate h-[260px] w-full sm:h-[360px] lg:h-[440px]" />
      )}
    </section>
  );
}
