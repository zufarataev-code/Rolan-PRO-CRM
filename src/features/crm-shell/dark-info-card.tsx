"use client";

import type { ReactNode } from "react";

import { cn } from "@/lib/utils";
import type { DarkInfoTone } from "@/features/crm-shell/dark-info-card-style";

/** Shared dark-theme information card. Light theme ignores the look; tokens apply only under emerald. */
export function InfoCard({
  tone = "ok",
  label,
  title,
  bar = true,
  className,
  children,
}: {
  tone?: DarkInfoTone;
  label?: ReactNode;
  title?: ReactNode;
  bar?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <article
      data-slot="card"
      data-tone={tone}
      className={cn("rp-info-card bg-card", tone === "warn" && "is-warn", tone === "bad" && "is-bad", !bar && "is-plain", className)}
    >
      {label ? (
        <div className="rp-info-label">
          <i className="rp-info-dot" aria-hidden="true" />
          {label}
        </div>
      ) : null}
      {title ? <h2 className="rp-info-title">{title}</h2> : null}
      {children}
    </article>
  );
}
