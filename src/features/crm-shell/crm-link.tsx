"use client";

import Link from "next/link";
import type { ComponentPropsWithoutRef } from "react";

import { opensWorkingCrm } from "@/features/crm-shell/calendar-route";

/**
 * A link of the new screens. The working CRM is one page, /legacy-crm, and its sections differ only by what follows «#».
 * Next remembers one answer per page, together with the «#…» of the link it looked at first, so a tap on a measurement
 * opened «Сегодня». Such addresses therefore open as plain links; the rest stay Next links.
 */
export function CrmLink({ href, ...props }: Omit<ComponentPropsWithoutRef<"a">, "href"> & { href: string }) {
  return opensWorkingCrm(href) ? <a href={href} {...props} /> : <Link href={href} {...props} />;
}
