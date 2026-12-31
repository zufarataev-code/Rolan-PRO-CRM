import type { Prisma } from "@prisma/client";

import type { MailflareMailbox, MailViewer } from "@/features/mail/mailflare-core";
import { ownsMailbox, visibleMailboxes } from "@/features/mail/mailflare-core";

/**
 * Managers' own addresses while the work mail is still the one Gmail account info@ (Dec 2026).
 *
 * Owner, 2026-12-29: Daniel's and Misha's Google mailboxes are removed; their addresses become free
 * aliases of info@, and each manager works their own mail in the CRM «Почта». So in Gmail mode a letter
 * belongs to a manager's box when it was sent to or from that manager's alias; every other info@
 * letter is the shared box. The owner sees everything; a manager the shared box plus their own,
 * the same rule as the Mailflare boxes.
 *
 * Pure helpers only (no database, no network), so they are unit-tested directly.
 */

type Env = Record<string, string | undefined>;

const SIMPLE_EMAIL = /^[^\s@<>,"]+@[^\s@<>,"]+\.[^\s@<>,"]+$/;

/** The one Gmail account the CRM is allowed to connect (the same setting the Gmail OAuth check uses). */
export function sharedGmailAddress(env: Env) {
  return (env.GMAIL_ALLOWED_ADDRESS || "info@rolan-pro.com").trim().toLowerCase();
}

/**
 * CRM_GMAIL_ALIASES (JSON list): [{"address":"name@rolan-pro.com","user_id":"<CRM user id>","label":"Данил"}].
 * Each address is an alias of info@ in Google Admin and a «Send mail as» address in info@ Gmail.
 * A broken entry is skipped (never guessed); a second entry for the same user or address is skipped too,
 * and so is the shared address itself.
 */
export function parseGmailAliases(value: string | undefined, shared: string): MailflareMailbox[] {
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
  const seenAddresses = new Set<string>([shared]);
  const result: MailflareMailbox[] = [];
  for (const item of list.slice(0, 50)) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    const address = typeof entry.address === "string" ? entry.address.trim().toLowerCase() : "";
    const userId = typeof entry.user_id === "string" ? entry.user_id.trim() : "";
    const label = typeof entry.label === "string" ? entry.label.trim().slice(0, 60) : "";
    if (!SIMPLE_EMAIL.test(address) || !userId || userId.length > 100) continue;
    if (seenUsers.has(userId) || seenAddresses.has(address)) continue;
    seenUsers.add(userId);
    seenAddresses.add(address);
    // The Gmail account is one mailbox, so an alias box has no id of its own: its address is the id.
    result.push({ id: address, address, label: label || address, userId, shared: false });
  }
  return result;
}

/**
 * The boxes of Gmail mode: the shared info@ first, then each manager's alias.
 * Null when no alias is set up, so «Почта» stays exactly as before (one box, no «От кого» choice).
 */
export function gmailAliasMailboxes(env: Env): MailflareMailbox[] | null {
  const shared = sharedGmailAddress(env);
  const aliases = parseGmailAliases(env.CRM_GMAIL_ALIASES, shared);
  if (!aliases.length) return null;
  return [{ id: shared, address: shared, label: "Общий ящик", userId: null, shared: true }, ...aliases];
}

export type AliasMailRow = {
  direction?: string | null;
  sender_email: string | null;
  recipient_emails: string[];
  cc_emails: string[];
};

function personalBoxes(mailboxes: MailflareMailbox[]) {
  return mailboxes.filter(box => !box.shared);
}

/** Whether a letter was sent to (To or Cc) or from this address. Stored addresses are lower case. */
export function rowTouchesAddress(row: AliasMailRow, address: string) {
  return row.sender_email === address || row.recipient_emails.includes(address) || row.cc_emails.includes(address);
}

/**
 * The box a letter is shown in: a letter sent from an alias belongs to it; a letter to an alias
 * belongs to the first alias it names; anything else is the shared info@.
 * A manager named on the letter sees it in their own box, so a letter to both managers is in each
 * one's own box (counters and the box filter agree), not only under the first alias.
 */
export function gmailRowMailbox(mailboxes: MailflareMailbox[], row: AliasMailRow, viewer?: MailViewer | null) {
  const personal = personalBoxes(mailboxes);
  if (viewer && !viewer.isOwner) {
    const own = personal.find(box => ownsMailbox(box, viewer) && rowTouchesAddress(row, box.address));
    if (own) return own.address;
  }
  const fromAlias = personal.find(box => box.address === row.sender_email);
  if (fromAlias) return fromAlias.address;
  const toAlias = personal.find(box => row.recipient_emails.includes(box.address) || row.cc_emails.includes(box.address));
  if (toAlias) return toAlias.address;
  return mailboxes.find(box => box.shared)?.address ?? null;
}

/**
 * Whether the viewer may see this letter: the owner always; a manager when it touches their own alias,
 * or touches no alias at all (the shared info@). A letter only to another manager's alias stays hidden.
 */
export function gmailRowVisible(mailboxes: MailflareMailbox[], viewer: MailViewer, row: AliasMailRow) {
  if (viewer.isOwner) return true;
  const personal = personalBoxes(mailboxes);
  if (personal.some(box => ownsMailbox(box, viewer) && rowTouchesAddress(row, box.address))) return true;
  return !personal.some(box => rowTouchesAddress(row, box.address));
}

function touches(address: string): Prisma.GmailMessageWhereInput {
  return { OR: [{ sender_email: { equals: address } }, { recipient_emails: { has: address } }, { cc_emails: { has: address } }] };
}

/**
 * Database filter for the letters a viewer may see in Gmail mode, optionally narrowed to one box.
 * The same rule as gmailRowVisible. A box the viewer may not see gives an empty list, not an error.
 */
export function gmailAliasReadFilter(mailboxes: MailflareMailbox[], viewer: MailViewer, only?: string | null): Prisma.GmailMessageWhereInput {
  const wanted = (only || "").trim().toLowerCase();
  const visible = visibleMailboxes({ mailboxes }, viewer).filter(box => !wanted || box.address === wanted);
  if (!visible.length) return { gmail_message_id: { equals: "__no_mailbox__" } };
  if (viewer.isOwner && !wanted) return {};
  const personal = personalBoxes(mailboxes);
  const OR: Prisma.GmailMessageWhereInput[] = visible.filter(box => !box.shared).map(box => touches(box.address));
  if (visible.some(box => box.shared)) OR.push(personal.length ? { NOT: { OR: personal.map(box => touches(box.address)) } } : {});
  return { OR };
}
