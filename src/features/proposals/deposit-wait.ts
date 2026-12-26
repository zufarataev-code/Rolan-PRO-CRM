// Owner, 2026-12-18 (call): «клиент еще может дать approve, но он еще может не оплатить… определенный тег, что
// клиент дал approve, но еще не оплатил… проект уходит в режим депозита… предложение действительно 5 дней. И на
// протяжении 5 дней… система должна уведомлять клиента, а потом… коммерческое предложение должно аннулироваться, и
// менеджерам создаться по новой, потому что в течение 5 дней могут поменяться условия.»
//
// What happens here, once an hour:
// - every approved КП whose deposit is not paid is «Одобрено, ждёт аванс»: its project gets that tag in the CRM;
// - on the reminder days (PROPOSAL_DEPOSIT_REMINDER_DAYS, default days 1, 3 and 4) the client gets one reminder by
//   email and SMS, through the client-hours queue, so nothing goes out at night;
// - when the validity period (PROPOSAL_VALIDITY_DAYS, default 5) has passed, the КП is annulled: its status
//   becomes «expired», the client can no longer pay it, and the project's manager gets a CRM task to make a new
//   КП, because prices and terms may have changed.
//
// The planner is pure and tested; the runner only reads and writes.
import { Prisma } from "@prisma/client";

import { clientBroadcastSendAt, queueClientMessage } from "@/features/client-hours/queue";
import { legacyCallbackPausedUntil } from "@/features/sales/legacy-callback-pause";
import { normalizePhoneE164 } from "@/features/google-ads/normalization";
import { AGREEMENT_STATUSES, DEPOSIT_STATUSES, PROPOSAL_STATUSES } from "@/features/proposals/api";
import { DAY_MS, depositReminderDays, legacyNoDepositUpfront, proposalValidityDays } from "@/features/proposals/approval-policy";
import { getPlaidSettingsSummary } from "@/features/bank/service";
import { getTwilioConfig } from "@/features/twilio/service";
import { wallClock } from "@/lib/operations-agent/crm-tasks";
import { prisma } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { proposalRecipientName } from "@/features/proposals/recipient";

type Row = Record<string, unknown>;

/** The CRM project tag for an approved, unpaid КП, and the one left after it is annulled. */
export const DEPOSIT_WAIT_TAG = "deposit_wait";
export const PROPOSAL_EXPIRED_TAG = "kp_expired";

/** A card checkout opened this recently may still be paid: the КП is not annulled under the client's hands. */
export const CHECKOUT_GRACE_MS = 24 * 60 * 60 * 1000;

export type DepositWaitRow = {
  proposalId: string;
  approvedAt: Date;
  expiresAt: Date | null;
  depositStatus: string | null;
  depositAmount: number;
  selectedTotal: number;
  /** Reminder days already sent for this approval. */
  remindedDays: number[];
  lastCheckoutAt: Date | null;
  /** The CRM project asks for nothing before the work (pay after completion, financing, deposit received or waived). */
  noDepositUpfront?: boolean;
  /**
   * Owner, 2026-12-26: the client pays by Zelle and we cannot tell yet: the bank has not been loaded for a day, or
   * a Zelle that may be his waits for the owner's answer. No reminder and no annulment until it is known.
   */
  moneyMayBeHere?: boolean;
};

/** The bank data is older than this: «nothing came» can no longer be said. */
export const BANK_STALE_MS = DAY_MS;

/** Whether any bank that takes Zelle has not been loaded for a day. The same bank connected twice counts by its freshest copy. */
export function bankFeedIsStale(connections: Array<{ institution: string | null; lastSyncedAt: Date | null }>, now: Date) {
  const newest = new Map<string, number>();
  for (const item of connections) {
    const name = item.institution ?? "";
    if (/paypal/i.test(name)) continue;
    newest.set(name, Math.max(newest.get(name) ?? 0, item.lastSyncedAt?.getTime() ?? 0));
  }
  return [...newest.values()].some((at) => now.getTime() - at > BANK_STALE_MS);
}

