"use client";

import { MoonIcon, SunIcon } from "lucide-react";
import { useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { CRM_THEME_ATTRIBUTE, CRM_THEME_CHANGE, CRM_THEME_TOGGLE } from "./theme-preference";

function subscribe(onChange: () => void) {
  window.addEventListener(CRM_THEME_CHANGE, onChange);
  return () => window.removeEventListener(CRM_THEME_CHANGE, onChange);
}
const isEmerald = () => document.documentElement.getAttribute(CRM_THEME_ATTRIBUTE) === "emerald";
const isServerEmerald = () => false;

export function CrmThemeToggle({ className }: { className?: string }) {
  const emerald = useSyncExternalStore(subscribe, isEmerald, isServerEmerald);
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label="Тёмная тема"
      aria-pressed={emerald}
      title={emerald ? "Светлая тема" : "Тёмная тема"}
      className={className}
      data-crm-theme-toggle
      onClick={() => window.dispatchEvent(new Event(CRM_THEME_TOGGLE))}
    >
      {emerald ? <SunIcon aria-hidden="true" /> : <MoonIcon aria-hidden="true" />}
    </Button>
  );
}
