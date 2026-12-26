// Owner, 2026-12-20: «никто не может подписать акт, кроме клиента… после выполнения
// работ клиенту приходит ссылка на подпись акта, что он принимает работу, и после
// этого мы получаем оплату. Это ответственность, должно быть только так».
//
// The act of completion is signed only by the client, on their own link. The CRM
// prepares the act (order.actRequest: the work, windows and project price, written
// by the owner's or manager's browser when the link goes out); the server alone
// writes order.actSignature, the date and «Акт подписан».

import { COMPANY_CONTACT } from "@/features/proposals/client-visit-core";

type Row = Record<string, any>;

export const ACT_READY_STATUS = "installation_done";
/** Statuses that come only after a signed act. */
export const POST_ACT_STATUSES = new Set(["act_signed", "payment_received", "completed", "review_received"]);

const NAME_MAX = 120;
const IMAGE_MAX = 400_000; // characters of the data URL (a 600×220 line drawing is a few KB)
const WORK_MAX_LINES = 40;
const WORK_LINE_MAX = 300;
const IMAGE_PREFIX = "data:image/png;base64,";
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export type PublicActState = "ready" | "signed" | "not_ready";
export type PublicAct = {
  state: PublicActState;
  number: string;
  client_name: string;
  address: string;
  work: string[];
  windows: number | null;
  completed_at: string | null;
  signed: { name: string; signed_at: string } | null;
  /** Project price, paid so far and the balance due, when the CRM prepared the act. */
  total: number | null;
  paid: number;
  due: number | null;
  contact: { name: string; phone: string | null } | null;
};

export type ActSignInput = { name: unknown; image: unknown; accept: unknown; ip?: string | null; userAgent?: string | null };
export type ActSignError = "not_found" | "not_ready" | "already_signed" | "invalid_name" | "invalid_signature" | "not_accepted";

const round2 = (value: number) => Math.round(value * 100) / 100;

function orderOf(payload: Row, orderId: string): Row | undefined {
  return (Array.isArray(payload?.orders) ? payload.orders : []).find((item: Row) => item?.id === orderId);
}

function orderAddress(order: Row, client: Row | undefined) {
  const own = order.address || [order.addressStreet, order.addressCity, order.addressState, order.addressZip].filter(Boolean).join(", ");
  return String(own || client?.address || "");
}

function workLines(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((line): line is string => typeof line === "string" && line.trim().length > 0)
    .slice(0, WORK_MAX_LINES)
    .map(line => line.trim().slice(0, WORK_LINE_MAX));
}

