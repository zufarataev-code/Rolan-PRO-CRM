"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { NavigationIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { CrmCalendarEvent, CrmCalendarMap } from "@/features/crm-shell/types";
import { routeHref, sortByTime } from "@/features/crm-shell/calendar-route";

/*
 * The calendar map of the new interface — the same Google Map the working
 * calendar shows beside its schedule. Points the working map already found come
 * with the events (db.geocache); the rest are looked up here once and kept in
 * this browser, the way the working calendar does it.
 */

type Point = { lat: number; lng: number };
type GoogleMaps = any;

declare global {
  interface Window {
    __rolanproCrmMapsPromise?: Promise<GoogleMaps>;
    __rolanproCrmMapsReady?: () => void;
  }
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

function infoContent(event: CrmCalendarEvent, index: number) {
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
  line(`${index}. ${event.time} · ${event.title}`, true, event.color);
  line(event.client, true);
  line(event.address);
  line(event.people);
  const links = document.createElement("div");
  links.style.cssText = "display:flex;gap:12px;margin-top:6px";
  if (event.projectId) {
    const open = document.createElement("a");
    open.href = `/crm/projects/${encodeURIComponent(event.projectId)}`;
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

export function CalendarMap({ events, config, routeDayLabel, routeEvents }: {
  /** Events to put on the map (already filtered by the chips). */
  events: CrmCalendarEvent[];
  config: CrmCalendarMap | undefined;
  routeDayLabel: string;
  /** The selected day's events, for «Маршрут дня». */
  routeEvents: CrmCalendarEvent[];
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<GoogleMaps | null>(null);
  const markersRef = useRef<GoogleMaps[]>([]);
  const [status, setStatus] = useState("");
  const [failed, setFailed] = useState("");
  const key = config?.key?.trim() ?? "";
  const officeAddress = config?.office?.trim() ?? "";

  const placed = useMemo(() => sortByTime(events.filter((event) => event.address.trim())), [events]);
  const route = useMemo(() => routeHref(officeAddress, routeEvents), [officeAddress, routeEvents]);

  useEffect(() => {
    if (!key || !rootRef.current) return;
    let cancelled = false;
    // Google calls this when it refuses the key (wrong key, Maps not enabled, address limits).
    (window as Window & { gm_authFailure?: () => void }).gm_authFailure = () => setFailed("Google не принял ключ Google Maps");
    (async () => {
      let maps: GoogleMaps;
      try {
        maps = await loadGoogleMaps(key);
      } catch (error) {
        if (!cancelled) setFailed(error instanceof Error ? error.message : "Google Maps не загрузилась");
        return;
      }
      if (cancelled || !rootRef.current) return;
      if (!mapRef.current) {
        mapRef.current = new maps.Map(rootRef.current, {
          center: { lat: config?.lat ?? 34.0522, lng: config?.lon ?? -118.2437 },
          zoom: config?.zoom ?? 10,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: true,
        });
      }
      const map = mapRef.current;
      markersRef.current.forEach((marker) => marker.setMap(null));
      markersRef.current = [];
      const info = new maps.InfoWindow();
      const bounds = new maps.LatLngBounds();
      const cache = readCache();
      const geocoder = new maps.Geocoder();
      let googleDenied = false;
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

      let shown = 0;
      if (officeAddress) {
        const office = await locate(officeAddress, null);
        if (cancelled) return;
        if (office) {
          const marker = new maps.Marker({ map, position: office, title: `Офис: ${officeAddress}`, label: { text: "★", color: "#fff", fontWeight: "800" }, zIndex: 1000,
            icon: { path: maps.SymbolPath.CIRCLE, scale: 11, fillColor: "#1f2a24", fillOpacity: 1, strokeColor: "#fff", strokeWeight: 2 } });
          markersRef.current.push(marker);
          bounds.extend(office);
        }
      }
      setStatus(placed.length ? "Ищу адреса на карте…" : "");
      for (const [index, event] of placed.entries()) {
        const known = event.lat != null && event.lon != null ? { lat: event.lat, lng: event.lon } : null;
        const point = await locate(event.address, known);
        if (cancelled) return;
        if (!point) continue;
        shown += 1;
        const marker = new maps.Marker({
          map,
          position: point,
          title: `${event.time} · ${event.client} · ${event.address}`,
          label: { text: String(index + 1), color: "#fff", fontWeight: "800", fontSize: "11px" },
          icon: { path: maps.SymbolPath.CIRCLE, scale: 12, fillColor: event.color, fillOpacity: 0.95, strokeColor: "#fff", strokeWeight: 2 },
        });
        marker.addListener("click", () => {
          info.setContent(infoContent(event, index + 1));
          info.open({ map, anchor: marker });
        });
        markersRef.current.push(marker);
        bounds.extend(point);
      }
      if (cancelled) return;
      if (shown) map.fitBounds(bounds, 48);
      const missing = placed.length - shown;
      setStatus(placed.length ? `На карте: ${shown} из ${placed.length}${missing ? ` (адрес не найден: ${missing})` : ""}` : "В этом периоде нет событий с адресом.");
    })();
    return () => {
      cancelled = true;
    };
  }, [key, placed, config?.lat, config?.lon, config?.zoom, officeAddress]);

  return (
    <section className="bg-card mb-4 overflow-hidden rounded-xl border" aria-label="Карта событий">
      <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
        <span className="text-sm font-bold">Карта</span>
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
      {!key ? (
        <p className="text-muted-foreground p-4 text-sm">
          Карта не показывается: на сервере CRM не задан ключ Google Maps (GOOGLE_MAPS_BROWSER_API_KEY). Маршрут дня всё равно открывается в Google Maps.
        </p>
      ) : failed ? (
        <p className="text-destructive p-4 text-sm">{failed}. Проверьте ключ Google Maps на сервере CRM.</p>
      ) : (
        <div ref={rootRef} className="bg-muted h-[360px] w-full lg:h-[440px]" />
      )}
    </section>
  );
}
