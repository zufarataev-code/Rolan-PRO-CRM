/** Pure parts of staff-notice.ts (texts and recipients), kept apart so they are tested without a database. */

export type StaffNotice = { title: string; message: string; legacyOrderId?: string | null };

/** The card's address in the CRM, when the site address is configured. */
export function staffNoticeLink(legacyOrderId: string | null | undefined, appUrl = process.env.APP_URL) {
  const base = String(appUrl ?? "").trim().replace(/\/+$/, "");
  const id = String(legacyOrderId ?? "").trim();
  return /^https?:\/\//.test(base) && /^[a-zA-Z0-9_-]{1,160}$/.test(id) ? `${base}/crm/projects/${id}` : "";
}

/** Subject and plain body of the e-mail; the Telegram text is the same title and message. */
export function staffNoticeEmail(notice: StaffNotice, appUrl = process.env.APP_URL) {
  const clean = (value: string) => String(value ?? "").replace(/\s+/g, " ").trim();
  const title = clean(notice.title);
  const message = clean(notice.message);
  const link = staffNoticeLink(notice.legacyOrderId, appUrl);
  return {
    subject: [title, message].filter(Boolean).join(" · ").slice(0, 180),
    body: [title, message, link ? `Открыть проект: ${link}` : "", "— ROLANPRO CRM"].filter(Boolean).join("\n\n"),
  };
}

/** Who is written to: each person once, only real addresses, only linked cards. */
export function staffNoticeRecipients(users: Array<{ email?: string | null; legacy_user_ids?: string[] | null }>) {
  const emails = [...new Set(users.map((user) => String(user.email ?? "").trim().toLowerCase()).filter((email) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)))];
  const legacyIds = [...new Set(users.flatMap((user) => user.legacy_user_ids ?? []).map(String).filter(Boolean))];
  return { emails, legacyIds };
}

