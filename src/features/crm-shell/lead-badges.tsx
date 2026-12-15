"use client";

import { useState } from "react";
import { BotIcon, GlobeIcon, HeadsetIcon, HelpCircleIcon, MegaphoneIcon, PhoneIncomingIcon, SearchIcon, UsersIcon, type LucideIcon } from "lucide-react";

import { LEAD_DIRECTIONS, type LeadChannelCode, type LeadDirection, type LeadDirectionCode } from "@/features/leads/lead-direction";
import { cn } from "@/lib/utils";

/** One colour per channel, so Google, Facebook, the site and calls are told apart at a glance. */
export const CHANNEL_STYLE: Record<LeadChannelCode, { color: string; icon: LucideIcon }> = {
  google: { color: "#2563eb", icon: SearchIcon },
  facebook: { color: "#7c3aed", icon: MegaphoneIcon },
  website: { color: "#0d9488", icon: GlobeIcon },
  call: { color: "#ea580c", icon: PhoneIncomingIcon },
  messenger: { color: "#db2777", icon: BotIcon },
  cold: { color: "#64748b", icon: HeadsetIcon },
  referral: { color: "#16a34a", icon: UsersIcon },
  other: { color: "#64748b", icon: HelpCircleIcon },
};

export function SourceBadge({ code, label }: { code: LeadChannelCode; label: string }) {
  const { color, icon: Icon } = CHANNEL_STYLE[code] ?? CHANNEL_STYLE.other;
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap"
      style={{ backgroundColor: `${color}24`, borderColor: `${color}66`, color: `color-mix(in srgb, ${color} 78%, black)` }}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      {label}
    </span>
  );
}

export function DirectionBadge({ direction }: { direction: LeadDirection }) {
  return (
    <span
      title={direction.reason || undefined}
      className={cn(
        "inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap",
        direction.code ? "bg-card text-foreground border-foreground/25" : "text-muted-foreground border-dashed",
      )}
    >
      {direction.name}
    </span>
  );
}

/** Direction by hand: one tap picks it, a second tap on the same chip hands it back to the automatic rules. */
export function DirectionControl({ leadId, leadName, direction, disabled, onChanged }: { leadId: string; leadName: string; direction: LeadDirection; disabled?: boolean; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const save = async (code: LeadDirectionCode | null) => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/v1/leads/${encodeURIComponent(leadId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ service_direction: code }),
      });
      const body = (await response.json().catch(() => null)) as { errors?: { message?: string }[] } | null;
      if (!response.ok) setError(body?.errors?.[0]?.message || "Не удалось сохранить направление. Обновите список и попробуйте ещё раз.");
    } catch {
      setError("Сервер не ответил. Проверьте связь и попробуйте ещё раз.");
    }
    setBusy(false);
    onChanged();
  };

  return (
    <div className="grid gap-1.5">
      <span className="text-muted-foreground text-xs font-medium">Направление</span>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Направление ${leadName}`}>
        {LEAD_DIRECTIONS.map((item) => {
          const active = direction.code === item.code;
          return (
            <button
              key={item.code}
              type="button"
              aria-pressed={active}
              disabled={busy || disabled}
              onClick={() => void save(active && direction.manual ? null : item.code)}
              className={cn(
                "min-h-9 rounded-full border px-3 text-xs font-semibold transition-colors disabled:opacity-60",
                active ? "bg-primary text-primary-foreground border-primary" : "bg-card text-foreground hover:bg-muted",
              )}
            >
              {item.name}
            </button>
          );
        })}
      </div>
      {direction.reason ? <p className="text-muted-foreground text-xs">{direction.manual ? "Выбрал менеджер · нажмите ещё раз, чтобы вернуть авто" : `Авто: ${direction.reason}`}</p> : null}
      {error ? <p className="text-destructive text-xs">{error}</p> : null}
    </div>
  );
}
