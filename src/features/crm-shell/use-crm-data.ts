"use client";

import { useCallback, useEffect, useState } from "react";

type State<T> = { data: T | null; error: string; loading: boolean };

/**
 * Owner, 2026-12-03: «что у нас с загрузкой, долго очень». Measured on the live CRM: a section of the
 * working CRM opens in 0.5 s, but «Проекты» took 1.9 s and «Клиенты» 2.5 s on EVERY visit — each time
 * the screen waited for the server to recount it from scratch.
 *
 * What a screen showed last is kept for the visit. Coming back to it, the person sees it at once and
 * the fresh answer replaces it a moment later. Nothing is kept between visits or between people: the
 * memory lives in this tab only and goes with it.
 */
const remembered = new Map<string, unknown>();
const REMEMBERED_MAX = 40;

function remember(path: string, data: unknown) {
  remembered.delete(path);
  remembered.set(path, data);
  if (remembered.size > REMEMBERED_MAX) remembered.delete(remembered.keys().next().value as string);
}

/** One small GET per screen: the browser receives the ready model, not the whole workspace. */
export function useCrmData<T>(path: string, options: { pollMs?: number } = {}) {
  const pollMs = options.pollMs ?? 0;
  const [state, setState] = useState<State<T>>({ data: null, error: "", loading: true });

  const load = useCallback(async (quiet = false) => {
    // What this screen showed last time is on display at once; the request below then refreshes it.
    const known = remembered.get(path) as T | undefined;
    const shownAtOnce = !quiet && known !== undefined;
    if (shownAtOnce) setState({ data: known, error: "", loading: false });
    const silent = quiet || shownAtOnce;
    // A background refresh keeps what is on the screen until the new answer arrives.
    if (!silent) setState((current) => ({ ...current, error: "", loading: true }));
    try {
      // Dates and month borders are computed for the time zone of this device, as in the working CRM.
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
      const response = await fetch(`${path}${path.includes("?") ? "&" : "?"}tz=${encodeURIComponent(zone)}`, { cache: "no-store", credentials: "same-origin" });
      if (response.status === 401) {
        window.location.href = "/login";
        return;
      }
      const body = (await response.json().catch(() => null)) as { data?: T; errors?: { message?: string }[] } | null;
      if (!response.ok || !body?.data) {
        if (silent) return;
        setState({ data: null, error: body?.errors?.[0]?.message || "Не удалось загрузить данные.", loading: false });
        return;
      }
      remember(path, body.data);
      setState({ data: body.data, error: "", loading: false });
    } catch {
      if (silent) return;
      setState((current) => ({ ...current, error: "Нет связи. Проверьте интернет и повторите.", loading: false }));
    }
  }, [path]);

  useEffect(() => {
    void load();
  }, [load]);

  // A screen people keep open while waiting (new leads) refreshes itself while it is visible.
  useEffect(() => {
    if (!pollMs) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load(true);
    }, pollMs);
    return () => window.clearInterval(timer);
  }, [load, pollMs]);

  const reload = useCallback(() => load(false), [load]);
  return { ...state, reload };
}
