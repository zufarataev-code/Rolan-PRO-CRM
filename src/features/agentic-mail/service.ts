export const AGENTIC_MAIL_URL = "https://rolanpro-agentic-inbox.lingering-bread-9b47.workers.dev/api/crm/v1/mail";
export const mailFolders = ["inbox", "sent", "archive"] as const;
export type MailFolder = typeof mailFolders[number];

export function mailFolder(value?: string): MailFolder {
  return mailFolders.find(folder => folder === value) ?? "inbox";
}

export function canAccessOwnerWorkspace(roles: readonly string[], preview: unknown) {
  return roles.includes("OWNER") && !preview;
}

export async function readAgenticMail(folder: MailFolder, id?: string, requester = fetch) {
  const clientId = process.env.AGENTIC_MAIL_ACCESS_CLIENT_ID?.trim();
  const clientSecret = process.env.AGENTIC_MAIL_ACCESS_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return { status: "unconfigured" as const };
  const url = new URL(AGENTIC_MAIL_URL);
  url.searchParams.set("folder", folder);
  if (id) url.searchParams.set("id", id);
  try {
    const response = await requester(url, {
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(6000),
      headers: { Accept: "application/json", "CF-Access-Client-Id": clientId, "CF-Access-Client-Secret": clientSecret },
    });
    if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) throw new Error();
    const data = await response.json() as { messages?: unknown[]; id?: unknown; subject?: unknown; sender?: unknown; date?: unknown; body?: unknown };
    if (id) {
      if (data.id !== id || typeof data.body !== "string") throw new Error();
      return { status: "message" as const, subject: field(data.subject), sender: field(data.sender), date: field(data.date), body: data.body.slice(0, 64000) };
    }
    if (!Array.isArray(data.messages)) throw new Error();
    return { status: "list" as const, messages: data.messages.slice(0, 50).flatMap(row => {
      if (!row || typeof row !== "object" || !("id" in row) || typeof row.id !== "string" || row.id.length > 256) return [];
      const m = row as Record<string, unknown> & { id: string };
      return [{ id: m.id, subject: field(m.subject), sender: field(m.sender), date: field(m.date), read: m.read === true }];
    }) };
  } catch {
    return { status: "unavailable" as const };
  }
}

function field(value: unknown) { return typeof value === "string" ? value.slice(0, 1000) : ""; }
