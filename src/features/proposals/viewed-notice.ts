/**
 * Owner, 2026-12-07: «как посмотреть, КП просмотрено или нет… сделай, что нужно».
 * The first time a client opens the proposal link, the deal's manager and the
 * owners get a row in the CRM bell, and the push queue turns that row into a
 * phone push ("proposal.viewed" in push/events.ts). Pure, so it is tested.
 */

export const PROPOSAL_VIEWED_TYPE = "proposal.viewed";
export const PROPOSAL_VIEWED_TITLE = "Клиент открыл КП";

export type ViewedProposal = {
  proposal_id: string;
  proposal_code: string | null;
  title: string;
  created_by: string;
  client: { name: string | null } | null;
  deal: { assigned_manager_id: string | null } | null;
};

export type ViewedNotificationRow = {
  recipient_user_id: string;
  actor_user_id: null;
  entity_type: "proposal";
  entity_id: string;
  type_key: typeof PROPOSAL_VIEWED_TYPE;
  title: string;
  message: string;
};

/** «Клиент · PRC-123 · КП» — names the client and the proposal, never money. */
export function proposalViewedMessage(proposal: ViewedProposal) {
  const parts = [proposal.client?.name, proposal.proposal_code, proposal.title]
    .map((part) => String(part ?? "").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  return [...new Set(parts)].join(" · ").slice(0, 300) || "Клиент открыл ссылку на КП";
}

/** One row per person: the deal's manager (or whoever made the КП) and every owner. */
export function proposalViewedNotifications(proposal: ViewedProposal, ownerUserIds: string[]): ViewedNotificationRow[] {
  const manager = proposal.deal?.assigned_manager_id || proposal.created_by || null;
  const recipients = [...new Set([manager, ...ownerUserIds].filter((id): id is string => Boolean(id)))];
  const message = proposalViewedMessage(proposal);
  return recipients.map((recipient) => ({
    recipient_user_id: recipient,
    actor_user_id: null,
    entity_type: "proposal",
    entity_id: proposal.proposal_id,
    type_key: PROPOSAL_VIEWED_TYPE,
    title: PROPOSAL_VIEWED_TITLE,
    message,
  }));
}
