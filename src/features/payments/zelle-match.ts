// Owner, 2026-12-26: «когда клиент оплачивает Zelle, нужно как-то это переплетать и менять статус… если по ссылке,
// то ок».
//
// Every half hour: load new operations from the connected banks, find the Zelle that pays a signed КП and record it
// on the project, the same way as the owner's «Записать оплату» does. The rules live in one place, beside «Приход из
// банка» in the working CRM (bankIncomePlan); this file only brings the data and saves the answer.
//
// - A client who pressed «Zelle» on the КП page has only said how he will pay. Nothing is counted until the bank
//   shows the money.
// - Only a full match is recorded without a person: signed КП, its exact deposit, sent by the client or the signer
//   (first and last name of the sender, not of the memo), one project. Anything less becomes a question to the owner on the project card.
import { ROLE_CODES } from "@/lib/auth/constants";
import { prisma } from "@/lib/db";
import { isIncomingZelle } from "@/features/bank/income-rows";
import { bankNeedsRefresh } from "@/features/bank/refresh";
import { bankIncomeToPost, getPlaidSettingsSummary, syncAllBankConnections, updateBankTransaction } from "@/features/bank/service";
import { runCrmEngine } from "@/features/crm-shell/engine";
import { applyWorkspaceChanges, type WorkspaceChange } from "@/features/payments/zelle-changes";
import { DEPOSIT_STATUSES, PROPOSAL_STATUSES } from "@/features/proposals/api";
import { latestProposalPerProject, updateWorkspace } from "@/features/proposals/deposit-wait";
import { getProposalById, markDepositPaid } from "@/features/proposals/service";
import { kickPushCycle } from "@/features/push/dispatcher";

const TIME_ZONE = "America/Los_Angeles";
/** A КП waits for its deposit five days; the rest is for a client who pays late. */
const LOOK_BACK_DAYS = 45;
const RUN_EVERY_MS = 30 * 60 * 1000;
/** Someone may have pressed «Обновить операции» just now: no need to load the banks again. */
const BANK_AGE_MS = 25 * 60 * 1000;

type Row = Record<string, unknown>;
type BankMatchAnswer = {
  error?: string;
  recorded: Array<{ transactionId: string; orderId: string; depositId: string; number: string; amount: number }>;
  settle: Array<{ depositId: string; orderId: string }>;
  asked: string[];
  changes: WorkspaceChange[];
  blocked: string[];
};

