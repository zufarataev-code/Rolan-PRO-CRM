import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Work mail provider switch (leaving Google Workspace, Dec 2026).
 *
 * Pure helpers only: no database and no network, so they are unit-tested directly.
 * The default provider stays Gmail. Mailflare is used only when CRM_MAIL_PROVIDER=mailflare
 * AND every required variable is set, so a half-configured server keeps sending through Gmail.
 */

export type MailProvider = "gmail" | "mailflare";

export type MailflareConfig = {
  baseUrl: string;
  apiKey: string;
  mailboxId: string;
  from: string;
  webhookSecret: string;
  /** Every mailbox the CRM works with: the shared one first, then each manager's own. */
  mailboxes: MailflareMailbox[];
};

/**
 * One Mailflare mailbox. The shared one (info@, site leads) has no owner and every mail user sees it.
 * A personal one belongs to one CRM user: only that user and the owner see it and send from it.
 */
export type MailflareMailbox = {
  id: string;
  address: string;
  label: string;
  userId: string | null;
  shared: boolean;
};

/**
 * Who reads mail. `ids` are every id that names this person in the CRM: the user id and the team card
 * ids (u_m1, u_srv_…) that «Команда» shows, so a mailbox set up with either id is that person's own.
 */
export type MailViewer = { userId: string; isOwner: boolean; ids?: readonly string[] };

/** Whether a personal mailbox belongs to this viewer. */
export function ownsMailbox(box: Pick<MailflareMailbox, "userId">, viewer: MailViewer) {
  if (!box.userId) return false;
  return box.userId === viewer.userId || Boolean(viewer.ids?.includes(box.userId));
}

/** Subject of the CRM's password-recovery mail (the same text as PASSWORD_RESET_SUBJECT in the Gmail service). */
export const PRIVATE_SUBJECT = "ROLANPRO CRM — восстановление пароля";

/** Prefix for ids of Mailflare messages kept in gmail_messages, so they never collide with Gmail ids. */
export const MAILFLARE_ID_PREFIX = "mf_";

type Env = Record<string, string | undefined>;

function isLoopbackHost(hostname: string) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1" || hostname === "[::1]";
}

/** Normalizes the Mailflare base URL: HTTPS only, loopback HTTP allowed outside production. */
export function normalizeMailflareUrl(value: string | undefined, nodeEnv: string | undefined): string | null {
  const raw = (value || "").trim();
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.username || url.password || url.search || url.hash) return null;
  const loopbackDev = url.protocol === "http:" && isLoopbackHost(url.hostname) && nodeEnv !== "production";
  if (url.protocol !== "https:" && !loopbackDev) return null;
  return url.origin + url.pathname.replace(/\/+$/, "");
}

