// «Анкета для клиента» (Owner, 2026-12-19): «когда мы с клиентом выходим на связь… нужно отправлять сообщение
// с просьбой предоставить дополнительные данные — ссылку на заполнение, чтобы в CRM шли email, имя и фамилия и
// адрес объекта». The manager sends the link from the lead card; the client fills a short form; the answers go
// into the lead (and into the project's client card when the project already exists).
// Pure helpers: the signed link, the SMS text, checking the form and merging it. No database here.
import { createHmac, timingSafeEqual } from "node:crypto";

import { EMAIL_PATTERN } from "./lead-measure-ready";

/** How long a link works. The token is signed, not stored, so it simply stops working after this. */
export const LEAD_CARD_LINK_DAYS = 14;
export const LEAD_CARD_LINK_ACTION = "lead.card_link_sms";
export const LEAD_CARD_FILLED_ACTION = "lead.card_filled_by_client";
const SCOPE = "lead-card:v1:";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function signature(secret: string, payload: string) {
  return createHmac("sha256", secret).update(SCOPE + payload).digest("base64url");
}

/** A link token for one lead: `<payload>.<signature>`, payload = base64url("<leadId>|<expires ms>"). */
export function signLeadCardToken(leadId: string, secret: string, now = new Date(), days = LEAD_CARD_LINK_DAYS) {
  if (!UUID.test(leadId)) throw new Error("Bad lead id.");
  const payload = Buffer.from(`${leadId.toLowerCase()}|${now.getTime() + days * 86_400_000}`).toString("base64url");
  return `${payload}.${signature(secret, payload)}`;
}

/** The lead the token was made for, or null when it is forged, broken or out of date. */
export function verifyLeadCardToken(token: string, secret: string, now = new Date()): string | null {
  if (typeof token !== "string" || token.length > 200) return null;
  const [payload, sig, extra] = token.split(".");
  if (!payload || !sig || extra !== undefined) return null;
  const expected = Buffer.from(signature(secret, payload));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const [leadId, expires] = Buffer.from(payload, "base64url").toString("utf8").split("|");
  if (!leadId || !UUID.test(leadId) || !/^\d{10,16}$/.test(expires ?? "")) return null;
  return Number(expires) > now.getTime() ? leadId : null;
}

/** The text the client gets. English: the clients are in Los Angeles. */
export function leadCardLinkSms(input: { firstName?: string | null; url: string }) {
  const first = String(input.firstName ?? "").trim().split(/\s+/)[0];
  return `Hi${first ? ` ${first}` : ""}, this is Rolan PRO window film. To book your measurement, please add your name, email and the property address here: ${input.url} Reply STOP to opt out.`;
}

export type LeadCardInput = { firstName: string; lastName: string; email: string; siteAddress: string };
type Raw = Record<string, unknown> | null | undefined;

function text(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : "";
}

/** What the client sent, cleaned. First name, email and the site address are required (Owner, 2026-12-17). */
export function readLeadCardInput(body: Raw): { input?: LeadCardInput; error?: string } {
  const input = {
    firstName: text(body?.firstName, 80),
    lastName: text(body?.lastName, 80),
    email: text(body?.email, 191).toLowerCase(),
    siteAddress: text(body?.siteAddress, 400),
  };
  if (!input.firstName) return { error: "Please enter your first name." };
  if (!input.email) return { error: "Please enter your email." };
  if (!EMAIL_PATTERN.test(input.email)) return { error: "Please check your email address." };
  if (!input.siteAddress) return { error: "Please enter the property address." };
  return { input };
}

export type LeadCardRow = { first_name: string | null; last_name: string | null; email: string | null; site_address: string | null; notes: string | null };

/**
 * The lead update. Empty fields take the client's answers. A field the manager already filled is kept, and the
 * client's different answer goes to the notes, so nothing the manager typed is lost and nothing is hidden.
 */
export function mergeLeadCard(row: LeadCardRow, input: LeadCardInput, now = new Date()) {
  const data: Partial<Record<"first_name" | "last_name" | "email" | "site_address" | "notes", string>> = {};
  const differs: string[] = [];
  const pairs = [
    ["first_name", input.firstName, "имя"],
    ["last_name", input.lastName, "фамилия"],
    ["email", input.email, "email"],
    ["site_address", input.siteAddress, "адрес объекта"],
  ] as const;
  for (const [key, value, title] of pairs) {
    if (!value) continue;
    const current = String(row[key] ?? "").trim();
    if (!current) data[key] = value;
    else if (current.toLowerCase() !== value.toLowerCase()) differs.push(`${title}: ${value}`);
  }
  if (differs.length) {
    const day = now.toISOString().slice(0, 10);
    const line = `Клиент в анкете ${day} указал иначе — ${differs.join("; ")}.`;
    data.notes = row.notes?.trim() ? `${row.notes.trim()}\n${line}` : line;
  }
  return { data, differs };
}

type Row = Record<string, unknown>;

/**
 * The project already made from this lead (order.canonicalLeadId): its client card takes the answers the same way,
 * empty fields only, and the project without an address takes the site address. Returns null when nothing changes.
 */
export function applyLeadCardToWorkspace(payload: Row, leadId: string, input: LeadCardInput, now = new Date()): Row | null {
  const orders = Array.isArray(payload.orders) ? (payload.orders as Row[]) : [];
  const clients = Array.isArray(payload.clients) ? (payload.clients as Row[]) : [];
  const linked = orders.filter((order) => order && order.canonicalLeadId === leadId);
  if (!linked.length) return null;
  let changed = false;
  const at = now.toISOString();
  const clientIds = new Set(linked.map((order) => String(order.clientId ?? "")).filter(Boolean));
  const nextClients = clients.map((client) => {
    if (!client || !clientIds.has(String(client.id ?? ""))) return client;
    const next = { ...client };
    const fill = (key: string, value: string) => {
      if (value && !String(next[key] ?? "").trim()) {
        next[key] = value;
        changed = true;
      }
    };
    const b2b = String(next.accountType ?? "") === "b2b";
    fill("firstName", input.firstName);
    fill("lastName", input.lastName);
    fill("email", input.email);
    fill("address", input.siteAddress);
    const fullName = [input.firstName, input.lastName].filter(Boolean).join(" ");
    if (b2b) fill("contactName", fullName);
    // A lead made from a call is named by its phone number until someone types a name.
    else if (fullName && (!String(next.name ?? "").trim() || /^[+\d\s()-]+$/.test(String(next.name)) || String(next.name) === String(next.phone ?? ""))) {
      next.name = fullName;
      changed = true;
    }
    return next;
  });
  const nextOrders = orders.map((order) => {
    if (!order || order.canonicalLeadId !== leadId || String(order.address ?? "").trim() || order.addressId) return order;
    changed = true;
    const timeline = Array.isArray(order.timeline) ? order.timeline : [];
    return { ...order, address: input.siteAddress, timeline: [...timeline, { at, key: "clientCardFilled", by: null, note: "Клиент заполнил анкету по ссылке" }] };
  });
  return changed ? { ...payload, clients: nextClients, orders: nextOrders } : null;
}
