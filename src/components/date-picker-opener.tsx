"use client";

import { useEffect } from "react";

import { openDatePickerOnClick } from "@/features/crm-shell/date-field";

/** Mounted once in the root layout: every date or time field opens its calendar on a click. */
export function DatePickerOpener() {
  useEffect(() => {
    const onClick = (event: MouseEvent) => openDatePickerOnClick({ target: event.target, pointerType: (event as PointerEvent).pointerType });
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);
  return null;
}
