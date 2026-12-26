import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { NextRequest } from "next/server";
import type { ReactNode } from "react";

import { ROLE_CODES } from "@/lib/auth/constants";
import { getRequestSession } from "@/lib/auth/server";
import { CrmShell } from "@/features/crm-shell/shell";
import { PERIOD_BAR_CSS } from "@/features/period-bar/period-bar-css";

import "./crm.css";
import "./fullscreen-workflow.css";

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
  const office = session.roles.includes(ROLE_CODES.OWNER) || session.roles.includes(ROLE_CODES.MANAGER);
  const installer = session.roles.includes(ROLE_CODES.INSTALLER);
  // Owner, 2026-12-24: «календарь у всех единый». Measurers (consultants) open the same calendar as installers.
  const measurer = session.roles.includes(ROLE_CODES.CONSULTANT);
  const field = installer || measurer;
  if (!office && !field) redirect("/legacy-crm");
  if (session.user.must_change_password && !session.preview) redirect("/change-password");
  const path = headerList.get("x-pathname") || headerList.get("next-url") || "";
  if (!office && field && path && !path.startsWith("/crm/calendar")) redirect("/legacy-crm");

  return (
    <CrmShell role={session.roles.includes(ROLE_CODES.OWNER) ? "owner" : office ? "manager" : installer ? "installer" : "measurer"} userName={session.user.full_name}>
      <link rel="preload" as="image" href="/brand/bg-ocean-1280.webp" media="(max-width: 1023px)" />
      <link rel="preload" as="image" href="/brand/bg-ocean-2560.webp" media="(min-width: 1024px)" />
      <style dangerouslySetInnerHTML={{ __html: PERIOD_BAR_CSS }} />
      {children}
    </CrmShell>
  );
}
