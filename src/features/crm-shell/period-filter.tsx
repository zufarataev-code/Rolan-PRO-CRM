"use client";

import { useEffect, useMemo, useState } from "react";

import type { PeriodDateOf } from "./period";
import { PeriodBar } from "./period-bar";
import { parsePeriodChoice, periodChoiceKey, projectPeriodLabel, rowsInProjectPeriod, type PeriodChoice } from "./project-period";

const STORAGE = "rp-crm-period:";

/**
 * The period of one screen and the rows it leaves. Each screen keeps its own choice in this browser,
 * so «Неделя» on the clients stays when the person comes back. `first` is what a person who never chose sees.
 */
export function useCrmPeriod<T>(screen: string, rows: T[], dateOf: PeriodDateOf<T>, first: PeriodChoice = { unit: "all", offset: 0 }) {
  const [choice, setChoiceState] = useState<PeriodChoice>(first);
  useEffect(() => {
    try {
      const saved = parsePeriodChoice(window.localStorage.getItem(STORAGE + screen));
      if (saved) setChoiceState(saved);
    } catch {
      // Private mode: the choice simply is not kept.
    }
  }, [screen]);
  const setChoice = (next: PeriodChoice) => {
    setChoiceState(next);
    try {
      window.localStorage.setItem(STORAGE + screen, periodChoiceKey(next));
    } catch {
      // Not kept; the filter still works for this visit.
    }
  };
  const { unit, offset } = choice;
  // `dateOf` is a fresh arrow on each render; the rows and the choice are what change the result.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shown = useMemo(() => rowsInProjectPeriod(rows, dateOf, unit, offset), [rows, unit, offset]);
  return { choice, setChoice, rows: shown, title: projectPeriodLabel(unit, offset), filtered: unit !== "all" };
}

export type CrmPeriodState = Pick<ReturnType<typeof useCrmPeriod>, "choice" | "setChoice"> & { rows: unknown[] };

/** The bar of one screen. `label` says which date counts here («Добавлен», «Срок»…). */
export function CrmPeriodFilter({ state, label = "Период" }: { state: CrmPeriodState; label?: string }) {
  return (
    <div className="mb-3">
      <PeriodBar value={state.choice} onChange={state.setChoice} label={label} count={state.rows.length} />
    </div>
  );
}
