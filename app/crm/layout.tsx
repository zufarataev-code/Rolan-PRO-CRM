import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { NextRequest } from "next/server";
import type { ReactNode } from "react";

import { ROLE_CODES } from "@/lib/auth/constants";
import { getRequestSession } from "@/lib/auth/server";
import { FIELD_CARD_COOKIE, fieldCabinet } from "@/features/crm-shell/field-cabinet";
import { installerMayOpen } from "@/features/crm-shell/installer-sections";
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
  const office = session.roles.includes(ROLE_CODES.OWNER) || session.roles.includes(ROLE_CODES.MANAGER);
  // Owner, 2026-12-28: «опять у монтажников два каких-то кабинета… удали старую». The installer's whole cabinet is
  // here. A measurer still opens only the shared calendar here (2026-12-24: «календарь у всех единый»).
  const field = office ? null : fieldCabinet(session.roles, cookieList.get(FIELD_CARD_COOKIE)?.value);
  if (!office && !field) redirect("/legacy-crm");
  if (session.user.must_change_password && !session.preview) redirect("/change-password");
  const path = headerList.get("x-pathname") || headerList.get("next-url") || "";
  if (field === "installer" && path.startsWith("/crm") && !installerMayOpen(path)) redirect("/crm");
  if (field === "measurer" && path && !path.startsWith("/crm/calendar")) redirect("/legacy-crm");

  return (
    <CrmShell role={session.roles.includes(ROLE_CODES.OWNER) ? "owner" : (field ?? "manager")} userName={session.user.full_name} preview={Boolean(session.preview)}>
      <link rel="preload" as="image" href="/brand/bg-ocean-1280.webp" media="(max-width: 1023px)" />
      <link rel="preload" as="image" href="/brand/bg-ocean-2560.webp" media="(min-width: 1024px)" />
      <style dangerouslySetInnerHTML={{ __html: PERIOD_BAR_CSS }} />
      {children}
    </CrmShell>
  );
}