/** The projects with an unanswered question «Чей это Zelle?» on the card. */
export function projectsWithBankHint(payload: unknown) {
  const orders = payload && typeof payload === "object" && Array.isArray((payload as Row).orders) ? ((payload as Row).orders as Row[]) : [];
  const recorded = new Set(orders.flatMap((order) => (Array.isArray(order?.payments) ? (order.payments as Row[]) : []).map((pay) => String(pay?.bankTransactionId || ""))));
  return new Set(orders.filter((order) => {
    const id = String((order?.bankHint as Row | null | undefined)?.transactionId || "");
    return id && !recorded.has(id) && !(Array.isArray(order.bankHintDismissed) && order.bankHintDismissed.map(String).includes(id));
  }).map((order) => String(order.id || "")));
}

/** One bell row per КП and owner: his Zelle cannot be checked while the bank does not load. */
export function addBankStaleNotice(payload: Row, items: Array<{ proposalId: string; orderId: string }>, now: Date) {
  const orders = Array.isArray(payload.orders) ? (payload.orders as Row[]) : [];
  const owners = (Array.isArray(payload.users) ? (payload.users as Row[]) : []).filter((user) => user?.role === "owner" && user.active !== false && user.id);
  if (!Array.isArray(payload.notifications)) payload.notifications = [];
  const notifications = payload.notifications as Row[];
  let added = false;
  for (const item of items) {
    const order = orders.find((entry) => String(entry?.id || "") === item.orderId);
    if (!order) continue;
    for (const owner of owners) {
      const id = `n_zelle_unchecked_${item.proposalId}_${owner.id}`;
      if (notifications.some((entry) => entry?.id === id)) continue;
      notifications.push({
        id,
        userId: owner.id,
        title: "Банк не обновляется, Zelle не проверить",
        body: `${order.number || "Проект"}: клиент выбрал Zelle. Проверьте аванс в банке и обновите «Счета и карты». До этого КП не аннулируется.`,
        link: `#/order/${order.id}`,
        readAt: null,
        createdAt: now.toISOString(),
      });
      added = true;
    }
  }
  return added;
}

export type DepositWaitAction = { kind: "remind"; proposalId: string; day: number; daysLeft: number; expiresAt: Date } | { kind: "expire"; proposalId: string };

/** Whether a КП approved by the client still waits for its deposit. */
export function isWaitingForDeposit(row: Pick<DepositWaitRow, "depositStatus" | "depositAmount" | "selectedTotal" | "noDepositUpfront">) {
  if (row.depositStatus === DEPOSIT_STATUSES.PAID) return false;
  if (row.noDepositUpfront) return false;
  // No deposit row yet: the client has not opened the payment step; the deposit is still owed.
  return row.depositStatus ? row.depositAmount > 0 : row.selectedTotal > 0;
}

export function depositWaitExpiresAt(row: Pick<DepositWaitRow, "approvedAt" | "expiresAt">, env: NodeJS.ProcessEnv = process.env) {
  return row.expiresAt ?? new Date(row.approvedAt.getTime() + proposalValidityDays(env) * DAY_MS);
}

/**
 * Reminders and annulment apply only to КП approved from the day this feature went live (2026-12-18, midnight Los
 * Angeles). An older approved КП may have been paid outside the CRM (Zelle, check): on the first run after the
 * release it must not be annulled at once, and its client must not get a reminder out of the blue. Such a КП keeps
 * only the «Одобрено, ждёт аванс» tag. PROPOSAL_DEPOSIT_WAIT_SINCE (ISO date) moves the start.
 */
export const DEPOSIT_WAIT_DEFAULT_SINCE = "2026-12-18T08:00:00.000Z";

