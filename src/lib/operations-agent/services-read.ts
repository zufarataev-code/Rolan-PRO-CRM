import { bankOverview } from "@/features/bank/service";
import { getControlCenterSnapshot } from "@/features/owner/control-center";
import { prisma } from "@/lib/db";

/**
 * What the assistant of the gateway may read about the services RolanPRO works with.
 *
 * Owner, 2026-12-07 (call): «ко всем сервисам, которые мы привлекаем в работе проекта, у тебя должен быть
 * доступ — где OpenAI, где ключи, Twilio, карты BMO, Chase… я ехал в машине, а ты не могла получить доступ
 * к Zadarma». The keys of these services stay on the server; the assistant never sees a key or a password.
 * It reads what the CRM already holds through them: the list of services with their live status, calls,
 * client messages, bank accounts and operations. Nothing here writes, sends or pays.
 */

const text = (value: unknown, max = 160) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const digits = (value: unknown) => String(value ?? "").replace(/\D/g, "");

export function pageOf(args: Record<string, unknown>, fallback: number, max: number) {
  const limit = Number.isFinite(Number(args.limit)) ? Math.min(Math.max(Math.floor(Number(args.limit)), 1), max) : fallback;
  const offset = Number.isFinite(Number(args.offset)) ? Math.max(Math.floor(Number(args.offset)), 0) : 0;
  return { limit, offset };
}

