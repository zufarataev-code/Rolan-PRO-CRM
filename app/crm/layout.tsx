import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { NextRequest } from "next/server";
import type { ReactNode } from "react";

import { calendarViewerKind } from "@/lib/auth/constants";
import { getRequestSession } from "@/lib/auth/server";
import { CrmShell } from "@/features/crm-shell/shell";
import { PERIOD_BAR_CSS } from "@/features/period-bar/period-bar-css";

import "./crm.css";

export const metadata: Metadata = { title: "Rolan PRO CRM" };
export const dynamic = "force-dynamic";

/** The frame of the new interface: one menu and one page layout for every screen. */
export default async function CrmLayout({ children }: { children: ReactNode }) {
  const headerList = await headers();
  const cookieList = await cookies();
  const request = new NextRequest(`https://${headerList.get("host") ?? "localhost"}/crm`, {
    headers: { cookie: cookieList.toString() },
  });
  const session = await getRequestSession(request);
  if (!session) redirect("/login");
  // A manager who also has a measurer or installer flag stays office. Only a
  // login whose roles are solely field roles is sent to the field cabinet.
  const kind = calendarViewerKind(session.roles);
  const office = kind === "owner" || kind === "manager";
  const field = kind === "installer" || kind === "measurer";
  if (session.user.must_change_password && !session.preview) redirect("/change-password");
  const path = headerList.get("x-pathname") || headerList.get("next-url") || "";
  const onCalendar = !path || path.startsWith("/crm/calendar");
  if (!office && !onCalendar) redirect("/legacy-crm");
  if (!office && !field && !onCalendar) redirect("/legacy-crm");

  return (
    <CrmShell role={kind} userName={session.user.full_name} preview={Boolean(session.preview)}>
      <link rel="preload" as="image" href="/brand/bg-ocean-1280.webp" media="(max-width: 1023px)" />
      <link rel="preload" as="image" href="/brand/bg-ocean-2560.webp" media="(min-width: 1024px)" />
      <style dangerouslySetInnerHTML={{ __html: PERIOD_BAR_CSS }} />
      {children}
    </CrmShell>
  );
}
