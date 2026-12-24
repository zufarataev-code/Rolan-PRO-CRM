import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { NextRequest } from "next/server";
import type { ReactNode } from "react";

import { ROLE_CODES } from "@/lib/auth/constants";
import { getRequestSession } from "@/lib/auth/server";
import { CrmShell } from "@/features/crm-shell/shell";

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
  const installer = session.roles.includes(ROLE_CODES.INSTALLER);
  if (!office && !installer) redirect("/legacy-crm");
  if (session.user.must_change_password && !session.preview) redirect("/change-password");
  const path = headerList.get("x-pathname") || headerList.get("next-url") || "";
  if (!office && installer && path && !path.startsWith("/crm/calendar")) redirect("/legacy-crm");

  return (
    <CrmShell role={session.roles.includes(ROLE_CODES.OWNER) ? "owner" : office ? "manager" : "installer"} userName={session.user.full_name}>
      <link rel="preload" as="image" href="/brand/bg-ocean-1280.webp" media="(max-width: 1023px)" />
      <link rel="preload" as="image" href="/brand/bg-ocean-2560.webp" media="(min-width: 1024px)" />
      {children}
    </CrmShell>
  );
}
