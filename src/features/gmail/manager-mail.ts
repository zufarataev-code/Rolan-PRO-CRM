import type { Prisma } from "@prisma/client";

/**
 * What a manager does not get from the shared mailbox in «Почта». This is the only place for it.
 * Owner, 2026-12-28 (call): info@ is everybody's, suppliers' letters included; the letters of UPS are his.
 */
export function managerMailFilter(): Prisma.GmailMessageWhereInput {
  const from = ["@ups.com", ".ups.com"].map((end) => ({ sender_email: { endsWith: end, mode: "insensitive" as const } }));
  return { OR: [{ sender_email: null }, { NOT: { OR: from } }] };
}
