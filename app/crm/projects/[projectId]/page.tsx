"use client";

import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { runInWorkingCrm } from "@/features/crm-shell/working-frame";

type WorkWindow = {
  scheduleConsultationPrompt?: (id: string) => void;
  scheduleMeasurementPrompt?: (id: string) => void;
  scheduleInstallationPrompt?: (id: string) => void;
};
const scheduleActions = {
  consultation: "scheduleConsultationPrompt",
  measure: "scheduleMeasurementPrompt",
  install: "scheduleInstallationPrompt",
} as const;

/** The project card remains in the same frame. Calendar only opens its existing planner. */
export default function CrmProjectPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const choice = useSearchParams().get("schedule");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (choice !== "consultation" && choice !== "measure" && choice !== "install") return;
    let cancelled = false;
    let invoked = false;
    const method = scheduleActions[choice];
    void runInWorkingCrm<WorkWindow, true>(
      (win) => !cancelled && !invoked &&
        win.document.querySelector(".app-shell")?.getAttribute("data-rp-order-id") === projectId &&
        typeof win[method] === "function",
      (win) => {
        invoked = true;
        const url = new URL(window.location.href);
        url.searchParams.delete("schedule");
        window.history.replaceState(window.history.state, "", url);
        win[method]?.(projectId);
        return true;
      },
      22000,
    ).then((result) => {
      if (!cancelled && result === null) setFailed(true);
    }).catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => { cancelled = true; };
  }, [choice, projectId]);
  return failed ? <p role="alert" className="bg-card text-foreground fixed right-4 top-20 z-30 max-w-xs rounded-md border p-3 shadow-lg">Откройте назначение из карточки проекта.</p> : null;
}