export function depositWaitSince(env: NodeJS.ProcessEnv = process.env) {
  const raw = env.PROPOSAL_DEPOSIT_WAIT_SINCE?.trim();
  const parsed = raw ? new Date(raw) : null;
  return parsed && Number.isFinite(parsed.getTime()) ? parsed : new Date(DEPOSIT_WAIT_DEFAULT_SINCE);
}

/** What to do now for each waiting КП: at most one reminder, or the annulment. */
export function planDepositWait(rows: DepositWaitRow[], now: Date, env: NodeJS.ProcessEnv = process.env): DepositWaitAction[] {
  const reminderDays = depositReminderDays(env);
  const since = depositWaitSince(env).getTime();
  const actions: DepositWaitAction[] = [];
  for (const row of rows) {
    if (!isWaitingForDeposit(row)) continue;
    if (row.approvedAt.getTime() < since) continue;
    if (row.moneyMayBeHere) continue;
    const expiresAt = depositWaitExpiresAt(row, env);
    if (now.getTime() >= expiresAt.getTime()) {
      if (row.lastCheckoutAt && now.getTime() - row.lastCheckoutAt.getTime() < CHECKOUT_GRACE_MS) continue;
      actions.push({ kind: "expire", proposalId: row.proposalId });
      continue;
    }
    const daysSince = Math.floor((now.getTime() - row.approvedAt.getTime()) / DAY_MS);
    const due = reminderDays.filter((day) => day <= daysSince);
    const day = due[due.length - 1];
    // Only the latest due day: a server that was down for two days sends one reminder, not three.
    if (!day || row.remindedDays.some((sent) => sent >= day)) continue;
    const daysLeft = Math.max(1, Math.ceil((expiresAt.getTime() - now.getTime()) / DAY_MS));
    actions.push({ kind: "remind", proposalId: row.proposalId, day, daysLeft, expiresAt });
  }
  return actions;
}

function formatDay(date: Date) {
  return new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", month: "long", day: "numeric" }).format(date);
}

/** The client sees only English (owner, 2026-12-17). */
export function depositReminderMessage(input: { clientName: string; proposalCode: string | null; publicUrl: string; daysLeft: number; expiresAt: Date }) {
  const first = input.clientName.trim().split(/\s+/)[0] || "there";
  const ref = input.proposalCode ? ` ${input.proposalCode}` : "";
  const left = input.daysLeft === 1 ? "1 day" : `${input.daysLeft} days`;
  const until = formatDay(input.expiresAt);
  const subject = `Your Rolan PRO proposal${ref}: deposit reminder`;
  const body = [
    `Hi ${first},`,
    "",
    `Thank you for approving your Rolan PRO proposal${ref}. To reserve your installation date, please pay the deposit.`,
    `The proposal is valid through ${until} (${left} left). After that, prices and terms may change and we will prepare an updated proposal.`,
    "",
    `Pay the deposit here: ${input.publicUrl}#proposal-payment`,
    "",
    "Questions? Call or text us at (424) 325-0512.",
    "",
    "Rolan PRO",
  ].join("\n");
  const sms = `Rolan PRO: thank you for approving your proposal${ref}. Please pay the deposit to reserve your date. Valid through ${until}: ${input.publicUrl}#proposal-payment`;
  return { subject, body, sms };
}

