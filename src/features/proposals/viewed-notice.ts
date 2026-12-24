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
  deal_id: string;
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

/**
 * Link previews and mail scanners open the КП link right after it is sent. They
 * are not the client, so their visit never counts as «Клиент открыл КП».
 */
const LINK_PREVIEW_AGENTS =
  /bot\b|bot\/|crawler|spider|preview|facebookexternalhit|whatsapp|telegram|slack|discord|skype|linkedin|twitter|embedly|quora|pinterest|vkshare|google-|googleimageproxy|bingpreview|yahoo! slurp|outlook|microsoft office|ms-office|proofpoint|mimecast|barracuda|symantec|safelinks|curl|wget|python|node-fetch|axios|go-http|java\/|okhttp|headless|lighthouse|phantom/i;

export function isLinkPreviewAgent(userAgent: string | null | undefined) {
  const agent = String(userAgent ?? "").trim();
  return !agent || LINK_PREVIEW_AGENTS.test(agent);
}

type Row = Record<string, any>;

/**
 * The working CRM (/legacy-crm) shows its own bell from the workspace's
 * `notifications`, not from PostgreSQL. Adds «Клиент открыл КП» there for the
 * project's manager and the owners, same as a client's visit request does
 * (client-visit-core.ts). Returns how many rows were added; 0 = nothing to save.
 */
export function addProposalViewedToWorkspace(
  payload: Row,
  input: { proposalId: string; legacyOrderId: string | null; managerLegacyIds: string[]; message: string; now: Date },
) {
  const orders: Row[] = Array.isArray(payload.orders) ? payload.orders : [];
  const order = input.legacyOrderId ? orders.find((item) => item?.id === input.legacyOrderId) : undefined;
  const users: Row[] = Array.isArray(payload.users) ? payload.users : [];
  const active = new Set(users.filter((user) => user?.id && user.active !== false).map((user) => String(user.id)));
  const owners = users.filter((user) => user?.role === "owner" && user.active !== false).map((user) => String(user.id));
  const recipients = [...new Set([order?.managerId, ...input.managerLegacyIds, ...owners].filter(Boolean).map(String))].filter((id) => active.has(id));

  payload.notifications = Array.isArray(payload.notifications) ? payload.notifications : [];
  const existing = new Set(payload.notifications.map((item: Row) => item?.id));
  const createdAt = input.now.toISOString();
  let added = 0;
  for (const userId of recipients) {
    const id = `n_proposal_viewed_${input.proposalId}_${userId}`;
    if (existing.has(id)) continue;
    payload.notifications.push({
      id,
      userId,
      title: PROPOSAL_VIEWED_TITLE,
      body: [order?.number, input.message].filter(Boolean).join(" · "),
      link: order ? `#/order/${order.id}` : "",
      readAt: null,
      createdAt,
    });
    added += 1;
  }
  return added;
}
