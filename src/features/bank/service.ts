import { prisma } from "@/lib/db";

import {
  BANK_CATEGORIES,
  BANK_CATEGORY_CODES,
  categorizationText,
  categorizeTransaction,
  moneyDirection,
  rulePatternFor,
  type CategoryRule,
} from "./categories";
import { decryptBankSecret, encryptBankSecret } from "./crypto";
import { dayRange, monthRange, runningBalances } from "./chronology";
import { BANK_OAUTH_NOT_REGISTERED } from "./oauth";
import {
  createPlaidClient,
  PlaidApiError,
  type PlaidClient,
  type PlaidEnvironment,
  type PlaidTransaction,
} from "./plaid";
import { uniqueAccountIds } from "./unique-accounts";
import { advertisingBankReport, explicitOverdraft } from "@/features/advertising-delivery/report";

/**
 * Bank and card feeds (Owner, 2026-10-02). The owner enters the Plaid keys,
 * connects each bank once through Plaid Link (login happens on the bank's
 * page), and the CRM pulls balances and operations, sorts them by rules and
 * leaves the unclear ones in «Разобрать».
 */

export type BankEnvironment = PlaidEnvironment;

function asEnvironment(value: unknown): BankEnvironment {
  return value === "production" ? "production" : "sandbox";
}

export async function getPlaidSettingsSummary() {
  const settings = await prisma.plaidSettings.findUnique({ where: { settings_id: "primary" } });
  return {
    configured: Boolean(settings),
    environment: asEnvironment(settings?.environment),
    clientIdHint: settings ? `…${settings.client_id.slice(-4)}` : null,
  };
}

export async function savePlaidSettings(input: { clientId?: string; secret?: string; environment?: string }, userId: string) {
  const clientId = String(input.clientId ?? "").trim();
  const secret = String(input.secret ?? "").trim();
  const environment = asEnvironment(input.environment);
  if (!/^[A-Za-z0-9]{10,120}$/.test(clientId)) throw new Error("Проверьте client_id из Plaid.");
  const existing = await prisma.plaidSettings.findUnique({ where: { settings_id: "primary" } });
  if (!secret && !existing) throw new Error("Вставьте secret из Plaid.");
  if (secret && !/^[A-Za-z0-9]{10,120}$/.test(secret)) throw new Error("Проверьте secret из Plaid.");
  await prisma.plaidSettings.upsert({
    where: { settings_id: "primary" },
    create: { settings_id: "primary", client_id: clientId, secret_encrypted: encryptBankSecret(secret), environment, updated_by: userId },
    update: {
      client_id: clientId,
      environment,
      updated_by: userId,
      ...(secret ? { secret_encrypted: encryptBankSecret(secret) } : {}),
    },
  });
  return getPlaidSettingsSummary();
}

export async function plaidClientFromSettings(fetchImpl?: typeof fetch): Promise<{ client: PlaidClient; environment: BankEnvironment }> {
  const settings = await prisma.plaidSettings.findUnique({ where: { settings_id: "primary" } });
  if (!settings) throw new Error("Сначала сохраните ключи Plaid.");
  const environment = asEnvironment(settings.environment);
  return {
    client: createPlaidClient({ clientId: settings.client_id, secret: decryptBankSecret(settings.secret_encrypted), environment }, fetchImpl),
    environment,
  };
}

/** Link token for a new bank, or for re-login of an existing connection (update mode). */
export async function createBankLinkToken(userId: string, connectionId?: string | null, redirectUri?: string | null) {
  const { client, environment } = await plaidClientFromSettings();
  let accessToken: string | undefined;
  if (connectionId) {
    const connection = await prisma.bankConnection.findUnique({ where: { connection_id: connectionId } });
    if (!connection) throw new Error("Подключение не найдено.");
    if (connection.environment !== environment) throw new Error("Это подключение создано в другом режиме Plaid.");
    accessToken = decryptBankSecret(connection.access_token_encrypted);
  }
  if (redirectUri) {
    try {
      const result = await client.createLinkToken({ userId, accessToken, redirectUri });
      return { linkToken: result.link_token, redirectUri, warning: null };
    } catch (error) {
      // The address is not registered in the Plaid Dashboard yet: banks without
      // OAuth still connect; the owner sees what to add for the others.
      if (!(error instanceof PlaidApiError && /redirect/i.test(`${error.code} ${error.message}`))) throw error;
    }
  }
  const result = await client.createLinkToken({ userId, accessToken });
  return { linkToken: result.link_token, redirectUri: null, warning: redirectUri ? `${BANK_OAUTH_NOT_REGISTERED} Адрес: ${redirectUri}` : null };
}

