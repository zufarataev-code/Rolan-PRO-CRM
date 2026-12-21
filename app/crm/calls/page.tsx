import { redirect } from "next/navigation";

import { TeamCalls } from "@/features/crm-shell/team-calls";
import { getAppSession } from "@/lib/auth/app-session";
import { ROLE_CODES } from "@/lib/auth/constants";

export const dynamic = "force-dynamic";

/** «Звонки команды» inside the /crm shell. Owner only: every employee's calls, recordings and reviews. */
export default async function CrmTeamCallsPage() {
  const session = await getAppSession();
  if (!session) redirect("/login");
  if (session.preview || !session.roles.includes(ROLE_CODES.OWNER)) redirect("/crm");
  return <TeamCalls />;
}
