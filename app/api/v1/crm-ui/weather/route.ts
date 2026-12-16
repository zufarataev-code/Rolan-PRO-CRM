import { NextResponse, type NextRequest } from "next/server";

import { getRequestSession } from "@/lib/auth/server";
import { OFFICE_POINT, readOfficeWeather, type OfficeWeather } from "@/features/crm-shell/office-weather";

export const dynamic = "force-dynamic";

const FRESH_MS = 15 * 60 * 1000;
let cached: { at: number; weather: OfficeWeather } | null = null;

/** Current weather for the office. One shared answer for fifteen minutes. A failure is quiet. */
export async function GET(request: NextRequest) {
  const session = await getRequestSession(request);
  if (!session) return NextResponse.json({ ok: false }, { status: 401 });
  const now = Date.now();
  if (cached && now - cached.at < FRESH_MS) {
    return NextResponse.json({ ok: true, ...cached.weather }, { headers: { "Cache-Control": "private, max-age=900" } });
  }
  try {
    const url = new URL("https://api.open-meteo.com/v1/forecast");
    url.searchParams.set("latitude", String(OFFICE_POINT.latitude));
    url.searchParams.set("longitude", String(OFFICE_POINT.longitude));
    url.searchParams.set("current", "temperature_2m,weather_code");
    url.searchParams.set("temperature_unit", "fahrenheit");
    url.searchParams.set("timezone", "America/Los_Angeles");
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(4000) });
    if (!response.ok) throw new Error("weather");
    const weather = readOfficeWeather(await response.json());
    if (!weather) throw new Error("weather");
    cached = { at: now, weather };
    return NextResponse.json({ ok: true, ...weather }, { headers: { "Cache-Control": "private, max-age=900" } });
  } catch {
    return NextResponse.json({ ok: false }, { headers: { "Cache-Control": "private, max-age=60" } });
  }
}