async function loadRules(): Promise<CategoryRule[]> {
  return prisma.bankCategoryRule.findMany({ select: { rule_id: true, pattern: true, direction: true, category_code: true } });
}

/** Pulls every page of /transactions/sync; restarts from the original cursor if Plaid reports a mutation mid-pagination. */
export async function collectTransactionChanges(client: PlaidClient, accessToken: string, cursor: string | null) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const added: PlaidTransaction[] = [];
    const modified: PlaidTransaction[] = [];
    const removed: string[] = [];
    let next = cursor;
    try {
      for (let page = 0; page < 200; page += 1) {
        const result = await client.syncTransactions(accessToken, next);
        added.push(...result.added);
        modified.push(...result.modified);
        removed.push(...result.removed.map((item) => item.transaction_id));
        next = result.next_cursor;
        if (!result.has_more) return { added, modified, removed, cursor: next };
      }
      return { added, modified, removed, cursor: next };
    } catch (error) {
      if (error instanceof PlaidApiError && error.code === "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION") continue;
      throw error;
    }
  }
  throw new Error("Plaid продолжает менять операции во время загрузки — попробуйте обновить позже.");
}

function toDate(value: string | null | undefined) {
  return value ? new Date(`${value}T00:00:00Z`) : null;
}

async function refreshAccounts(client: PlaidClient, connectionId: string, accessToken: string) {
  const { accounts } = await client.getAccounts(accessToken);
  const now = new Date();
  for (const account of accounts) {
    const balances = {
      name: account.name.slice(0, 160),
      official_name: account.official_name?.slice(0, 200) ?? null,
      mask: account.mask ?? null,
      type: account.type,
      subtype: account.subtype ?? null,
      current_balance: account.balances.current ?? null,
      available_balance: account.balances.available ?? null,
      credit_limit: account.balances.limit ?? null,
      iso_currency: account.balances.iso_currency_code ?? null,
      balance_updated_at: now,
    };
    await prisma.bankAccount.upsert({
      where: { plaid_account_id: account.account_id },
      create: { connection_id: connectionId, plaid_account_id: account.account_id, ...balances },
      update: balances,
    });
  }
}

/** Downloads new operations and balances for one bank connection. */
export async function syncBankConnection(connectionId: string, clientOverride?: PlaidClient) {
  const connection = await prisma.bankConnection.findUnique({ where: { connection_id: connectionId } });
  if (!connection) throw new Error("Подключение не найдено.");
  const client = clientOverride ?? (await plaidClientFromSettings()).client;
  const accessToken = decryptBankSecret(connection.access_token_encrypted);
  try {
    await refreshAccounts(client, connectionId, accessToken);
    const changes = await collectTransactionChanges(client, accessToken, connection.transactions_cursor);
    const accounts = await prisma.bankAccount.findMany({ where: { connection_id: connectionId }, select: { account_id: true, plaid_account_id: true } });
    const accountByPlaidId = new Map(accounts.map((account) => [account.plaid_account_id, account.account_id]));
    const rules = await loadRules();

    for (const tx of [...changes.added, ...changes.modified]) {
      const accountId = accountByPlaidId.get(tx.account_id);
      if (!accountId) continue;
      const fields = {
        account_id: accountId,
        date: toDate(tx.date) ?? new Date(),
        authorized_date: toDate(tx.authorized_date),
        name: (tx.name || "—").slice(0, 300),
        merchant_name: tx.merchant_name?.slice(0, 200) ?? null,
        amount: tx.amount,
        iso_currency: tx.iso_currency_code ?? null,
        pending: Boolean(tx.pending),
        plaid_category: tx.personal_finance_category?.primary ?? null,
        plaid_category_detail: tx.personal_finance_category?.detailed ?? null,
        removed_at: null,
      };
      const existing = await prisma.bankTransaction.findUnique({
        where: { plaid_transaction_id: tx.transaction_id },
        select: { review_status: true },
      });
      // The owner's own choice is never overwritten by a later sync.
      const category = existing?.review_status === "confirmed"
        ? {}
        : categorizeTransaction({ ...fields, amount: tx.amount }, rules);
      await prisma.bankTransaction.upsert({
        where: { plaid_transaction_id: tx.transaction_id },
        create: { plaid_transaction_id: tx.transaction_id, ...fields, ...category },
        update: { ...fields, ...category },
      });
    }
    if (changes.removed.length) {
      await prisma.bankTransaction.updateMany({
        where: { plaid_transaction_id: { in: changes.removed } },
        data: { removed_at: new Date() },
      });
    }
    await prisma.bankConnection.update({
      where: { connection_id: connectionId },
      data: { transactions_cursor: changes.cursor, last_synced_at: new Date(), status: "active", error_code: null },
    });
    return { added: changes.added.length, modified: changes.modified.length, removed: changes.removed.length };
  } catch (error) {
    if (error instanceof PlaidApiError) {
      await prisma.bankConnection.update({
        where: { connection_id: connectionId },
        data: { status: error.code === "ITEM_LOGIN_REQUIRED" ? "login_required" : "error", error_code: error.code.slice(0, 80) },
      });
    }
    throw error;
  }
}

