/** Agoura Hills, the company office, west of Los Angeles. */
export const OFFICE_POINT = { latitude: 34.136, longitude: -118.775 };

export type OfficeWeather = { tempF: number; code: number };

/** Reads the current hour from an Open-Meteo forecast body. Null when the body is not that. */
export function readOfficeWeather(body: unknown): OfficeWeather | null {
  if (!body || typeof body !== "object") return null;
  const current = (body as { current?: { temperature_2m?: unknown; weather_code?: unknown } }).current;
  const tempF = Math.round(Number(current?.temperature_2m));
  const code = Number(current?.weather_code);
  if (!Number.isFinite(tempF) || !Number.isFinite(code)) return null;
  return { tempF, code };
}
