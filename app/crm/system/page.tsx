import { redirect } from "next/navigation";

import { getAppSession } from "@/lib/auth/app-session";
import { ROLE_CODES } from "@/lib/auth/constants";

export const dynamic = "force-dynamic";

/** Services and agents: what works, what is broken, who does what. Owner only, opened from «Настройки». */
export default async function CrmSystemPage() {
  const session = await getAppSession();
  if (!session) redirect("/login");
  if (session.preview || !session.roles.includes(ROLE_CODES.OWNER)) redirect("/crm");
  return (
    <iframe
      title="Сервисы и агенты"
      src="/legacy-crm/control-center?embed=1"
      className="block h-[calc(100dvh-var(--crm-header-offset,3.75rem)-var(--crm-dock-height,0px))] w-full border-0 bg-transparent"
    />
  );
}
