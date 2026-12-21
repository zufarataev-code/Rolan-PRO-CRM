/** Server-side integration with the Mailflare read API. Do not pass config to client components. */
type Env = Record<string, string | undefined>;
const idPattern = /^[a-zA-Z0-9_-]{1,128}$/;
export const PREVIEW_SIZE = 30;

export function mailflareOrigin(env: Env = process.env): string | null {
  if (env.CRM_MAILFLARE_ENABLED !== "1") return null;
  try {
    const url = new URL(env.CRM_MAILFLARE_URL ?? "");
    const local = url.protocol === "http:" && url.hostname === "127.0.0.1"
      && env.NODE_ENV !== "production";
    if ((!local && url.protocol !== "https:") || url.username || url.password
      || url.pathname !== "/" || url.search || url.hash) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function mailflareDriveUrl(projectId: string, env: Env = process.env): string | null {
  const origin = mailflareOrigin(env);
  if (!origin || !idPattern.test(projectId)) return null;
  try {
    const mapping: unknown = JSON.parse(env.CRM_MAILFLARE_PROJECT_FOLDERS ?? "{}");
    if (!isObject(mapping) || !Object.hasOwn(mapping, projectId)) return null;
    const folder = mapping[projectId];
    if (typeof folder !== "string" || !idPattern.test(folder)) return null;
    const url = new URL("/drive", origin);
    url.searchParams.set("folder", folder);
    return url.toString();
  } catch {
    return null;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type Preview = { id: string; subject: string; from: string; createdAt: string | null };
type PreviewResult = { status: "not-configured" | "unavailable" } | { status: "ok"; messages: Preview[] };

export async function readMailflareInbox(
  query: string,
  env: Env = process.env,
  request: typeof fetch = fetch,
): Promise<PreviewResult> {
  const origin = mailflareOrigin(env);
  const mailboxId = env.CRM_MAILFLARE_MAILBOX_ID?.trim();
  const key = env.CRM_MAILFLARE_READ_KEY?.trim();
  if (!origin || !mailboxId || !idPattern.test(mailboxId) || !key) return { status: "not-configured" };
  const url = new URL("/api/v1/messages", origin);
  url.searchParams.set("mailboxId", mailboxId);
  url.searchParams.set("direction", "inbound");
  url.searchParams.set("limit", String(PREVIEW_SIZE));
  if (query.trim()) url.searchParams.set("q", query.trim().slice(0, 200));
  try {
    const response = await request(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(4500),
    });
    if (!response.ok) return { status: "unavailable" };
    const body: unknown = await response.json();
    if (!isObject(body) || !Array.isArray(body.messages)) return { status: "unavailable" };
    const messages: Preview[] = [];
    for (const row of body.messages.slice(0, PREVIEW_SIZE)) {
      // Even on an unexpected API response, never display a second mailbox or sent mail.
      if (!isObject(row) || row.mailboxId !== mailboxId || row.direction !== "inbound"
        || typeof row.id !== "string" || !idPattern.test(row.id)) return { status: "unavailable" };
      messages.push({
        id: row.id,
        subject: typeof row.subject === "string" ? row.subject.slice(0, 400) : "",
        from: typeof row.fromAddr === "string" ? row.fromAddr.slice(0, 320) : "",
        createdAt: typeof row.createdAt === "string" && Number.isFinite(Date.parse(row.createdAt))
          ? row.createdAt : null,
      });
    }
    return { status: "ok", messages };
  } catch {
    return { status: "unavailable" };
  }
}