const SIMPLE_EMAIL = /^[^\s@<>,"]+@[^\s@<>,"]+\.[^\s@<>,"]+$/;

/** Reads the provider choice. Anything other than a complete Mailflare setup means Gmail. */
export function mailProviderFromEnv(env: Env): { provider: MailProvider; mailflare: MailflareConfig | null; missing: string[] } {
  const wanted = (env.CRM_MAIL_PROVIDER || "gmail").trim().toLowerCase();
  if (wanted !== "mailflare") return { provider: "gmail", mailflare: null, missing: [] };
  const baseUrl = normalizeMailflareUrl(env.CRM_MAILFLARE_URL, env.NODE_ENV);
  const apiKey = (env.CRM_MAILFLARE_API_KEY || "").trim();
  const mailboxId = (env.CRM_MAILFLARE_MAILBOX_ID || "").trim();
  const from = (env.CRM_MAILFLARE_FROM || "").trim().toLowerCase();
  const webhookSecret = (env.CRM_MAILFLARE_WEBHOOK_SECRET || "").trim();
  const missing = [
    !baseUrl && "CRM_MAILFLARE_URL",
    !apiKey && "CRM_MAILFLARE_API_KEY",
    !mailboxId && "CRM_MAILFLARE_MAILBOX_ID",
    !SIMPLE_EMAIL.test(from) && "CRM_MAILFLARE_FROM",
    webhookSecret.length < 32 && "CRM_MAILFLARE_WEBHOOK_SECRET",
  ].filter((item): item is string => Boolean(item));
  if (missing.length) return { provider: "gmail", mailflare: null, missing };
  const shared: MailflareMailbox = { id: mailboxId, address: from, label: "Общий ящик", userId: null, shared: true };
  const personal = parsePersonalMailboxes(env.CRM_MAILFLARE_MAILBOXES).filter(box => box.id !== mailboxId && box.address !== from);
  return { provider: "mailflare", mailflare: { baseUrl: baseUrl!, apiKey, mailboxId, from, webhookSecret, mailboxes: [shared, ...personal] }, missing };
}

/**
 * Managers' own mailboxes, from CRM_MAILFLARE_MAILBOXES (JSON list):
 * [{"id":"<mailflare mailbox id>","address":"name@rolan-pro.com","user_id":"<CRM user id>","label":"Данил"}].
 * The addresses are a server setting, not code, so names can change without a release.
 * A broken entry is skipped (never guessed); a second box for the same user or address is skipped too.
 */
export function parsePersonalMailboxes(value: string | undefined): MailflareMailbox[] {
  const raw = (value || "").trim();
  if (!raw) return [];
  let list: unknown;
  try {
    list = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  const seenUsers = new Set<string>();
  const seenAddresses = new Set<string>();
  const result: MailflareMailbox[] = [];
  for (const item of list.slice(0, 50)) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    const id = typeof entry.id === "string" ? entry.id.trim() : "";
    const address = typeof entry.address === "string" ? entry.address.trim().toLowerCase() : "";
    const userId = typeof entry.user_id === "string" ? entry.user_id.trim() : "";
    const label = typeof entry.label === "string" ? entry.label.trim().slice(0, 60) : "";
    if (!id || id.length > 100 || !SIMPLE_EMAIL.test(address) || !userId || userId.length > 100) continue;
    if (seenUsers.has(userId) || seenAddresses.has(address)) continue;
    seenUsers.add(userId);
    seenAddresses.add(address);
    result.push({ id, address, label: label || address, userId, shared: false });
  }
  return result;
}

/** Owner: every mailbox. Anyone else with mail access: the shared one plus their own. */
export function visibleMailboxes(config: Pick<MailflareConfig, "mailboxes">, viewer: MailViewer) {
  if (viewer.isOwner) return config.mailboxes;
  return config.mailboxes.filter(box => box.shared || ownsMailbox(box, viewer));
}

/**
 * Which mailbox a letter goes out from. An address the viewer may not use is refused (null),
 * never swapped silently. With no choice a manager writes from their own box, the owner from the shared one.
 */
export function sendingMailbox(config: Pick<MailflareConfig, "mailboxes">, viewer: MailViewer | null, requested?: string | null) {
  const allowed = viewer ? visibleMailboxes(config, viewer) : config.mailboxes.filter(box => box.shared);
  const wanted = (requested || "").trim().toLowerCase();
  if (wanted) return allowed.find(box => box.address === wanted) ?? null;
  if (viewer && !viewer.isOwner) {
    const own = allowed.find(box => ownsMailbox(box, viewer));
    if (own) return own;
  }
  return allowed.find(box => box.shared) ?? null;
}

/** Body for Mailflare POST /api/v1/send. Plain text, the same as the Gmail path sends today. */
export function buildMailflareSendBody(mailbox: Pick<MailflareMailbox, "id" | "address">, input: { to: string; subject: string; body: string; inReplyTo?: string | null }) {
  const to = input.to.replace(/[\r\n]+/g, " ").trim();
  if (!to) throw new Error("Recipient is required.");
  const inReplyTo = (input.inReplyTo || "").replace(/[\r\n]+/g, " ").trim();
  return {
    mailboxId: mailbox.id,
    from: mailbox.address,
    to,
    subject: input.subject.replace(/[\r\n]+/g, " ").trim(),
    text: input.body,
    ...(inReplyTo ? { inReplyTo, references: [inReplyTo] } : {}),
  };
}

/**
 * Mailflare signs each webhook body with HMAC-SHA256 (hex) in X-Email-Platform-Signature.
 * Compared in constant time; a missing or malformed signature is a refusal.
 */
export function verifyMailflareSignature(rawBody: string, signature: string | null | undefined, secret: string) {
  const given = (signature || "").trim().toLowerCase();
  if (!secret || !/^[0-9a-f]{64}$/.test(given)) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  return timingSafeEqual(Buffer.from(given, "hex"), Buffer.from(expected, "hex"));
}

export type MailflareMessageRow = {
  id?: unknown;
  direction?: unknown;
  fromAddr?: unknown;
  toAddr?: unknown;
  ccAddr?: unknown;
  subject?: unknown;
  snippet?: unknown;
  textBody?: unknown;
  threadId?: unknown;
  inReplyTo?: unknown;
  read?: unknown;
  status?: unknown;
  createdAt?: unknown;
};

function text(value: unknown) {
  return typeof value === "string" ? value : "";
}

function addressList(value: unknown) {
  return text(value)
    .split(",")
    .map(part => {
      const match = part.match(/<([^>]+)>/);
      return (match?.[1] || part).trim().toLowerCase();
    })
    .filter(email => SIMPLE_EMAIL.test(email));
}

function sender(value: unknown) {
  const raw = text(value).trim();
  const match = raw.match(/^(.*?)\s*<([^>]+)>$/);
  return {
    name: (match?.[1] || "").replace(/^"|"$/g, "").trim() || null,
    email: (match?.[2] || raw).trim().toLowerCase() || null,
  };
}

function timestamp(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) {
    // Mailflare stores seconds in some builds and milliseconds in others.
    return new Date(value < 10_000_000_000 ? value * 1000 : value);
  }
  const parsed = new Date(text(value));
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

/**
 * Maps one Mailflare message to the CRM's existing mail table shape, so the mail screen,
 * client cards and lead checks keep working while the source changes. Spam, trash and drafts are skipped.
 */
export function mailflareRowToStored(row: MailflareMessageRow) {
  const id = text(row.id).trim();
  if (!id || id.length > 100) return null;
  const status = text(row.status);
  if (status === "spam" || status === "trash" || status === "draft" || status === "template") return null;
  // Owner, 2026-12-11: a password-recovery link is never shown in the shared mail screen.
  if (text(row.subject).trim() === PRIVATE_SUBJECT) return null;
  const direction = text(row.direction) === "outbound" ? "outbound" : "inbound";
  const from = sender(row.fromAddr);
  const body = text(row.textBody);
  const snippet = (text(row.snippet) || body).replace(/\s+/g, " ").trim().slice(0, 300);
  const thread = text(row.threadId).trim() || id;
  return {
    gmail_message_id: `${MAILFLARE_ID_PREFIX}${id}`,
    gmail_thread_id: `${MAILFLARE_ID_PREFIX}${thread}`.slice(0, 120),
    direction,
    sender_email: from.email,
    sender_name: from.name,
    recipient_emails: addressList(row.toAddr),
    cc_emails: addressList(row.ccAddr),
    subject: text(row.subject).slice(0, 500),
    snippet,
    body_text: body,
    label_ids: direction === "outbound" ? ["SENT"] : row.read === true ? ["INBOX"] : ["INBOX", "UNREAD"],
    is_unread: direction === "inbound" && row.read !== true,
    sent_at: timestamp(row.createdAt),
  };
}

/**
 * Read, star and custom-label changes on a Mailflare row are kept in the CRM only
 * (the same label set the Gmail path stores), so opening a letter never calls Google.
 */
export function applyLocalLabelChange(labels: string[], change: { addLabelIds?: string[]; removeLabelIds?: string[] }) {
  const next = new Set(labels);
  for (const id of change.addLabelIds || []) next.add(id);
  for (const id of change.removeLabelIds || []) next.delete(id);
  return [...next];
}
