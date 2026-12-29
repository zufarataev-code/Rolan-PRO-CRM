"use client";

import Link from "next/link";

import { CRM_AGENT_PATH } from "@/features/crm-shell/nav";

/**
 * Owner, 2026-11-27: «из CRM удалили нашего ИИ, который должен быть у всех».
 * The agent (chat, voice, pulse) lives in the working CRM. On a screen of the new interface the mascot opens
 * it at its own address, in the one working CRM of the visit (Owner, 2026-12-08: one CRM, no second copy in a
 * side panel); a working section shown inside the frame already has its own button.
 */
export function CrmAiAgent({ hidden, href = CRM_AGENT_PATH }: { hidden: boolean; href?: string }) {
  if (hidden) return null;
  return (
    <Link
      href={href}
      data-crm-ai-launcher
      aria-label="Агент Rolan PRO"
      className="fixed right-4 z-40 size-14 overflow-hidden rounded-full border-2 transition-transform hover:scale-105"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/landing/rolan-mascot.webp" alt="" className="size-full object-cover" />
    </Link>
  );
}