export function sinceOf(value: unknown) {
  const raw = text(value, 40);
  if (!raw) return undefined;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** Every service of the project: what it is for, who owns the account, where it opens, is it working now. */
export async function listServices() {
  const snapshot = await getControlCenterSnapshot();
  const items = snapshot.services.map((service) => ({
    id: service.id,
    name: service.name,
    group: service.group,
    purpose: service.purpose,
    account_owner: service.owner,
    link: service.link ?? null,
    cost: service.cost ?? null,
    status: service.result.status,
    detail: service.result.detail,
  }));
  return { checked_at: snapshot.checkedAt.toISOString(), total: items.length, items };
}

/** Filters go to the database, so a client's call is found even when it is not among the latest hundred. */
export function callsWhere(args: Record<string, unknown>) {
  const query = text(args.phone ?? args.query, 40);
  const want = digits(query);
  const direction = text(args.direction, 20).toLowerCase();
  const since = sinceOf(args.since);
  return {
    ...(want.length >= 5 ? { phone_number: { endsWith: want.slice(-10) } } : want.length >= 2 ? { internal_number: want } : {}),
    ...(direction ? { direction: { startsWith: direction, mode: "insensitive" as const } } : {}),
    ...(since ? { updated_at: { gt: since } } : {}),
  };
}

/** The calls of the company telephony (Zadarma), newest first. */
export async function listCalls(args: Record<string, unknown>) {
  const where = callsWhere(args);
  const { limit, offset } = pageOf(args, 30, 100);
  const [total, rows] = await Promise.all([
    prisma.zadarmaCall.count({ where }),
    prisma.zadarmaCall.findMany({ where, orderBy: { started_at: "desc" }, omit: { transcript: true, analysis: true, raw_payload: true }, skip: offset, take: limit }),
  ]);
  const items = rows.map((row) => ({
    call_id: row.pbx_call_id,
    direction: row.direction,
    phone: row.phone_number,
    extension: row.internal_number,
    company_number: row.called_did,
    result: row.disposition,
    seconds: row.duration_seconds,
    recorded: row.is_recorded,
    started_at: row.started_at.toISOString(),
    reviewed: Boolean(row.analyzed_at),
  }));
  return { total, items };
}

export function messagesWhere(args: Record<string, unknown>) {
  const query = text(args.query, 80);
  const want = digits(query);
  const direction = text(args.direction, 10).toLowerCase();
  const since = sinceOf(args.since);
  const phone = want.length >= 5 && want.length === query.replace(/[\s()+\-.]/g, "").length ? want.slice(-10) : "";
  return {
    ...(direction ? { direction: { startsWith: direction, mode: "insensitive" as const } } : {}),
    ...(since ? { sent_at: { gt: since } } : {}),
    ...(query
      ? {
          OR: [
            ...(phone ? [{ from_number: { endsWith: phone } }, { to_number: { endsWith: phone } }] : []),
            { body: { contains: query, mode: "insensitive" as const } },
            { legacy_order_id: query },
            { legacy_client_id: query },
          ],
        }
      : {}),
  };
}

type MessageRow = {
  sent_at: Date;
  direction: string;
  from_number: string;
  to_number: string;
  status: string;
  error_code: string | null;
  body: string;
  legacy_order_id: string | null;
  legacy_client_id: string | null;
  raw_payload: unknown;
};

const channelOf = (payload: unknown) =>
  payload && typeof payload === "object" && !Array.isArray(payload) && (payload as Record<string, unknown>).channel === "whatsapp" ? "whatsapp" : "sms";

/** The channel lives inside the stored Twilio payload, so with a channel filter this many matching rows are scanned. */
const CHANNEL_SCAN = 3000;

/** SMS and WhatsApp with clients (Twilio), newest first. */
export async function listClientMessages(args: Record<string, unknown>) {
  const where = messagesWhere(args);
  const channel = text(args.channel, 12).toLowerCase();
  const { limit, offset } = pageOf(args, 30, 200);
  const select = { sent_at: true, direction: true, from_number: true, to_number: true, status: true, error_code: true, body: true, legacy_order_id: true, legacy_client_id: true, raw_payload: true };
  let total: number;
  let rows: MessageRow[];
  let scan_limit_reached = false;
  if (channel === "sms" || channel === "whatsapp") {
    const scanned = await prisma.twilioMessage.findMany({ where, orderBy: { sent_at: "desc" }, select, take: CHANNEL_SCAN });
    scan_limit_reached = scanned.length === CHANNEL_SCAN;
    const matching = scanned.filter((row) => channelOf(row.raw_payload) === channel);
    total = matching.length;
    rows = matching.slice(offset, offset + limit);
  } else {
    [total, rows] = await Promise.all([
      prisma.twilioMessage.count({ where }),
      prisma.twilioMessage.findMany({ where, orderBy: { sent_at: "desc" }, select, skip: offset, take: limit }),
    ]);
  }
  const items = rows.map((row) => ({
    at: row.sent_at.toISOString(),
    channel: channelOf(row.raw_payload),
    direction: row.direction,
    from: row.from_number,
    to: row.to_number,
    status: row.status,
    error_code: row.error_code,
    text: String(row.body ?? "").slice(0, 1000),
    crm_project_id: row.legacy_order_id,
    crm_client_id: row.legacy_client_id,
  }));
  return { total, items, ...(scan_limit_reached ? { scan_limit_reached } : {}) };
}

/** Bank accounts and cards connected to the CRM (BMO, Chase…): balances and operations. Read only. */
export async function bankSummary(args: Record<string, unknown>) {
  const { limit, offset } = pageOf(args, 50, 200);
  const direction = text(args.direction, 4).toLowerCase();
  const overview = await bankOverview({
    accountId: text(args.account_id, 80) || null,
    direction: direction === "in" || direction === "out" ? direction : null,
    month: text(args.month, 7) || null,
    limit,
    offset,
  });
  return {
    connections: overview.connections.map((connection) => ({ institution: connection.institution, status: connection.status, problem: connection.errorCode, last_synced_at: connection.lastSyncedAt })),
    accounts: overview.accounts.map((account) => ({
      account_id: account.accountId,
      institution: account.institution,
      name: account.name,
      last4: account.mask,
      type: account.type,
      balance: account.current,
      available: account.available,
      credit_limit: account.limit,
      currency: account.currency,
      updated_at: account.updatedAt,
    })),
    totals: overview.totals,
    to_review: overview.reviewCount,
    period: overview.period,
    has_more: overview.hasMore,
    items: overview.transactions.map((tx) => ({
      transaction_id: tx.transactionId,
      date: tx.date,
      account_id: tx.accountId,
      name: tx.name,
      merchant: tx.merchant,
      // Plaid's sign: a positive amount is money out, a negative one is money in.
      amount: tx.amount,
      money: tx.amount < 0 ? "in" : "out",
      pending: tx.pending,
      category: tx.category,
      note: tx.note,
      balance_after: tx.balanceAfter,
    })),
  };
}
