import { prisma } from "@/lib/db";
import { updateWorkspace } from "@/features/proposals/deposit-wait";

/**
 * Owner, 2026-12-26: the client presses «Zelle» on the КП page and nobody hears about it. The project's manager
 * and the owners get one row in the CRM bell. It is only his choice: the deposit stays unpaid until the bank
 * shows the money (zelle-match.ts).
 */
type Row = Record<string, unknown>;

export function addZellePickedToWorkspace(payload: Row, input: { proposalId: string; legacyOrderId: string | null; now: Date }) {
  const order = (Array.isArray(payload.orders) ? (payload.orders as Row[]) : []).find((item) => item?.id === input.legacyOrderId);
  if (!order || order.depositReceived) return 0;
  const users = (Array.isArray(payload.users) ? (payload.users as Row[]) : []).filter((user) => user?.id && user.active !== false);
  const active = new Set(users.map((user) => String(user.id)));
  const recipients = [...new Set([order.managerId, ...users.filter((user) => user.role === "owner").map((user) => user.id)].filter(Boolean).map(String))].filter((id) => active.has(id));
  const client = (Array.isArray(payload.clients) ? (payload.clients as Row[]) : []).find((item) => item?.id === order.clientId);
  const notifications = Array.isArray(payload.notifications) ? (payload.notifications as Row[]) : (payload.notifications = [] as Row[]) as Row[];
  let added = 0;
  for (const userId of recipients) {
    const id = `n_zelle_picked_${input.proposalId}_${userId}`;
    if (notifications.some((item) => item?.id === id)) continue;
    notifications.push({
      id,
      userId,
      title: "Клиент выбрал Zelle",
      body: [order.number, client?.name, "ждём деньги в банке, аванс ещё не получен"].filter(Boolean).join(" · "),
      link: `#/order/${order.id}`,
      readAt: null,
      createdAt: input.now.toISOString(),
    });
    added += 1;
  }
  return added;
}

export async function noteZellePicked(accessToken: string) {
  const proposal = await prisma.proposal.findUnique({
    where: { access_token: accessToken },
    select: { proposal_id: true, deal: { select: { legacy_order_id: true } } },
  });
  if (!proposal?.deal?.legacy_order_id) return;
  await updateWorkspace((payload) => addZellePickedToWorkspace(payload, { proposalId: proposal.proposal_id, legacyOrderId: proposal.deal.legacy_order_id, now: new Date() }) > 0, "zelle-picked");
}
