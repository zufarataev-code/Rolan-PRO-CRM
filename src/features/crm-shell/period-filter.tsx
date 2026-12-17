"use client";

import { useEffect, useMemo, useState } from "react";

import { CRM_PERIODS, periodCounts, periodDays, periodTitle, rowsInPeriod, type CrmPeriod } from "./period";

type DateOf<T> = (row: T) => string | Date | null | undefined;

const STORAGE = "rp-crm-period:";

/**
 * The period of one screen and the rows it leaves. Each screen keeps its own choice in this browser,
 * so «Эта неделя» on the projects stays when the person comes back.
 */
export function useCrmPeriod<T>(screen: string, rows: T[], dateOf: DateOf<T>) {
  const [period, setPeriodState] = useState<CrmPeriod>("all");
  const [day, setDay] = useState("");
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE + screen);
      if (saved && CRM_PERIODS.some((item) => item.id === saved)) setPeriodState(saved as CrmPeriod);
    } catch {
      // Private mode: the choice simply is not kept.
    }
  }, [screen]);
  const setPeriod = (next: CrmPeriod) => {
    setPeriodState(next);
    setDay("");
    try {
      window.localStorage.setItem(STORAGE + screen, next);
    } catch {
      // Not kept; the filter still works for this visit.
    }
  };
  // `dateOf` is a fresh arrow on each render; the rows and the choice are what change the result.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shown = useMemo(() => rowsInPeriod(rows, dateOf, period, day), [rows, period, day]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const counts = useMemo(() => periodCounts(rows, dateOf), [rows]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const days = useMemo(() => periodDays(rows, dateOf, period), [rows, period]);
  return { period, setPeriod, day, setDay, rows: shown, counts, days, title: periodTitle(period, day), filtered: period !== "all" || !!day };
}

export type CrmPeriodState = Pick<ReturnType<typeof useCrmPeriod>, "period" | "setPeriod" | "day" | "setDay" | "counts" | "days">;

/**
 * The bar itself: Сегодня · Вчера · Эта неделя · Прошлая неделя · Этот месяц · Прошлый месяц · Всё время,
 * each with its count, and under a week or a month its days to narrow to one day.
 * `label` says which date counts on this screen («по дате создания», «по сроку»…).
 */
export function CrmPeriodFilter({ state, label = "Период" }: { state: CrmPeriodState; label?: string }) {
  const { period, setPeriod, day, setDay, counts, days } = state;
  return (
    <>
      <div className="crm-lead-period crm-period" role="group" aria-label={label}>
        <span className="crm-lead-period-label">{label}</span>
        <div className="crm-lead-period-seg">
          {CRM_PERIODS.map((item) => (
            <button key={item.id} type="button" aria-pressed={period === item.id && !day} onClick={() => setPeriod(item.id)}>
              {item.title}
              <i>{counts.get(item.id) ?? 0}</i>
            </button>
          ))}
        </div>
      </div>
      {days.length ? (
        <div className="crm-lead-days crm-period-days" role="group" aria-label="Дни">
          <button type="button" aria-pressed={!day} onClick={() => setDay("")}>
            {period === "week" || period === "lastweek" ? (period === "lastweek" ? "Вся прошлая неделя" : "Вся неделя") : "Весь месяц"}
            <b>{counts.get(period) ?? 0}</b>
          </button>
          {days.map((item) => (
            // A coming day is open only when something falls on it (a task due on Friday).
            <button key={item.key} type="button" aria-pressed={day === item.key} disabled={item.future && !item.count} onClick={() => setDay(day === item.key ? "" : item.key)}>
              {item.title}
              <b>{item.future && !item.count ? "—" : item.count}</b>
            </button>
          ))}
        </div>
      ) : null}
    </>
  );
}