export async function syncAllBankConnections() {
  const { client, environment } = await plaidClientFromSettings();
  const connections = await prisma.bankConnection.findMany({ where: { environment }, select: { connection_id: true, institution_name: true } });
  const results = [];
  for (const connection of connections) {
    try {
      results.push({ connectionId: connection.connection_id, ok: true, ...(await syncBankConnection(connection.connection_id, client)) });
    } catch (error) {
      results.push({ connectionId: connection.connection_id, ok: false, message: error instanceof Error ? error.message : "Ошибка загрузки" });
    }
  }
  return results;
}

/** After Plaid Link: keeps the bank login (encrypted), its accounts, and loads operations. */
export async function connectBank(publicToken: string, userId: string) {
  if (!/^public-[a-z]+-[A-Za-z0-9-]+$/.test(publicToken)) throw new Error("Неверный ответ Plaid Link.");
  const { client, environment } = await plaidClientFromSettings();
  const exchanged = await client.exchangePublicToken(publicToken);
  const { item } = await client.getAccounts(exchanged.access_token);
  const institutionName = item.institution_id
    ? await client.getInstitutionName(item.institution_id).catch(() => null)
    : null;
  const connection = await prisma.bankConnection.upsert({
    where: { plaid_item_id: exchanged.item_id },
    create: {
      plaid_item_id: exchanged.item_id,
      environment,
      institution_id: item.institution_id ?? null,
      institution_name: institutionName,
      access_token_encrypted: encryptBankSecret(exchanged.access_token),
      created_by: userId,
    },
    update: {
      access_token_encrypted: encryptBankSecret(exchanged.access_token),
      status: "active",
      error_code: null,
      institution_name: institutionName ?? undefined,
    },
  });
  const sync = await syncBankConnection(connection.connection_id, client);
  return { connectionId: connection.connection_id, institutionName, ...sync };
}

export type BankOverviewOptions = {
  reviewOnly?: boolean;
  limit?: number;
  offset?: number;
  /** One account's chronology (BMO, Chase…): adds the balance after each operation. */
  accountId?: string | null;
  /** Money in or money out only. */
  direction?: "in" | "out" | null;
  /** `YYYY-MM`: one month, with «Пришло / Ушло» for it. */
  month?: string | null;
  /** `YYYY-MM-DD` days of the period filter: from (included) to (not included). Wins over `month`. */
  from?: string | null;
  to?: string | null;
};

/** The connected banks with each real account in them once: a bank connected twice does not double the money. */
async function countedConnections(environment: string) {
  const all = await prisma.bankConnection.findMany({
    where: { environment },
    include: { accounts: { orderBy: { name: "asc" } } },
    orderBy: { created_at: "asc" },
  });
  const counted = uniqueAccountIds(all.flatMap((connection) => connection.accounts.map((account) => ({
    accountId: account.account_id,
    institutionId: connection.institution_id,
    institution: connection.institution_name,
    mask: account.mask,
    type: account.type,
    subtype: account.subtype,
    name: account.name,
    status: connection.status,
    updatedAt: account.balance_updated_at,
    connectedAt: connection.created_at,
  }))));
  return all.map((connection) => {
    const accounts = connection.accounts.filter((account) => counted.has(account.account_id));
    return { ...connection, accounts, repeated: connection.accounts.length > 0 && accounts.length === 0 };
  });
}

