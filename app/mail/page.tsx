import { redirect } from "next/navigation";

/** Old bookmarks and project compose links stay inside the one CRM frame. */
export default async function MailPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const query = new URLSearchParams({ view: "mail" });
  for (const key of ["compose", "to", "subject", "body", "orderId", "message"]) {
    const value = params[key];
    if (typeof value === "string") query.set(key, value);
  }
  redirect("/crm/mail?" + query.toString());
}
