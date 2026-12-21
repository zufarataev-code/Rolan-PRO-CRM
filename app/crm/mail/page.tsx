import { redirect } from "next/navigation";

import { AgenticMailPanel } from "@/features/agentic-mail/panel";
import { canAccessOwnerWorkspace } from "@/features/agentic-mail/service";
import { CommunicationsWorkspace } from "@/features/communications/workspace";
import { MAIL_HOME_HREF, getMailSettingsHref } from "@/features/gmail/navigation";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireAppSession } from "@/lib/auth/app-session";

const MAIL_ROLES = [ROLE_CODES.OWNER, ROLE_CODES.MANAGER] as const;

/** Почта inside the /crm shell. The old /mail address only forwards here. */
export default async function CrmMailPage({ searchParams }: { searchParams: Promise<{ view?: string; compose?: string; message?: string; folder?: string; inboxMessage?: string }> }) {
  const session = await requireAppSession(MAIL_ROLES);
  if (!session) redirect("/login");

  const isOwner = session.roles.includes(ROLE_CODES.OWNER);

  const params = await searchParams;
  const hasAgenticMail = canAccessOwnerWorkspace(session.roles, session.preview);
  if (params.view === "agentic" && !hasAgenticMail) redirect("/crm/mail");
  const view = params.view === "agentic" ? "agentic" : params.view === "mail" || params.compose === "1" || Boolean(params.message) ? "mail" : "all";
  return <CommunicationsWorkspace view={view} hasAgenticMail={hasAgenticMail} agenticPanel={view === "agentic" ? <AgenticMailPanel folder={params.folder} id={params.inboxMessage} /> : undefined} employee={{ id: session.user.user_id, name: session.user.full_name }} canConnect={isOwner} homeHref={MAIL_HOME_HREF} settingsHref={getMailSettingsHref(session.roles)} />;
}
