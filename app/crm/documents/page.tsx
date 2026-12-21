import { redirect } from "next/navigation";
import { canAccessOwnerWorkspace } from "@/features/agentic-mail/service";
import { approvedDocumentLinks } from "@/features/documents/links";
import { requireAppSession } from "@/lib/auth/app-session";
import { ROLE_CODES } from "@/lib/auth/constants";

export default async function CrmDocumentsPage() {
  const session = await requireAppSession();
  if (!session) redirect("/login");
  if (!session.roles.includes(ROLE_CODES.OWNER) || !canAccessOwnerWorkspace(session.roles, session.preview)) redirect("/crm");

  const links = approvedDocumentLinks(process.env.CRM_APPROVED_DOCUMENT_LINKS);
  return <section className="mx-auto max-w-4xl space-y-4 p-4" aria-label="Документы ROLANPRO">
    <h1 className="rp-screen-title">Документы</h1>
    <p className="text-sm text-muted-foreground">Рабочие документы и папки. Права доступа остаются на Google Диске.</p>
    {links.length === 0 ? <p className="rounded-xl border bg-card p-4">Пока нет добавленных рабочих документов.</p> :
      <ul className="divide-y rounded-xl border bg-card">{links.map((link, index) => <li key={index}><a className="block break-words p-4 underline underline-offset-4" href={link.url} target="_blank" rel="noopener noreferrer">{link.title}</a></li>)}</ul>}
  </section>;
}