const cents = (value: number) => Math.round(value * 100) / 100;

function accountTotals(accounts: Array<{ type: string | null; current: number | null }>) {
  const sum = (type: string) => cents(accounts.filter((account) => account.type === type).reduce((total, account) => total + (account.current ?? 0), 0));
  return { cash: sum("depository"), cardDebt: sum("credit") };
}

/**
 * The bank's part of the one money calculation (screens «Главная» and «Деньги»): what is on the accounts now and
 * what really left them in the period, by category. A transfer between own accounts and a card payment are not
 * spending, so they stay out. Days are `YYYY-MM-DD`: `from` is included, `to` is not.
 */
export async function bankMoney(from?: string | null, to?: string | null) {
  const settings = await getPlaidSettingsSummary();
  const connections = await countedConnections(settings.environment);
  const accounts = connections.flatMap((connection) => connection.accounts.map((account) => ({
    accountId: account.account_id,
    institution: connection.institution_name ?? "Банк",
    name: account.name,
    mask: account.mask,
    type: account.type,
    current: account.current_balance === null ? null : Number(account.current_balance),
    needsLogin: connection.status === "login_required",
    balanceUpdatedAt: account.balance_updated_at?.toISOString() ?? null,
  })));
  const synced = connections.map((connection) => connection.last_synced_at?.getTime() ?? 0).filter((at) => at > 0);
  const range = dayRange(from, to);
  const moved = range && accounts.length
    ? await prisma.bankTransaction.findMany({
      where: { account_id: { in: accounts.map((account) => account.accountId) }, removed_at: null, amount: { gt: 0 }, date: { gte: range.gte, lt: range.lt } },
      select: { amount: true, category_code: true, date: true, pending: true, name: true, merchant_name: true, account_id: true },
    })
    : [];
  // The bank gives only a part of the past: a period before this day is not «nothing was spent».
  const first = accounts.length
    ? await prisma.bankTransaction.findFirst({ where: { account_id: { in: accounts.map((account) => account.accountId) }, removed_at: null }, orderBy: { date: "asc" }, select: { date: true } })
    : null;
  const groups = new Map<string, { code: string; label: string; total: number; count: number }>();
  const advertisingByDay: Record<string, number> = {};
  for (const row of moved) {
    // A raw overdraft charge is not the advertising purchase it mentions.
    // Classify it only in the reporting projection; the persisted bank row is untouched.
    const reportCode = explicitOverdraft(row.name) ? "BANK_FEES" : row.category_code;
    const category = BANK_CATEGORIES.find((item) => item.code === reportCode) ?? null;
    if (category?.kind === "transfer") continue;
    const code = category?.code ?? "UNSORTED";
    const group = groups.get(code) ?? { code, label: category?.label ?? "Не разобрано", total: 0, count: 0 };
    group.total = cents(group.total + Number(row.amount));
    group.count += 1;
    groups.set(code, group);
    if (code === "ADVERTISING" && !row.pending && !explicitOverdraft(row.name)) {
      const day = row.date.toISOString().slice(0, 10);
      advertisingByDay[day] = cents((advertisingByDay[day] ?? 0) + Number(row.amount));
    }
  }
  const spent = [...groups.values()].sort((a, b) => b.total - a.total);
  return {
    connected: accounts.length > 0,
    test: settings.environment === "sandbox",
    ...accountTotals(accounts),
    accounts,
    syncedAt: synced.length ? new Date(Math.max(...synced)).toISOString() : null,
    since: first ? first.date.toISOString().slice(0, 10) : null,
    spent,
    advertisingByDay,
    advertisingChannels: range ? advertisingBankReport(moved, accounts) : null,
    spentTotal: cents(spent.reduce((sum, row) => sum + row.total, 0)),
  };
}

