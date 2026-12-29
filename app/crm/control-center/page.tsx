import { redirect } from "next/navigation";

import { ControlCenterScreen } from "@/features/control-center/screen";
import { getAppSession } from "@/lib/auth/app-session";
import { ROLE_CODES } from "@/lib/auth/constants";

import "./control-center.css";

export const dynamic = "force-dynamic";

/**
 * «Центр управления» (owner, 2026-12-28): only the outside services and their keys. The boards, the money and the
 * project map of the former screen stay out of it. Owner only.
 */
export default async function CrmControlCenterPage() {
  const session = await getAppSession();
  if (!session) redirect("/login");
  if (session.preview || !session.roles.includes(ROLE_CODES.OWNER)) redirect("/crm");
  return <ControlCenterScreen />;
}