/** The CRM task that sends the manager back to make a new КП. */
export function expiredProposalTask(input: {
  order: Row;
  team: Array<{ id: string; role: string }>;
  proposalCode: string | null;
  validityDays: number;
  now: Date;
}) {
  const responsibleId = String(input.order.managerId || "") || input.team.find((user) => user.role === "owner")?.id || "";
  if (!responsibleId) return null;
  const number = String(input.order.number || "");
  const ref = input.proposalCode ? ` ${input.proposalCode}` : "";
  return {
    id: `t_kp_expired_${input.now.getTime().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
    title: `Создать новое КП${number ? ` · ${number}` : ""}`,
    // Stored like the CRM's own «Задачи»: the company's wall clock, no offset.
    dueAt: wallClock(new Date(input.now.getTime() + DAY_MS)),
    teamIds: [responsibleId],
    responsibleId,
    clientId: String(input.order.clientId || "") || null,
    // The task opens its project from «Задачи» (Owner, 2026-12-19).
    orderId: String(input.order.id || "") || null,
    notes: `КП${ref} аннулировано: клиент одобрил, но не внёс аванс за ${input.validityDays} дн. Условия могли измениться — проверьте цены и отправьте новое КП.`,
    status: "open",
    createdAt: input.now.toISOString(),
    createdBy: responsibleId,
    doneAt: null,
    source: "kp_deposit_expired",
    proposalExpired: true,
  } satisfies Row;
}

/**
 * The CRM projects' tags follow the server: «Одобрено, ждёт аванс» on every project in `waiting`, off everywhere
 * else; «КП аннулировано» on the projects in `expired` until a new КП is approved. Returns whether anything changed.
 */
export function applyDepositWaitTags(payload: Row, input: { waiting: Set<string>; expired: Set<string> }, now: Date) {
  const orders = Array.isArray(payload.orders) ? (payload.orders as Row[]) : [];
  let changed = false;
  for (const order of orders) {
    if (!order || typeof order !== "object") continue;
    const id = String(order.id || "");
    const tags = Array.isArray(order.statusTags) ? (order.statusTags as unknown[]).map(String).filter(Boolean) : [];
    const next = new Set(tags);
    if (input.waiting.has(id)) {
      next.add(DEPOSIT_WAIT_TAG);
      next.delete(PROPOSAL_EXPIRED_TAG);
    } else {
      next.delete(DEPOSIT_WAIT_TAG);
    }
    if (input.expired.has(id)) next.add(PROPOSAL_EXPIRED_TAG);
    if (next.size === tags.length && tags.every((tag) => next.has(tag))) continue;
    order.statusTags = [...next];
    order.statusTagsUpdatedAt = now.toISOString();
    changed = true;
  }
  return changed;
}

const WORKSPACE_ID = "primary";

/** One change of the CRM workspace with its revision checked; `change` runs again on fresh data when someone saved meanwhile. */
export async function updateWorkspace(change: (payload: Row) => boolean, label = "deposit-wait") {
  for (let attempt = 0; attempt < 4; attempt++) {
    const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: WORKSPACE_ID }, select: { payload: true, revision: true } });
    if (!workspace?.payload || typeof workspace.payload !== "object" || Array.isArray(workspace.payload)) return false;
    const payload = structuredClone(workspace.payload) as Row;
    if (!change(payload)) return false;
    const updated = await prisma.legacyWorkspace.updateMany({
      where: { workspace_id: WORKSPACE_ID, revision: workspace.revision },
      data: { payload: payload as Prisma.InputJsonValue, revision: { increment: 1 } },
    });
    if (updated.count === 1) return true;
  }
  console.error(`[${label}] CRM data kept changing; it waits for the next run`);
  return false;
}

function reminderDaysSent(events: Array<{ metadata: Prisma.JsonValue }>, approvedAt: Date) {
  return events
    .map((event) => (event.metadata && typeof event.metadata === "object" && !Array.isArray(event.metadata) ? (event.metadata as Row) : {}))
    .filter((meta) => String(meta.approved_at || "") === approvedAt.toISOString())
    .map((meta) => Number(meta.day))
    .filter((day) => Number.isFinite(day));
}

/**
 * The newest КП of each CRM project. A new version of a КП gets its own token and its own deal, so «newest» is
 * counted across every КП that shares the project, not only within one deal. An older version is never reminded or
 * annulled once a newer one exists, paid or not.
 */
export function latestProposalPerProject(list: Array<{ proposalId: string; legacyOrderId: string | null; createdAt: Date }>) {
  const latest = new Map<string, { proposalId: string; createdAt: Date }>();
  for (const item of list) {
    if (!item.legacyOrderId) continue;
    const current = latest.get(item.legacyOrderId);
    if (!current || item.createdAt.getTime() > current.createdAt.getTime()) latest.set(item.legacyOrderId, item);
  }
  return new Map([...latest].map(([orderId, item]) => [orderId, item.proposalId]));
}

export async function runDepositWaitCycle(now = new Date(), env: NodeJS.ProcessEnv = process.env) {
  const proposals = await prisma.proposal.findMany({
    where: {
      status: PROPOSAL_STATUSES.AGREEMENT_SIGNED,
      agreement: { status: AGREEMENT_STATUSES.SIGNED, signed_at: { not: null } },
      OR: [{ deposit: null }, { deposit: { status: { not: DEPOSIT_STATUSES.PAID } } }],
    },
    select: {
      proposal_id: true,
      proposal_code: true,
      created_at: true,
      title: true,
      access_token: true,
      expires_at: true,
      selected_total_amount: true,
      recipient_name: true,
      agreement: { select: { signed_at: true } },
      deposit: { select: { status: true, amount: true, payment_method: true } },
      client: { select: { name: true, email: true, phone: true } },
      deal: {
        select: {
          legacy_order_id: true,
          assigned_manager_id: true,
          // A newer КП for the same deal replaces this one: the old version is never reminded or annulled.
          // Options the client did not pick (status «superseded», Owner 2026-12-18) never replace the chosen one.
          proposals: {
            where: { status: { not: PROPOSAL_STATUSES.SUPERSEDED } },
            orderBy: { created_at: "desc" },
            take: 1,
            select: { proposal_id: true },
          },
        },
      },
      proposal_events: {
        where: { event_key: { in: ["deposit.reminder", "payment.checkout_created"] } },
        orderBy: { created_at: "desc" },
        take: 20,
        select: { event_key: true, metadata: true, created_at: true },
      },
    },
    take: 500,
  });

  const orderIds = [...new Set(proposals.map((proposal) => proposal.deal.legacy_order_id).filter((id): id is string => Boolean(id)))];
  const siblings = orderIds.length
    ? await prisma.proposal.findMany({
        where: { deal: { legacy_order_id: { in: orderIds } }, status: { not: PROPOSAL_STATUSES.SUPERSEDED } },
        select: { proposal_id: true, created_at: true, deal: { select: { legacy_order_id: true } } },
      })
    : [];
  const latestByOrder = latestProposalPerProject(
    siblings.map((item) => ({ proposalId: item.proposal_id, legacyOrderId: item.deal.legacy_order_id, createdAt: item.created_at })),
  );
  const workspace = orderIds.length
    ? await prisma.legacyWorkspace.findUnique({ where: { workspace_id: WORKSPACE_ID }, select: { payload: true } })
    : null;

  const banks = await prisma.bankConnection.findMany({
    where: { environment: (await getPlaidSettingsSummary()).environment },
    select: { institution_name: true, last_synced_at: true },
  });
  const bankStale = bankFeedIsStale(banks.map((bank) => ({ institution: bank.institution_name, lastSyncedAt: bank.last_synced_at })), now);
  const asked = projectsWithBankHint(workspace?.payload);
  const unchecked: Array<{ proposalId: string; orderId: string }> = [];

  const rows: DepositWaitRow[] = [];
  const byId = new Map<string, (typeof proposals)[number]>();
  for (const proposal of proposals) {
    const approvedAt = proposal.agreement?.signed_at;
    if (!approvedAt) continue;
    if (proposal.deal.proposals[0] && proposal.deal.proposals[0].proposal_id !== proposal.proposal_id) continue;
    const orderId = proposal.deal.legacy_order_id;
    if (orderId && latestByOrder.get(orderId) && latestByOrder.get(orderId) !== proposal.proposal_id) continue;
    byId.set(proposal.proposal_id, proposal);
    const zelleUnchecked = bankStale && proposal.deposit?.payment_method === "zelle";
    if (zelleUnchecked && orderId) unchecked.push({ proposalId: proposal.proposal_id, orderId });
    rows.push({
      moneyMayBeHere: zelleUnchecked || Boolean(orderId && asked.has(orderId)),
      proposalId: proposal.proposal_id,
      approvedAt,
      expiresAt: proposal.expires_at,
      depositStatus: proposal.deposit?.status ?? null,
      depositAmount: Number(proposal.deposit?.amount ?? 0),
      selectedTotal: Number(proposal.selected_total_amount),
      remindedDays: reminderDaysSent(proposal.proposal_events.filter((event) => event.event_key === "deposit.reminder"), approvedAt),
      lastCheckoutAt: proposal.proposal_events.find((event) => event.event_key === "payment.checkout_created")?.created_at ?? null,
      noDepositUpfront: legacyNoDepositUpfront(workspace?.payload, orderId, proposal.access_token),
    });
  }

  const actions = planDepositWait(rows, now, env);
  const expiredOrders = new Map<string, (typeof proposals)[number]>();
  const appUrl = getEnv().appUrl.replace(/\/$/, "");

  for (const action of actions) {
    const proposal = byId.get(action.proposalId);
    if (!proposal) continue;
    if (action.kind === "remind") {
      const approvedAt = proposal.agreement!.signed_at!;
      // The client asked to be called back later («Перезвонить», Owner 2026-12-26): this day's reminder is used up
      // without a message, so it never goes later in a burst.
      const pausedUntil = legacyCallbackPausedUntil(workspace?.payload, proposal.deal.legacy_order_id, now);
      if (pausedUntil) {
        await prisma.proposalEvent.create({
          data: {
            proposal_id: proposal.proposal_id,
            actor_type: "system",
            event_key: "deposit.reminder",
            message: `Deposit reminder, day ${action.day}: skipped, the client asked to be called back (until ${pausedUntil.toISOString()}).`,
            metadata: { day: action.day, approved_at: approvedAt.toISOString(), channels: [], skipped: "callback", paused_until: pausedUntil.toISOString() },
          },
        });
        continue;
      }
      const message = depositReminderMessage({
        clientName: proposalRecipientName(proposal),
        proposalCode: proposal.proposal_code,
        publicUrl: `${appUrl}/proposal/${proposal.access_token}`,
        daysLeft: action.daysLeft,
        expiresAt: action.expiresAt,
      });
      const sendAt = (await clientBroadcastSendAt(now)) ?? now;
      const legacyOrderId = proposal.deal.legacy_order_id ?? null;
      const meta = { proposalId: proposal.proposal_id, depositReminderDay: action.day };
      const channels: string[] = [];
      const email = proposal.client.email?.trim() ?? "";
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        await queueClientMessage({ channel: "email", to: email, subject: message.subject, body: message.body, kind: "deposit_reminder", legacyOrderId, meta }, sendAt, now);
        channels.push("email");
      }
      const phone = normalizePhoneE164(proposal.client.phone) ?? "";
      if (phone && getTwilioConfig().ready) {
        await queueClientMessage({ channel: "sms", to: phone, body: message.sms, kind: "deposit_reminder", legacyOrderId, meta }, sendAt, now);
        channels.push("sms");
      }
      await prisma.proposalEvent.create({
        data: {
          proposal_id: proposal.proposal_id,
          actor_type: "system",
          event_key: "deposit.reminder",
          message: channels.length
            ? `Deposit reminder, day ${action.day}: ${channels.join(" + ")}.`
            : `Deposit reminder, day ${action.day}: the client has no email or phone to write to.`,
          metadata: { day: action.day, approved_at: approvedAt.toISOString(), channels, send_at: sendAt.toISOString() },
        },
      });
      continue;
    }

    // Annul: only if the КП is still approved and unpaid at this moment.
    const expired = await prisma.$transaction(async (tx) => {
      const marked = await tx.proposal.updateMany({
        where: {
          proposal_id: proposal.proposal_id,
          status: PROPOSAL_STATUSES.AGREEMENT_SIGNED,
          OR: [{ deposit: null }, { deposit: { status: { not: DEPOSIT_STATUSES.PAID } } }],
        },
        data: { status: PROPOSAL_STATUSES.EXPIRED },
      });
      if (marked.count !== 1) return false;
      await tx.proposalEvent.create({
        data: {
          proposal_id: proposal.proposal_id,
          actor_type: "system",
          event_key: "proposal.expired",
          message: `Proposal annulled: the deposit was not paid within ${proposalValidityDays(env)} days of approval.`,
          metadata: { approved_at: proposal.agreement?.signed_at?.toISOString() ?? null },
        },
      });
      if (proposal.deal.assigned_manager_id) {
        await tx.notification.create({
          data: {
            recipient_user_id: proposal.deal.assigned_manager_id,
            entity_type: "proposal",
            entity_id: proposal.proposal_id,
            type_key: "proposal.expired",
            title: "КП аннулировано",
            message: `Клиент одобрил КП ${proposal.title}, но не внёс аванс за ${proposalValidityDays(env)} дн. Нужно новое КП.`,
          },
        });
      }
      return true;
    });
    if (expired && proposal.deal.legacy_order_id) expiredOrders.set(proposal.deal.legacy_order_id, proposal);
  }

  const expiredIds = new Set(actions.filter((action) => action.kind === "expire").map((action) => action.proposalId));
  const waiting = new Set(
    rows
      .filter((row) => !expiredIds.has(row.proposalId) && isWaitingForDeposit(row))
      .map((row) => byId.get(row.proposalId)?.deal.legacy_order_id ?? "")
      .filter(Boolean),
  );
  const validityDays = proposalValidityDays(env);
  await updateWorkspace((payload) => {
    let changed = applyDepositWaitTags(payload, { waiting, expired: new Set(expiredOrders.keys()) }, now);
    // Only a КП that would be reminded or annulled by now is worth the owner's attention.
    const overdue = unchecked.filter((item) => {
      const row = rows.find((entry) => entry.proposalId === item.proposalId);
      return row && planDepositWait([{ ...row, moneyMayBeHere: false }], now, env).length > 0;
    });
    if (overdue.length && addBankStaleNotice(payload, overdue, now)) changed = true;
    if (!expiredOrders.size) return changed;
    const orders = Array.isArray(payload.orders) ? (payload.orders as Row[]) : [];
    const team = (Array.isArray(payload.users) ? (payload.users as Row[]) : [])
      .filter((user) => user && user.active !== false && user.id)
      .map((user) => ({ id: String(user.id), role: String(user.role || "") }));
    if (!Array.isArray(payload.tasks)) payload.tasks = [];
    for (const [orderId, proposal] of expiredOrders) {
      const order = orders.find((item) => String(item?.id || "") === orderId);
      if (!order) continue;
      const task = expiredProposalTask({ order, team, proposalCode: proposal.proposal_code, validityDays, now });
      if (!task) continue;
      (payload.tasks as Row[]).push(task);
      order.timeline = Array.isArray(order.timeline) ? order.timeline : [];
      (order.timeline as Row[]).push({ at: now.toISOString(), key: "proposal_expired", by: null, note: `КП аннулировано: аванс не внесён за ${validityDays} дн.` });
      changed = true;
    }
    return changed;
  });

  return { checked: rows.length, reminders: actions.filter((action) => action.kind === "remind").length, expired: expiredOrders.size };
}

export function startDepositWaitScheduler() {
  const holder = globalThis as unknown as Record<string, unknown>;
  if (holder.__rolanproDepositWait) return;
  const run = () => runDepositWaitCycle().catch((error) => console.error("[deposit-wait] cycle failed", error instanceof Error ? error.message : error));
  holder.__rolanproDepositWait = setInterval(run, 60 * 60 * 1000);
  setTimeout(run, 2 * 60 * 1000).unref?.();
}