function dayInLosAngeles(date: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

/** Bank operations and deposits already on the projects. */
export function recordedOnProjects(payload: Row) {
  const transactions = new Set<string>();
  const deposits = new Set<string>();
  for (const order of Array.isArray(payload.orders) ? (payload.orders as Row[]) : []) {
    for (const pay of Array.isArray(order?.payments) ? (order.payments as Row[]) : []) {
      if (!pay?.bankTransactionId) continue;
      transactions.add(String(pay.bankTransactionId));
      if (pay.kpDepositId) deposits.add(String(pay.kpDepositId));
    }
  }
  return { transactions, deposits };
}

/** Is there a question on a card about money that is no longer among the bank's operations of these days? */
export function hasLostHint(payload: Row, transactionIds: ReadonlySet<string>, since: string) {
  return (Array.isArray(payload.orders) ? (payload.orders as Row[]) : []).some((order) => {
    const hint = order?.bankHint as Row | null | undefined;
    return Boolean(hint?.transactionId) && String(hint?.date) >= since && !transactionIds.has(String(hint?.transactionId));
  });
}

/** The newest КП of every project whose deposit is not paid. */
async function unpaidProposals() {
  const select = {
    proposal_id: true,
    status: true,
    created_at: true,
    agreement: { select: { status: true, signed_at: true, signer_name: true } },
    deposit: { select: { deposit_id: true, status: true, amount: true } },
    deal: { select: { legacy_order_id: true } },
  } as const;
  const found = await prisma.proposal.findMany({
    where: {
      // An annulled КП is here too: money that came late is a question to the owner, not silence.
      status: { in: [PROPOSAL_STATUSES.SENT, PROPOSAL_STATUSES.CLIENT_UPDATED, PROPOSAL_STATUSES.AGREEMENT_SIGNED, PROPOSAL_STATUSES.APPROVED, PROPOSAL_STATUSES.EXPIRED] },
      deposit: { status: { not: DEPOSIT_STATUSES.PAID }, amount: { gt: 0 } },
      deal: { legacy_order_id: { not: null } },
    },
    orderBy: { created_at: "desc" },
    select,
    take: 1000,
  });
  const orderIds = [...new Set(found.map((item) => item.deal.legacy_order_id).filter((id): id is string => Boolean(id)))];
  const siblings = orderIds.length
    ? await prisma.proposal.findMany({
        where: { deal: { legacy_order_id: { in: orderIds } }, status: { not: PROPOSAL_STATUSES.SUPERSEDED } },
        select: { proposal_id: true, created_at: true, deal: { select: { legacy_order_id: true } } },
      })
    : [];
  const latest = latestProposalPerProject(siblings.map((item) => ({ proposalId: item.proposal_id, legacyOrderId: item.deal.legacy_order_id, createdAt: item.created_at })));
  return found
    .filter((item) => latest.get(item.deal.legacy_order_id ?? "") === item.proposal_id)
    .map((item) => {
      const signed = item.status === PROPOSAL_STATUSES.AGREEMENT_SIGNED && item.agreement?.status === "signed" ? item.agreement.signed_at : null;
      return {
        orderId: String(item.deal.legacy_order_id),
        proposalId: item.proposal_id,
        depositId: item.deposit?.deposit_id ?? "",
        amount: Number(item.deposit?.amount ?? 0),
        signedOn: signed ? dayInLosAngeles(signed) : "",
        signer: item.agreement?.signer_name ?? "",
      };
    });
}

export async function runZelleMatch() {
  const income = (await bankIncomeToPost({ days: LOOK_BACK_DAYS })).transactions.filter((row) => !row.pending && isIncomingZelle(row.name));
  const bankIds = new Set(income.map((row) => row.transactionId));
  // One day less than was loaded: an operation at the very edge must not look removed.
  const since = dayInLosAngeles(new Date(Date.now() - (LOOK_BACK_DAYS - 1) * 24 * 60 * 60 * 1000));
  const owners = await prisma.user.findMany({
    where: { is_active: true, user_accesses: { some: { is_active: true, role: { code: ROLE_CODES.OWNER, is_active: true } } } },
    orderBy: { created_at: "asc" },
    select: { user_id: true, legacy_user_ids: true },
  });
  const owner = owners.find((user) => user.legacy_user_ids.length);
  if (!owner) return { recorded: 0, asked: 0 };
  const session = { user: { user_id: owner.user_id }, roles: [ROLE_CODES.OWNER] };

  const unpaid = await unpaidProposals();
  // The full КП is needed only where the money may be recorded at once.
  const proposals = await Promise.all(unpaid.map(async (item) => ({
    ...item,
    server: item.signedOn && income.some((row) => Math.abs(row.amount - item.amount) <= 0.01) ? await getProposalById(session, item.proposalId) : null,
  })));

  const answers: BankMatchAnswer[] = [];
  const saved = await updateWorkspace((payload) => {
    answers.length = 0;
    const known = recordedOnProjects(payload);
    const fresh = income.filter((row) => !known.transactions.has(row.transactionId));
    if (!fresh.length && !unpaid.some((item) => known.deposits.has(item.depositId)) && !hasLostHint(payload, bankIds, since)) return false;
    const answer = runCrmEngine<BankMatchAnswer>(
      payload,
      { legacyUserIds: owner.legacy_user_ids, role: "owner", timeZone: TIME_ZONE },
      { model: "bankMatch", transactions: fresh, proposals, since },
    );
    if (answer.error) {
      console.error("[zelle] the CRM did not answer:", answer.error);
      return false;
    }
    if (answer.changes.length && (answer.blocked.length || !applyWorkspaceChanges(payload, answer.changes))) {
      console.error("[zelle] nothing recorded, the change does not fit:", answer.blocked.join(", ") || "stored picture");
      return false;
    }
    answers.push(answer);
    return answer.changes.length > 0;
  }, "zelle");
  const answer = answers[0];
  if (!answer) return { recorded: 0, asked: 0 };

  // The project is written first: if the server stops here, the next run finds the payment there and only finishes.
  const recorded = saved ? answer.recorded : [];
  for (const depositId of new Set([...(saved || !answer.changes.length ? answer.settle : []), ...recorded].map((item) => item.depositId))) {
    const paid = await markDepositPaid(session, depositId);
    if (!paid || typeof paid === "string") console.error("[zelle] the КП did not take the deposit:", paid ?? "not found");
  }
  for (const item of recorded) {
    await updateBankTransaction(item.transactionId, { category_code: "CLIENT_PAYMENT", note: `Оплата проекта ${item.number || item.orderId}` }, owner.user_id)
      .catch((error) => console.error("[zelle] the bank operation was not marked", error instanceof Error ? error.message : error));
  }
  if (saved) kickPushCycle();
  return { recorded: recorded.length, asked: saved ? answer.asked.length : 0 };
}

/** Loads the banks when their data is older than the last run, then matches. Without a connected bank it does nothing. */
export async function runZelleCycle(now = Date.now()) {
  const settings = await getPlaidSettingsSummary();
  if (!settings.configured) return { recorded: 0, asked: 0 };
  const connections = await prisma.bankConnection.findMany({ where: { environment: settings.environment }, select: { status: true, last_synced_at: true } });
  if (!connections.length) return { recorded: 0, asked: 0 };
  if (bankNeedsRefresh(connections.map((item) => ({ status: item.status, lastSyncedAt: item.last_synced_at?.toISOString() ?? null })), now, BANK_AGE_MS)) {
    await syncAllBankConnections();
  }
  return runZelleMatch();
}

export function startZelleMatchScheduler() {
  const holder = globalThis as unknown as Record<string, unknown>;
  if (holder.__rolanproZelleMatch) return;
  let running = false;
  const run = () => {
    if (running) return;
    running = true;
    runZelleCycle()
      .catch((error) => console.error("[zelle] cycle failed", error instanceof Error ? error.message : error))
      .finally(() => { running = false; });
  };
  holder.__rolanproZelleMatch = setInterval(run, RUN_EVERY_MS);
  setTimeout(run, 4 * 60 * 1000).unref?.();
}
