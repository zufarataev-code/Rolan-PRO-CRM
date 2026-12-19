import type { Prisma } from "@prisma/client";

import { normalizeClientEmail, normalizeClientPhone } from "@/features/sales/client-identity";
import type { ProjectPurgePlan } from "@/features/legacy-crm/project-purge";

type JsonRecord = Record<string, unknown>;

export type PurgedContact = { phone?: string | null; email?: string | null };

/**
 * The rows outside the shared workspace that belong to the deleted projects and contact:
 * SMS/WhatsApp log and queue (a queued message to a deleted contact never goes out), the
 * published proposals with their deposits (through the deal), and the canonical client card
 * that publishing a proposal made for the same phone or email. Gmail keeps the mail itself,
 * only the link to the card goes. Ad-click attribution stays, without the project.
 */
export async function purgeProjectRows(
  tx: Prisma.TransactionClient,
  plan: ProjectPurgePlan,
  contact: PurgedContact,
  remainingClients: JsonRecord[],
) {
  const orderIds = plan.orderIds;
  const clientId = plan.contactRemoved ? plan.clientId : null;
  const owned = clientId
    ? { OR: [{ legacy_order_id: { in: orderIds } }, { legacy_client_id: clientId }] }
    : { legacy_order_id: { in: orderIds } };

  const sms = await tx.twilioMessage.deleteMany({ where: owned });
  const queue = await tx.clientMessageQueue.deleteMany({ where: owned });
  const mailByOrder = await tx.gmailMessage.updateMany({ where: { legacy_order_id: { in: orderIds } }, data: { legacy_order_id: null } });
  const mailByClient = clientId
    ? await tx.gmailMessage.updateMany({ where: { legacy_client_id: clientId }, data: { legacy_client_id: null } })
    : { count: 0 };
  const touchpoints = await tx.acquisitionTouchpoint.updateMany({ where: { legacy_order_id: { in: orderIds } }, data: { legacy_order_id: null } });
  // Proposals, their items and deposits go with the deal (cascade).
  const deals = await tx.deal.deleteMany({ where: { legacy_order_id: { in: orderIds } } });

  let canonicalClients = 0;
  if (clientId) {
    const email = normalizeClientEmail(contact.email);
    const phone = normalizeClientPhone(contact.phone);
    // Another contact in the CRM with the same phone or email keeps the canonical card.
    const sharedByOthers = remainingClients.some(other =>
      (email && normalizeClientEmail(String(other.email ?? "")) === email)
      || (phone && normalizeClientPhone(String(other.phone ?? "")) === phone));
    if ((email || phone) && !sharedByOthers) {
      const candidates = await tx.client.findMany({ select: { client_id: true, email: true, phone: true } });
      for (const candidate of candidates) {
        const same = (email && normalizeClientEmail(candidate.email) === email) || (phone && normalizeClientPhone(candidate.phone) === phone);
        if (!same) continue;
        const [projects, proposals, remainingDeals] = await Promise.all([
          tx.project.count({ where: { client_id: candidate.client_id } }),
          tx.proposal.count({ where: { client_id: candidate.client_id } }),
          tx.deal.count({ where: { client_id: candidate.client_id } }),
        ]);
        // A card with real work elsewhere stays.
        if (projects || proposals || remainingDeals) continue;
        await tx.client.delete({ where: { client_id: candidate.client_id } });
        canonicalClients += 1;
      }
    }
  }

  return {
    smsMessages: sms.count,
    queuedMessages: queue.count,
    mailUnlinked: mailByOrder.count + mailByClient.count,
    adClicksUnlinked: touchpoints.count,
    publishedProposalDeals: deals.count,
    canonicalClients,
  };
}