export async function bankOverview(options: BankOverviewOptions = {}) {
  const settings = await getPlaidSettingsSummary();
  const connections = await countedConnections(settings.environment);
  const accountIds = connections.flatMap((connection) => connection.accounts.map((account) => account.account_id));
  const baseWhere = { account_id: { in: accountIds }, removed_at: null };
  // The chronology filters: one account, one direction, one month. An unknown account shows nothing.
  const account = options.accountId
    ? connections.flatMap((connection) => connection.accounts).find((item) => item.account_id === options.accountId) ?? null
    : null;
  const days = dayRange(options.from, options.to);
  const range = days ?? monthRange(options.month);
  const filterWhere = {
    account_id: options.accountId ? { in: account ? [account.account_id] : [] } : { in: accountIds },
    removed_at: null,
    ...(options.direction === "in" ? { amount: { lt: 0 } } : options.direction === "out" ? { amount: { gte: 0 } } : {}),
    ...(range ? { date: { gte: range.gte, lt: range.lt } } : {}),
  };
  const order = [{ date: "desc" as const }, { created_at: "desc" as const }, { transaction_id: "asc" as const }];
  // One page of operations; the «Разобрать» tab asks for unreviewed ones only, so none is out of reach.
  const limit = Math.min(Math.max(Math.floor(options.limit ?? 200), 1), 1000);
  const [page, reviewCount, incomingSum, outgoingSum, accountRows] = await Promise.all([
    prisma.bankTransaction.findMany({
      where: { ...filterWhere, ...(options.reviewOnly ? { review_status: "needs_review" } : {}) },
      orderBy: order,
      skip: Math.max(Math.floor(options.offset ?? 0), 0),
      take: limit + 1,
    }),
    prisma.bankTransaction.count({ where: { ...baseWhere, review_status: "needs_review" } }),
    prisma.bankTransaction.aggregate({ where: { ...filterWhere, AND: [{ amount: { lt: 0 } }] }, _sum: { amount: true }, _count: true }),
    prisma.bankTransaction.aggregate({ where: { ...filterWhere, AND: [{ amount: { gte: 0 } }] }, _sum: { amount: true }, _count: true }),
    // The balance after each operation needs every operation of that account, newest first.
    account
      ? prisma.bankTransaction.findMany({
        where: { account_id: account.account_id, removed_at: null },
        orderBy: order,
        select: { transaction_id: true, amount: true, pending: true },
      })
      : Promise.resolve([]),
  ]);
  const transactions = page.slice(0, limit);
  const balanceAfter = account
    ? runningBalances(
      accountRows.map((row) => ({ id: row.transaction_id, amount: Number(row.amount), pending: row.pending })),
      account.current_balance === null ? null : Number(account.current_balance),
      account.type,
    )
    : new Map<string, number>();

  const accounts = connections.flatMap((connection) => connection.accounts.map((account) => ({
    accountId: account.account_id,
    connectionId: connection.connection_id,
    institution: connection.institution_name ?? "Банк",
    name: account.name,
    mask: account.mask,
    type: account.type,
    subtype: account.subtype,
    current: account.current_balance === null ? null : Number(account.current_balance),
    available: account.available_balance === null ? null : Number(account.available_balance),
    limit: account.credit_limit === null ? null : Number(account.credit_limit),
    currency: account.iso_currency ?? "USD",
    updatedAt: account.balance_updated_at?.toISOString() ?? null,
  })));
  return {
    settings,
    connections: connections.map((connection) => ({
      connectionId: connection.connection_id,
      institution: connection.institution_name ?? "Банк",
      status: connection.status,
      /** Every account of this connection is already counted from another connection of the same bank. */
      repeated: connection.repeated,
      errorCode: connection.error_code,
      lastSyncedAt: connection.last_synced_at?.toISOString() ?? null,
    })),
    accounts,
    totals: accountTotals(accounts),
    reviewCount,
    hasMore: page.length > limit,
    // «Пришло / Ушло» for the chosen account, direction and month (all pages, not only this one).
    period: {
      accountId: account?.account_id ?? null,
      month: range && !days ? String(options.month) : null,
      from: days ? String(options.from) : null,
      to: days ? String(options.to) : null,
      direction: options.direction ?? null,
      incoming: Math.round(Math.abs(Number(incomingSum._sum.amount ?? 0)) * 100) / 100,
      incomingCount: incomingSum._count,
      outgoing: Math.round(Number(outgoingSum._sum.amount ?? 0) * 100) / 100,
      outgoingCount: outgoingSum._count,
    },
    categories: BANK_CATEGORIES,
    transactions: transactions.map((tx) => ({
      transactionId: tx.transaction_id,
      accountId: tx.account_id,
      date: tx.date.toISOString().slice(0, 10),
      name: tx.name,
      merchant: tx.merchant_name,
      amount: Number(tx.amount),
      pending: tx.pending,
      category: tx.category_code,
      reviewStatus: tx.review_status,
      note: tx.note,
      balanceAfter: balanceAfter.get(tx.transaction_id) ?? null,
    })),
  };
}

