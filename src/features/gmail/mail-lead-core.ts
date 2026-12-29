/**
 * Owner, 2026-12-28: письма клиентов из рабочей почты должны появляться как новый лид, а задача «ответить» —
 * вести прямо на письмо. This file only decides, without a database or network: is a letter written by a person who
 * may be a client, what the lead says about it, and how the «Ответить на письмо» task looks. A letter is judged by
 * itself, not by its thread, so a new letter inside an old conversation counts as new.
 */

import { normalizeEmail } from "@/features/google-ads/normalization";

/** One person, one address: Gmail ignores dots and «+alias», as the clients' own matching in the CRM does. */
export const mailIdentity = (email: unknown) => normalizeEmail(String(email || ""));

export type MailLetter = {
  id: string;
  threadId: string;
  direction: string;
  senderEmail: string | null;
  senderName: string | null;
  subject: string;
  body: string;
  snippet: string;
  labels: string[];
  headers: Record<string, string>;
  sentAt: Date;
};

export type MailSkip =
  | "not_inbox" | "no_sender" | "own" | "staff" | "supplier" | "automated" | "bulk" | "promotion" | "updates" | "pitch";

export type MailContext = {
  /** The connected mailbox; its whole domain is the company's own unless it is a public mail service. */
  mailbox: string;
  staffEmails: string[];
  supplierEmails: string[];
  /** We have already written in this conversation. */
  weWroteInThread: boolean;
  /** The sender is a client or a lead in the CRM. */
  known: boolean;
};

