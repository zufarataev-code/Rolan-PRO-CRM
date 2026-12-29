import type { Prisma } from "@prisma/client";

const OWNER_ONLY = ["@ups.com", ".ups.com"];

/**
 * What a manager does not get from the shared mailbox in «Почта». This is the only place for it.
 * Owner, 2026-12-28 (call): info@ is everybody's, suppliers' letters included; the letters of UPS are his.
 */
export function managerMailFilter(): Prisma.GmailMessageWhereInput {
  const from = OWNER_ONLY.map((end) => ({ sender_email: { endsWith: end, mode: "insensitive" as const } }));
  return { OR: [{ sender_email: null }, { NOT: { OR: from } }] };
}

/** The same rule for one letter that is already loaded: «Открыть письмо» and the tasks made from letters. */
export function hiddenFromManagers(senderEmail: string | null | undefined) {
  const sender = senderEmail?.trim().toLowerCase() || "";
  return OWNER_ONLY.some((end) => sender.endsWith(end));
}
