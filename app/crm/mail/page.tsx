import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { CommunicationsWorkspace } from "@/features/communications/workspace";
import { MAIL_HOME_HREF, getMailSettingsHref } from "@/features/gmail/navigation";
import { MailflarePanel } from "@/features/mailflare/panel";
import { mailflareOrigin } from "@/features/mailflare/service";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireAppSession } from "@/lib/auth/app-session";

const MAIL_ROLES = [ROLE_CODES.OWNER, ROLE_CODES.MANAGER] as const;

/** Почта inside the /crm shell. The old /mail address only forwards here. */
export default async function CrmMailPage({ searchParams }: { searchParams: Promise<{ view?: string; compose?: string; message?: string; q?: string }> }) {
  const session = await requireAppSession(MAIL_ROLES);
  if (!session) redirect("/login");

  const isOwner = session.roles.includes(ROLE_CODES.OWNER);

  const params = await searchParams;
  const showMailflare = isOwner && !session.preview && Boolean(mailflareOrigin());
  if (params.view === "mailflare") {
    if (!showMailflare) notFound();
    const query = typeof params.q === "string" ? params.q.slice(0, 200) : "";
    return <MailflarePanel query={query} />;
  }
  const view = params.view === "mail" || params.compose === "1" || Boolean(params.message) ? "mail" : "all";
  return <>
    {showMailflare && <Link className="inline-block rounded-md border bg-background px-3 py-2 underline" href="/crm/mail?view=mailflare">Mailflare · пилот</Link>}
    <CommunicationsWorkspace view={view} employee={{ id: session.user.user_id, name: session.user.full_name }} canConnect={isOwner} homeHref={MAIL_HOME_HREF} settingsHref={getMailSettingsHref(session.roles)} />
  </>;
}
