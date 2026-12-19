"use client";

import { useEffect, useState } from "react";

import { workdayStatus, type Workday } from "@/features/crm-shell/office-clock";

type Weather = { tempF: number; code: number } | null;

function WeatherMark({ code }: { code: number }) {
  const rain = code >= 51 && code < 80;
  const snow = code >= 71 && code <= 77;
  const storm = code >= 95;
  const cloud = code >= 2 && code < 51;
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" className="rp-office-mark">
      {storm || rain || snow ? <path d="M6 15h10a4 4 0 0 0 0-8 5 5 0 0 0-9.5 1.5A3.5 3.5 0 0 0 6 15z" /> : null}
      {storm ? <path d="M11 16l-2 4h3l-2 3" /> : null}
      {rain ? <path d="M8 17v3M12 17v3M16 17v3" /> : null}
      {snow ? <path d="M9 18h.1M12 19h.1M15 18h.1" /> : null}
      {!rain && !snow && !storm ? <circle cx="12" cy="12" r={cloud ? 3.2 : 4.2} /> : null}
      {cloud && !rain && !snow && !storm ? <path d="M8 16h9a3 3 0 0 0-.4-6 4 4 0 0 0-7.6 1.2A2.8 2.8 0 0 0 8 16z" /> : null}
    </svg>
  );
}

/** Weather, Los Angeles time, and the manager's workday. One fetch for the visit. */
export function OfficeBar() {
  // The clock is filled in after mount. A minute that ticks between the server
  // and the browser is a text mismatch, and the phone check treats that as a crash.
  const [day, setDay] = useState<Workday | null>(null);
  const [weather, setWeather] = useState<Weather>(null);

  useEffect(() => {
    const tick = () => setDay(workdayStatus(new Date()));
    tick();
    const timer = window.setInterval(tick, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/v1/crm-ui/weather", { signal: controller.signal, cache: "force-cache" })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { ok?: boolean; tempF?: number; code?: number } | null) => {
        if (body?.ok && Number.isFinite(body.tempF)) setWeather({ tempF: Number(body.tempF), code: Number(body.code) });
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  return (
    <div className="rp-office" title="Agoura Hills · Лос-Анджелес">
      {weather ? (
        <span className="rp-office-weather">
          <WeatherMark code={weather.code} />
          <b>{weather.tempF}°</b>
        </span>
      ) : null}
      <time dateTime={day?.clock ?? ""}>{day?.clock ?? "--:--"}</time>
      <span className="rp-office-meter" aria-hidden="true">
        <i style={{ width: `${Math.round((day?.progress ?? 0) * 100)}%` }} />
      </span>
      <span className="rp-office-left">{day?.label ?? ""}</span>
    </div>
  );
}