function finiteNumber(value: unknown): number | null {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/** What the client has paid: every recorded payment, or the older single `paid` figure. */
export function orderPaidAmount(order: Row) {
  const payments = Array.isArray(order.payments) ? order.payments : [];
  const sum = payments.reduce((total: number, payment: Row) => total + (finiteNumber(payment?.amount) ?? 0), 0);
  return round2(Math.max(sum, finiteNumber(order.paid) ?? 0));
}

/**
 * The CRM writes the act (work, windows, price) to the project before the link goes out.
 * Until the server holds it, the act is not ready: a client never signs an empty act.
 */
function actRequestPrepared(request: Row) {
  return workLines(request.work).length > 0 && finiteNumber(request.total) !== null;
}

/** The act as the client sees it on their link. null: there is no such project. */
export function publicActFromPayload(payload: Row, orderId: string): PublicAct | null {
  const order = orderOf(payload, orderId);
  if (!order) return null;
  const client = (Array.isArray(payload.clients) ? payload.clients : []).find((item: Row) => item?.id === order.clientId);
  const request = order.actRequest && typeof order.actRequest === "object" ? order.actRequest : {};
  const signature = order.actSignature && typeof order.actSignature === "object" ? order.actSignature : null;
  const state: PublicActState = signature ? "signed" : String(order.status || "") === ACT_READY_STATUS && actRequestPrepared(request) ? "ready" : "not_ready";
  const total = finiteNumber(request.total);
  const paid = orderPaidAmount(order);
  const windows = finiteNumber(request.windows);
  return {
    state,
    number: String(order.number || ""),
    client_name: String(client?.name || ""),
    address: orderAddress(order, client),
    work: signature ? workLines(signature.work) : workLines(request.work),
    windows: windows && windows > 0 ? Math.round(windows) : null,
    completed_at: typeof order.installationDoneAt === "string" ? order.installationDoneAt : null,
    signed: signature ? { name: String(signature.name || ""), signed_at: String(signature.signedAt || order.actSignedAt || "") } : null,
    total: total !== null && total > 0 ? round2(total) : null,
    paid,
    due: total !== null && total > 0 ? round2(Math.max(0, total - paid)) : null,
    // Owner, 2026-12-21: клиентам только номер компании, не личные номера.
    contact: { ...COMPANY_CONTACT },
  };
}

/** A real PNG drawing of a bounded size, as a data URL. */
export function validSignatureImage(value: unknown): string | null {
  const image = typeof value === "string" ? value : "";
  if (!image.startsWith(IMAGE_PREFIX) || image.length > IMAGE_MAX) return null;
  const base64 = image.slice(IMAGE_PREFIX.length);
  if (!base64 || base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return null;
  const bytes = Buffer.from(base64.slice(0, 16), "base64");
  if (bytes.length < PNG_SIGNATURE.length || PNG_SIGNATURE.some((byte, index) => bytes[index] !== byte)) return null;
  return image;
}

/**
 * The client signs the act on their link: only a project whose installation is done
 * and whose act is not signed yet. The date, the «client» signer and the history
 * records are the server's own; the project moves to «Акт подписан».
 */
export function applyClientActSignature(payload: Row, orderId: string, input: ActSignInput, now = new Date()): ActSignError | PublicAct {
  const order = orderOf(payload, orderId);
  if (!order) return "not_found";
  if (order.actSignature) return "already_signed";
  if (String(order.status || "") !== ACT_READY_STATUS) return "not_ready";
  const prepared = order.actRequest && typeof order.actRequest === "object" ? order.actRequest : {};
  if (!actRequestPrepared(prepared)) return "not_ready";
  if (input.accept !== true) return "not_accepted";
  const name = typeof input.name === "string" ? input.name.trim().replace(/\s+/g, " ") : "";
  if (name.length < 2 || name.length > NAME_MAX) return "invalid_name";
  const image = validSignatureImage(input.image);
  if (!image) return "invalid_signature";

  const signedAt = now.toISOString();
  const request = order.actRequest && typeof order.actRequest === "object" ? order.actRequest : {};
  order.actSignature = {
    name,
    image,
    work: workLines(request.work),
    signedAt,
    signedBy: "client",
    via: "client_link",
    ...(finiteNumber(request.total) !== null ? { total: round2(Number(request.total)) } : {}),
    ...(input.ip ? { ip: String(input.ip).slice(0, 64) } : {}),
    ...(input.userAgent ? { userAgent: String(input.userAgent).slice(0, 300) } : {}),
  };
  order.actSignedAt = signedAt;
  order.status = "act_signed";
  order.timeline = Array.isArray(order.timeline) ? order.timeline : [];
  order.timeline.push({ at: signedAt, key: "act_signature", by: "client", note: `Акт подписан клиентом по ссылке: ${name}` });
  order.timeline.push({ at: signedAt, key: "act_signed", by: "client", note: "Клиент подписал акт по ссылке" });

  const client = (Array.isArray(payload.clients) ? payload.clients : []).find((item: Row) => item?.id === order.clientId);
  const owners = (Array.isArray(payload.users) ? payload.users : []).filter((user: Row) => user?.role === "owner" && user.active !== false).map((user: Row) => user.id);
  const recipients = [...new Set([order.managerId, ...owners].filter(Boolean))];
  payload.notifications = Array.isArray(payload.notifications) ? payload.notifications : [];
  const stamp = `act_${now.getTime().toString(36)}`;
  for (const userId of recipients) {
    payload.notifications.push({
      id: `n_${stamp}_${order.id}_${userId}`, userId,
      title: "Клиент подписал акт",
      body: `${client?.name || "Клиент"} · ${order.number || ""} · можно получать оплату`,
      link: `#/order/${order.id}`, readAt: null, createdAt: signedAt,
    });
  }
  return publicActFromPayload(payload, orderId) as PublicAct;
}