/**
 * The owner sets a category. With «Запомнить» the merchant/description becomes
 * a rule for that direction of money (in / out), and every other unreviewed
 * operation with the same text and direction follows it.
 */
export async function updateBankTransaction(
  transactionId: string,
  input: { category_code?: string; remember?: boolean; note?: string | null },
  userId: string,
) {
  const tx = await prisma.bankTransaction.findUnique({ where: { transaction_id: transactionId } });
  if (!tx) throw new Error("Операция не найдена.");
  const category = String(input.category_code ?? tx.category_code ?? "");
  if (!BANK_CATEGORY_CODES.has(category)) throw new Error("Неизвестная категория.");

  let ruleId: string | null = tx.rule_id;
  let applied = 0;
  if (input.remember) {
    const pattern = rulePatternFor(tx);
    const direction = moneyDirection(Number(tx.amount));
    if (pattern.length >= 3) {
      const rule = await prisma.bankCategoryRule.upsert({
        where: { pattern_direction: { pattern, direction } },
        create: { pattern, direction, category_code: category, created_by: userId },
        update: { category_code: category },
      });
      ruleId = rule.rule_id;
      const candidates = await prisma.bankTransaction.findMany({
        where: {
          review_status: "needs_review",
          removed_at: null,
          transaction_id: { not: transactionId },
          amount: direction === "in" ? { lt: 0 } : { gte: 0 },
        },
        select: { transaction_id: true, name: true, merchant_name: true },
      });
      const matching = candidates.filter((candidate) => categorizationText(candidate).includes(pattern)).map((candidate) => candidate.transaction_id);
      if (matching.length) {
        applied = (await prisma.bankTransaction.updateMany({
          where: { transaction_id: { in: matching } },
          data: { category_code: category, review_status: "auto", rule_id: rule.rule_id },
        })).count;
      }
    }
  }
  await prisma.bankTransaction.update({
    where: { transaction_id: transactionId },
    data: {
      category_code: category,
      review_status: "confirmed",
      rule_id: ruleId,
      ...(input.note !== undefined ? { note: input.note ? String(input.note).slice(0, 2000) : null } : {}),
    },
  });
  return { transactionId, category, appliedToOthers: applied };
}

/**
 * Money that came into the bank and may be a client's payment (Owner, 2026-12-04:
 * «сделать приход в CRM»). The working CRM matches each one to a project and,
 * on the owner's press, records it as that project's payment — the project stays
 * the one place client money is counted. Stripe payouts are left out (card
 * payments are already on the project), so are transfers between own accounts
 * and money the owner already said is not a client's («Прочий доход», checked).
 */
export async function bankIncomeToPost(options: { days?: number } = {}) {
  const settings = await getPlaidSettingsSummary();
  const connections = await prisma.bankConnection.findMany({
    where: { environment: settings.environment },
    include: { accounts: true },
  });
  const accounts = connections.flatMap((connection) => connection.accounts.map((account) => ({
    accountId: account.account_id,
    institution: connection.institution_name ?? "Банк",
    name: account.name,
    mask: account.mask,
  })));
  const days = Math.min(Math.max(Math.floor(options.days ?? 180), 1), 730);
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const rows = await prisma.bankTransaction.findMany({
    where: {
      account_id: { in: accounts.map((account) => account.accountId) },
      removed_at: null,
      amount: { lt: 0 },
      date: { gte: since },
      OR: [
        { category_code: null },
        { category_code: "CLIENT_PAYMENT" },
        { category_code: "OTHER_INCOME", review_status: { not: "confirmed" } },
      ],
    },
    orderBy: [{ date: "desc" }, { created_at: "desc" }],
    take: 500,
  });
  const byId = new Map(accounts.map((account) => [account.accountId, account]));
  return {
    transactions: rows.map((tx) => {
      const account = byId.get(tx.account_id);
      return {
        transactionId: tx.transaction_id,
        date: tx.date.toISOString().slice(0, 10),
        amount: Math.round(Math.abs(Number(tx.amount)) * 100) / 100,
        name: tx.merchant_name || tx.name,
        pending: tx.pending,
        category: tx.category_code,
        reviewStatus: tx.review_status,
        note: tx.note,
        institution: account?.institution ?? "Банк",
        accountName: account?.name ?? "",
        mask: account?.mask ?? null,
      };
    }),
  };
}
