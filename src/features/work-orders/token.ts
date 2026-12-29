import { createHmac, timingSafeEqual } from "node:crypto";

import { getEnv } from "@/lib/env";

/** The performer's link: project + person, signed with the server secret like the client's and the contractor's links. */
const PART = /^[A-Za-z0-9_-]{1,80}$/;
const sign = (orderId: string, performerKey: string) => createHmac("sha256", getEnv().authSecret).update(`work-order\n${orderId}\n${performerKey}`).digest("base64url").slice(0, 22);

/** Null when an id cannot travel in an address: such a person gets no link rather than a broken one. */
export function workOrderToken(orderId: string, performerKey: string) {
  return PART.test(orderId) && PART.test(performerKey) ? `${orderId}.${performerKey}.${sign(orderId, performerKey)}` : null;
}

export function readWorkOrderToken(token: string) {
  const [orderId = "", performerKey = "", signature = "", ...rest] = String(token ?? "").split(".");
  if (rest.length || !PART.test(orderId) || !PART.test(performerKey)) return null;
  const expected = Buffer.from(sign(orderId, performerKey));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given) ? { orderId, performerKey } : null;
}

export function workOrderUrl(orderId: string, performerKey: string) {
  const token = workOrderToken(orderId, performerKey);
  return token ? `${getEnv().appUrl.replace(/\/$/, "")}/work-order/${token}` : null;
}
