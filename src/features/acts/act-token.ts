import { createHmac, timingSafeEqual } from "node:crypto";

import { getEnv } from "@/lib/env";

/**
 * Owner, 2026-12-20: «никто не может подписать акт, кроме клиента… клиенту приходит
 * ссылка на подпись акта, что он принимает работу, и после этого мы получаем оплату».
 * The client's own act link: the project id signed with the server secret (its own
 * purpose, so a visit link never opens the act and the other way round).
 */
const sign = (orderId: string) => createHmac("sha256", getEnv().authSecret).update(`client-act\n${orderId}`).digest("base64url").slice(0, 22);

export function actToken(orderId: string) {
  return `${orderId}.${sign(orderId)}`;
}

export function orderIdFromActToken(token: string) {
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const orderId = token.slice(0, dot);
  if (!/^[A-Za-z0-9_-]{2,80}$/.test(orderId)) return null;
  const expected = Buffer.from(sign(orderId));
  const given = Buffer.from(token.slice(dot + 1));
  return expected.length === given.length && timingSafeEqual(expected, given) ? orderId : null;
}

export function actUrl(orderId: string) {
  return `${getEnv().appUrl.replace(/\/$/, "")}/act/${actToken(orderId)}`;
}