const PUBLIC_MAIL = new Set(["gmail.com", "googlemail.com", "yahoo.com", "icloud.com", "me.com", "mac.com", "outlook.com", "hotmail.com", "live.com", "msn.com", "aol.com", "proton.me", "protonmail.com", "mail.ru", "yandex.ru", "att.net", "sbcglobal.net", "verizon.net", "comcast.net"]);
const ROBOT = /^(?:.*[._+-])?(?:no[-_.]?reply|do[-_.]?not[-_.]?reply|mailer-daemon|postmaster|bounces?|notifications?|notify|alerts?|newsletters?|news|digest|automated|auto-confirm|receipts?)(?:[._+-].*)?$/i;
const FILM = /\b(?:window|windows|film|films|tint|tinting|glass|glazing|skylight|privacy|frosted|solar|uv|glare|sun\s?control|security film|safety film|smart film|switchable|storefront|install|installation|estimate|quote|measure|measurement|proposal|bid|rfp|sq\.?\s?ft|square feet)\b|пл[её]нк|тонировк|стекл|окн|замер|смет/i;
const PITCH = /\b(?:seo|search engine optimi[sz]ation|backlinks?|guest post|link building|lead generation|generate (?:more )?leads|qualified leads|first page of google|rank (?:higher|#?1)|web ?site (?:re)?design|redesign your website|app development|virtual assistants?|outsourc\w+|merchant cash advance|business (?:loan|funding|capital)|working capital|book a (?:quick )?demo|15[- ]minute call|opt[- ]?out|unsubscribe)\b/i;
/** Mailflare keeps no mail headers, so there a mailing is known by its own footer. */
const MAILING_FOOTER = /\bunsubscribe\b|view (?:this email|it)? ?in (?:your |a )?browser|manage (?:your )?(?:email )?preferences|отписаться/i;
/** Nobody who needs film writes this, even next to «solar installation». */
const SURE_PITCH = /\b(?:get|getting|bring(?:ing)?|find|book|generate|land)\b.{0,40}\bmore (?:[\w-]+ ){0,2}(?:jobs|leads|customers|clients|calls|appointments)\b|\b(?:installation|roofing|contractor|exclusive|qualified|home ?owner) leads\b/i;

export const emailDomain = (email: string) => email.split("@")[1]?.toLowerCase() || "";

function header(letter: MailLetter, name: string) {
  const wanted = name.toLowerCase();
  const key = Object.keys(letter.headers).find((item) => item.toLowerCase() === wanted);
  return key ? String(letter.headers[key] ?? "").trim() : "";
}

/** The new part of a letter: what is quoted from the earlier conversation is cut off. */
export function newMailText(body: string) {
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  const kept: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim();
    const pair = `${line} ${lines[index + 1]?.trim() ?? ""}`;
    if (/^-{2,}\s*(?:original message|forwarded message|исходное сообщение|пересылаемое сообщение)/i.test(line)) break;
    if (/^_{10,}$/.test(line)) break;
    if (/^on .{6,200}\bwrote:\s*$/i.test(line) || (/^on .*\d{4}/i.test(line) && /^on .{6,300}\bwrote:\s*$/i.test(pair))) break;
    if (/\d{4}.{0,200}(?:пишет|написал(?:\(а\)|а)?)\s*:?\s*$/i.test(line)) break;
    if (/^\*?from:\*?\s/i.test(line) && /^\*?(?:sent|date|to):\*?\s/i.test(lines[index + 1]?.trim() ?? "")) break;
    if (line.startsWith(">")) continue;
    kept.push(lines[index].replace(/[ \t]+$/g, ""));
  }
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Why the letter is not a client's letter; null — it goes to the CRM. In doubt it goes: an extra lead is one press, a lost client is not. */
export function mailSkipReason(letter: MailLetter, context: MailContext): MailSkip | null {
  const labels = new Set(letter.labels);
  if (letter.direction !== "inbound" || !labels.has("INBOX") || ["SENT", "DRAFT", "SPAM", "TRASH"].some((label) => labels.has(label))) return "not_inbox";
  const sender = letter.senderEmail?.trim().toLowerCase() || "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(sender)) return "no_sender";
  const mailbox = context.mailbox.trim().toLowerCase();
  const domain = emailDomain(sender);
  if (sender === mailbox || (domain === emailDomain(mailbox) && !PUBLIC_MAIL.has(domain))) return "own";
  if (context.staffEmails.some((email) => mailIdentity(email) === mailIdentity(sender))) return "staff";
  if (context.known) return null;
  if (context.supplierEmails.some((email) => mailIdentity(email) === mailIdentity(sender))) return "supplier";
  if (ROBOT.test(sender.split("@")[0])) return "automated";
  const auto = header(letter, "Auto-Submitted").toLowerCase();
  if (auto && auto !== "no") return "automated";
  if (header(letter, "List-Unsubscribe") || header(letter, "List-Id") || header(letter, "Feedback-ID") || /^(?:bulk|list|junk)$/i.test(header(letter, "Precedence"))) return "bulk";
  if (["CATEGORY_PROMOTIONS", "CATEGORY_SOCIAL", "CATEGORY_FORUMS"].some((label) => labels.has(label))) return "promotion";
  if (context.weWroteInThread) return null;
  if (header(letter, "provider") === "mailflare" && MAILING_FOOTER.test(newMailText(letter.body))) return "bulk";
  if (labels.has("CATEGORY_UPDATES")) return "updates";
  const text = `${letter.subject}\n${newMailText(letter.body) || letter.snippet}`;
  if (SURE_PITCH.test(text) || (PITCH.test(text) && !FILM.test(text))) return "pitch";
  return null;
}

/** «Anna Lee» from the sender's name, or «Anna Lee» from anna.lee@… */
export function mailSenderName(name: string | null, email: string | null) {
  const given = (name || "").replace(/["<>]/g, "").replace(/\s+/g, " ").trim();
  if (given && !given.includes("@")) {
    // «Lee, Anna» is how office mail writes a person.
    const swapped = /^([\p{L}'’-]+),\s*([\p{L}'’-]+)$/u.exec(given);
    return (swapped ? `${swapped[2]} ${swapped[1]}` : given).slice(0, 120);
  }
  const local = (email || "").split("@")[0].replace(/\+.*$/, "").replace(/[._-]+/g, " ").replace(/\d+/g, "").trim();
  return local ? local.replace(/\p{L}+/gu, (word) => word[0].toUpperCase() + word.slice(1)).slice(0, 120) : "Клиент из почты";
}

/** The first US number in the new text that is not the company's own. */
export function mailPhone(text: string, companyPhones: string[]) {
  const own = new Set(companyPhones.map((phone) => phone.replace(/\D/g, "").slice(-10)));
  for (const match of text.matchAll(/(?<![\d/=-])(?:\+?1[\s.-]?)?\(?([2-9]\d{2})\)?[\s.-]{0,2}([2-9]\d{2})[\s.-]?(\d{4})(?!\d)/g)) {
    const digits = `${match[1]}${match[2]}${match[3]}`;
    if (!own.has(digits)) return `(${match[1]}) ${match[2]}-${match[3]}`;
  }
  return null;
}

export const mailSubject = (subject: string) => subject.replace(/^(?:\s*(?:re|fw|fwd|ответ|пер)\s*:)+/i, "").replace(/\s+/g, " ").trim() || "без темы";

export function mailLeadNotes(letter: MailLetter) {
  const text = newMailText(letter.body) || letter.snippet.trim();
  return [`Письмо: ${mailSubject(letter.subject)}`, text.length > 1500 ? `${text.slice(0, 1500).trimEnd()}…` : text].filter(Boolean).join("\n\n");
}

export const mailTaskTitle = (name: string, subject: string) => `Ответить на письмо: ${name} — ${mailSubject(subject)}`.slice(0, 160);

export type MailThreadMessage = { id: string; labels: string[]; from: string; at: number };

/** What the conversation says about the letter as it is in Gmail now. */
export function mailThreadState(messages: MailThreadMessage[], letter: { id: string; sentAt: Date }, mailbox: string) {
  const domain = emailDomain(mailbox.toLowerCase());
  const ours = (message: MailThreadMessage) => {
    if (message.labels.includes("DRAFT")) return false;
    const from = message.from.toLowerCase();
    return message.labels.includes("SENT") || from === mailbox.toLowerCase() || (!PUBLIC_MAIL.has(domain) && emailDomain(from) === domain);
  };
  const at = letter.sentAt.getTime();
  const current = messages.find((message) => message.id === letter.id);
  return {
    /** Archived, deleted or marked as spam since it came: somebody has dealt with it. */
    gone: !current || !current.labels.includes("INBOX"),
    answered: messages.some((message) => message.id !== letter.id && ours(message) && message.at > at),
    weWrote: messages.some((message) => message.id !== letter.id && ours(message) && message.at < at),
  };
}

type Row = Record<string, unknown>;
export const MAIL_TASK_SOURCE = "mail_reply_task";

export type MailTaskInput = {
  messageId: string;
  threadId: string;
  leadId: string | null;
  clientId: string | null;
  orderId: string | null;
  title: string;
  notes: string;
  phone: string | null;
  dueAt: string;
  responsibleId: string;
  teamIds: string[];
  createdBy: string;
  now: Date;
  taskId: string;
};

/**
 * One open «Ответить на письмо» per client: a newer letter moves the open task to itself instead of adding another.
 * Changes `payload.tasks` in place. «already» — this very letter has had its task, even if it is done.
 */
export function putMailTask(payload: Row, input: MailTaskInput): "added" | "moved" | "already" {
  const tasks = Array.isArray(payload.tasks) ? (payload.tasks as Row[]) : [];
  payload.tasks = tasks;
  if (tasks.some((task) => task && task.source === MAIL_TASK_SOURCE && task.mailMessageId === input.messageId)) return "already";
  const about = { title: input.title, notes: input.notes, mailMessageId: input.messageId, mailThreadId: input.threadId };
  const open = tasks.find((task) => task && task.source === MAIL_TASK_SOURCE && task.status === "open"
    && ((input.leadId && task.leadId === input.leadId) || (input.clientId && task.clientId === input.clientId)));
  if (open) {
    Object.assign(open, about);
    return "moved";
  }
  tasks.push({
    id: input.taskId, ...about, dueAt: input.dueAt, teamIds: input.teamIds, responsibleId: input.responsibleId,
    clientId: input.clientId, orderId: input.orderId, leadId: input.leadId, phone: input.phone, status: "open",
    createdAt: input.now.toISOString(), createdBy: input.createdBy, doneAt: null, source: MAIL_TASK_SOURCE,
  });
  return "added";
}

/** «Не клиент» on the lead: there is nothing to answer any more. Returns how many tasks were closed. */
export function closeMailTasksOf(payload: Row, leadId: string, now: Date) {
  let closed = 0;
  for (const task of Array.isArray(payload.tasks) ? (payload.tasks as Row[]) : []) {
    if (!task || task.source !== MAIL_TASK_SOURCE || task.status !== "open" || task.leadId !== leadId) continue;
    Object.assign(task, { status: "done", doneAt: now.toISOString() });
    closed += 1;
  }
  return closed;
}

/** The client whose own address the letter came from, with the newest project. */
export function mailClient(payload: Row | null, senderEmail: string) {
  const list = (value: unknown) => (Array.isArray(value) ? (value as Row[]) : []).filter(Boolean);
  const sender = mailIdentity(senderEmail);
  const client = sender ? list(payload?.clients).find((item) => mailIdentity(item.email) === sender && !item.deletedAt) : null;
  if (!client?.id) return null;
  const order = list(payload?.orders).filter((item) => item.clientId === client.id)
    .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")))[0];
  return { clientId: String(client.id), orderId: order?.id ? String(order.id) : null, name: String(client.name || "").trim(), phone: String(client.phone || "").trim() || null };
}
