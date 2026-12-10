import type { Metadata } from "next";
import type { ReactNode } from "react";
import { cookies, headers } from "next/headers";
import { NextRequest } from "next/server";

import { getRequestSession } from "@/lib/auth/server";
import { EmployeeAvatar } from "@/features/crm-shell/employee-avatar";
import { ownEmployeePhoto } from "@/features/crm-shell/employee-photo";

import "./field.css";

export const metadata: Metadata = { title: "Замеры — Rolan PRO CRM" };

export default async function FieldLayout({ children }: { children: ReactNode }) {
  const headerList = await headers();
  const cookieList = await cookies();
  const request = new NextRequest(`https://${headerList.get("host") ?? "localhost"}/field`, { headers: { cookie: cookieList.toString() } });
  const session = await getRequestSession(request);
  const user = session?.user;
  const photo = user && !user.must_change_password ? await ownEmployeePhoto(user.email, user.legacy_user_ids ?? []).catch(() => null) : null;
  return <div className="rp-field bg-background text-foreground min-h-screen font-sans text-base antialiased">
    {user && !user.must_change_password && <div className="mx-auto flex max-w-2xl items-center justify-end gap-2 px-4 pt-2 text-sm"><EmployeeAvatar name={user.full_name} photo={photo} size={29} /><span>{user.full_name}</span></div>}
    {children}
  </div>;
}
