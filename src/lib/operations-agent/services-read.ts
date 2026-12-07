import { bankOverview } from "@/features/bank/service";
import { getControlCenterSnapshot } from "@/features/owner/control-center";
import { listSmsMessages } from "@/features/twilio/service";
import { listZadarmaCalls } from "@/features/zadarma/service";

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

/** A phone matches by its last digits, so +1 (805) 555-0100 finds 8055550100. */
export function phoneMatches(candidate: unknown, query: string) {
  const want = digits(query);
  if (want.length < 4) return false;
  return digits(candidate).endsWith(want.slice(-10));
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

type CallRow = Awaited<ReturnType<typeof listZadarmaCalls>>[number];

export function shapeCalls(rows: CallRow[], args: Record<string, unknown>) {
  const query = text(args.phone ?? args.query, 40);
  const direction = text(args.direction, 20).toLowerCase();
  const filtered = rows.filter(
    (row) =>
      (!query || phoneMatches(row.phone_number, query) || String(row.internal_number ?? "") === query) &&
      (!direction || String(row.direction).toLowerCase().startsWith(direction)),
  );
  const { limit, offset } = pageOf(args, 30, 100);
  const items = filtered.slice(offset, offset + limit).map((row) => ({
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
  return { total: filtered.length, items };
}

/** The latest calls of the company telephony (Zadarma), newest first. */
export async function listCalls(args: Record<string, unknown>) {
  return shapeCalls(await listZadarmaCalls(sinceOf(args.since)), args);
}

type MessageRow = Awaited<ReturnType<typeof listSmsMessages>>[number];

export function shapeMessages(rows: MessageRow[], args: Record<string, unknown>) {
  const query = text(args.query, 80).toLowerCase();
  const direction = text(args.direction, 10).toLowerCase();
  const channel = text(args.channel, 12).toLowerCase();
  const since = sinceOf(args.since);
  const filtered = rows.filter((row) => {
    if (direction && !String(row.direction).toLowerCase().startsWith(direction)) return false;
    if (channel && row.channel !== channel) return false;
    if (since && new Date(row.at) <= since) return false;
    if (!query) return true;
    return (
      String(row.body ?? "").toLowerCase().includes(query) ||
      phoneMatches(row.meta.from, query) ||
      phoneMatches(row.meta.to, query) ||
      String(row.orderId ?? "") === query ||
      String(row.clientId ?? "") === query
    );
  });
  const { limit, offset } = pageOf(args, 30, 200);
  const items = filtered.slice(offset, offset + limit).map((row) => ({
    at: row.at,
    channel: row.channel,
    direction: row.direction,
    from: row.meta.from,
    to: row.meta.to,
    status: row.status,
    problem: row.detail ?? null,
    text: String(row.body ?? "").slice(0, 1000),
    attachments: row.media.length,
    crm_project_id: row.orderId,
    crm_client_id: row.clientId,
  }));
  return { total: filtered.length, items };
}

/** SMS and WhatsApp with clients (Twilio), newest first. */
export async function listClientMessages(args: Record<string, unknown>) {
  return shapeMessages(await listSmsMessages(), args);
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
