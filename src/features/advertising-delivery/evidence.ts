/** Owner-reviewed official daily delivery exports. No bank debits, budgets or ledger postings. */
export const AD_DELIVERY_WORKSPACE = "advertising-delivery-evidence";
export const DELIVERY_CONFIRMATION = "VERIFY_ALL_ACCOUNTS_AND_DAYS_USD_LA";
const MAX_DAYS = 366;
const MAX_ACCOUNTS = 20;
const MAX_SAVED_DAYS = 3660;
const maxCents = 100_000_000;
type Platform = "google" | "meta";
export type DeliveryAccount = { platform: Platform; accountId: string; cents: number; sourceRef: string };
export type DeliveryDay = { date: string; accounts: DeliveryAccount[] };
export type VerifiedDeliveryDay = DeliveryDay & { reviewedAt: string; reviewedBy: string };
export type GoogleObservation = { customer_id: string; currency: string; segments_date: Date; cost_amount: unknown };
export type DeliveryScope = { start: string; end: string };
export type DeliveryAmounts = { google: number; meta: number; total: number };
type Row = Record<string, unknown>;
const object = (value: unknown): value is Row => !!value && typeof value === "object" && !Array.isArray(value);
export const isDay = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s + "T00:00:00Z")) && new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s;
const dayAdd = (s: string, n: number) => new Date(Date.parse(s + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
export function deliveryDates(range: DeliveryScope): string[] {
  if (!isDay(range.start) || !isDay(range.end) || range.start >= range.end) return [];
  const count = (Date.parse(range.end + "T00:00:00Z") - Date.parse(range.start + "T00:00:00Z")) / 86400000;
  return count <= MAX_DAYS ? Array.from({ length: count }, (_, i) => dayAdd(range.start, i)) : [];
}
const accountKey = (a: Pick<DeliveryAccount, "platform" | "accountId">) => a.platform + "|" + a.accountId;
const normalizedId = (s: unknown, platform: Platform): string | null => {
  if (typeof s !== "string") return null;
  const id = platform === "google" ? s.replace(/-/g, "") : s.replace(/^act_/, "");
  return /^\d{5,24}$/.test(id) ? id : null;
};
const isCents = (s: unknown): s is number => typeof s === "number" && Number.isSafeInteger(s) && s >= 0 && s <= maxCents;
const sourceRef = (s: unknown): s is string => typeof s === "string" && s.trim().length > 0 && s.length <= 180;
const daySignature = (day: DeliveryDay) => JSON.stringify(day.accounts.map(({ platform, accountId, cents }) => ({ platform, accountId, cents })));
export function deliveryAmounts(days: readonly DeliveryDay[]): DeliveryAmounts {
  let google = 0, meta = 0;
  for (const day of days) for (const account of day.accounts) {
    if (account.platform === "google") google += account.cents;
    else meta += account.cents;
  }
  return { google: google / 100, meta: meta / 100, total: (google + meta) / 100 };
}
const invalid = (error: string) => ({ ok: false as const, error });
/** Dates are LA civil days, end exclusive. An entire day is closed only after LA midnight. */
export function parseDeliveryExport(input: unknown, today: string) {
  if (!object(input) || input.sourceKind !== "official_daily_delivery_export" || input.currency !== "USD" ||
      input.timeZone !== "America/Los_Angeles" || input.allAccountsIncluded !== true ||
      !isDay(input.start) || !isDay(input.end) || !isDay(today) || input.end > today) {
    return invalid("Нужна официальная дневная выгрузка за закрытые дни: USD, время Лос-Анджелеса, все рекламные аккаунты.");
  }
  const range = { start: input.start, end: input.end };
  const dates = deliveryDates(range);
  if (!dates.length || !Array.isArray(input.accounts) || input.accounts.length < 2 || input.accounts.length > MAX_ACCOUNTS) {
    return invalid("Укажите период до 366 дней и аккаунты обоих каналов (не более 20).");
  }
  const days: DeliveryDay[] = dates.map(date => ({ date, accounts: [] }));
  const accountIds = new Set<string>();
  const platforms = new Set<Platform>();
  for (const account of input.accounts) {
    if (!object(account) || (account.platform !== "google" && account.platform !== "meta") || !sourceRef(account.sourceRef) ||
        account.currency !== "USD" || account.timeZone !== "America/Los_Angeles") return invalid("Проверьте канал, валюту, часовой пояс и ссылку на исходную выгрузку каждого аккаунта.");
    const platform = account.platform;
    const accountId = normalizedId(account.accountId, platform);
    if (!accountId || accountIds.has(accountKey({ platform, accountId }))) return invalid("ID рекламного аккаунта отсутствует или повторяется.");
    accountIds.add(accountKey({ platform, accountId }));
    platforms.add(platform);
    if (!Array.isArray(account.rows) || account.rows.length !== dates.length) return invalid("У каждого аккаунта должна быть строка на каждый день, даже если официальный расход равен нулю.");
    const byDay = new Map<string, number>();
    for (const row of account.rows) {
      if (!object(row) || !isDay(row.date) || row.date < range.start || row.date >= range.end || byDay.has(row.date) || !isCents(row.cents))
        return invalid("Неверная дата, повтор дня или сумма: cents — неотрицательное целое число центов.");
      byDay.set(row.date, row.cents);
    }
    for (const day of days) {
      const cents = byDay.get(day.date);
      if (cents === undefined) return invalid("Не все даты подтверждены.");
      day.accounts.push({ platform, accountId, cents, sourceRef: account.sourceRef.trim() });
    }
  }
  if (platforms.size !== 2) return invalid("Нужны оба канала: Google Ads и Meta, включая подтверждённые нулевые дни.");
  for (const day of days) day.accounts.sort((a, b) => accountKey(a).localeCompare(accountKey(b)));
  return { ok: true as const, range, days };
}
/** Validate durable private evidence on every read. Malformed rows never certify profit. */
export function readDeliveryEvidence(value: unknown): VerifiedDeliveryDay[] | null {
  if (value === undefined) return [];
  if (!object(value) || value.version !== 1 || value.sourceKind !== "official_daily_delivery_export" || value.currency !== "USD" ||
      value.timeZone !== "America/Los_Angeles" || value.allAccountsIncluded !== true || !Array.isArray(value.days) || value.days.length > MAX_SAVED_DAYS) return null;
  const seen = new Set<string>();
  const days: VerifiedDeliveryDay[] = [];
  for (const day of value.days) {
    if (!object(day) || !isDay(day.date) || seen.has(day.date) || typeof day.reviewedAt !== "string" || !Number.isFinite(Date.parse(day.reviewedAt)) ||
        typeof day.reviewedBy !== "string" || !day.reviewedBy || !Array.isArray(day.accounts) || day.accounts.length < 2 || day.accounts.length > MAX_ACCOUNTS) return null;
    seen.add(day.date);
    const accounts: DeliveryAccount[] = [];
    const accountIds = new Set<string>();
    for (const account of day.accounts) {
      if (!object(account) || (account.platform !== "google" && account.platform !== "meta") || !isCents(account.cents) ||
          !sourceRef(account.sourceRef)) return null;
      const platform = account.platform, accountId = normalizedId(account.accountId, platform);
      if (!accountId || accountId !== account.accountId || accountIds.has(accountKey({ platform, accountId }))) return null;
      accountIds.add(accountKey({ platform, accountId }));
      accounts.push({ platform, accountId, cents: account.cents, sourceRef: account.sourceRef });
    }
    if (new Set(accounts.map(a => a.platform)).size !== 2) return null;
    accounts.sort((a,b) => accountKey(a).localeCompare(accountKey(b)));
    days.push({ date: day.date, accounts, reviewedAt: day.reviewedAt, reviewedBy: day.reviewedBy });
  }
  return days.sort((a,b) => a.date.localeCompare(b.date));
}
/** Official reviewed amounts are authoritative for complete days. Existing Google campaign rows,
 * if present, must agree at account-day cent precision; missing rows are not treated as zero.
 * An unknown account or currency or mismatch invalidates the entire day, including later changes. */
export function conflictingGoogleDays(days: readonly DeliveryDay[], observed: GoogleObservation[] | null): string[] {
  if (observed === null) return days.map(day => day.date);
  const byDay = new Map<string, Map<string, number>>();
  const bad = new Set<string>();
  const dates = new Set(days.map(day => day.date));
  for (const row of observed) {
    const date = row.segments_date.toISOString().slice(0, 10);
    if (!dates.has(date)) continue;
    const accountId = normalizedId(row.customer_id, "google");
    const cost = Number(row.cost_amount);
    if (!accountId || row.currency !== "USD" || !Number.isFinite(cost) || cost < 0) { bad.add(date); continue; }
    const totals = byDay.get(date) ?? new Map<string, number>();
    totals.set(accountId, (totals.get(accountId) ?? 0) + cost);
    byDay.set(date, totals);
  }
  for (const day of days) {
    const expected = new Map(day.accounts.filter(a => a.platform === "google").map(a => [a.accountId,a.cents]));
    for (const [id,cost] of byDay.get(day.date) ?? []) if (expected.get(id) !== Math.round(cost * 100)) bad.add(day.date);
  }
  return [...bad].sort();
}
export function planDeliveryImport(existing: VerifiedDeliveryDay[], incoming: DeliveryDay[], observed: GoogleObservation[] | null) {
  const old = new Map(existing.map(day => [day.date, day]));
  const conflicts = new Set(conflictingGoogleDays(incoming, observed));
  const additions: DeliveryDay[] = [];
  let duplicate = 0;
  for (const day of incoming) {
    const previous = old.get(day.date);
    if (!previous) additions.push(day);
    else if (daySignature(previous) !== daySignature(day)) conflicts.add(day.date);
    else duplicate++;
  }
  if (existing.length + additions.length > MAX_SAVED_DAYS) return { ok:false as const, error:"Журнал превысит 3660 дней. Требуется архивная сверка." };
  if (conflicts.size) return { ok:false as const, error:"Расходы или состав аккаунтов расходятся с подтверждённым журналом/Google Ads. Ничего не меняем. Даты: " + [...conflicts].sort().slice(0,15).join(", ") };
  return { ok:true as const, additions, duplicate, submitted: incoming.length, totals: deliveryAmounts(incoming) };
}
/** Returns only nonconflicting days from the reviewed journal. Unknown/malformed/unavailable
 * source or missing day means partial data. No fabricated zero. */
export function verifiedDeliveryForRange(value: unknown, range: DeliveryScope, observed: GoogleObservation[] | null) {
  const all = readDeliveryEvidence(value);
  if (all === null || observed === null) return null;
  const dates = new Set(deliveryDates(range));
  const days = all.filter(day => dates.has(day.date));
  const conflicts = new Set(conflictingGoogleDays(days, observed));
  return Object.fromEntries(days.filter(day => !conflicts.has(day.date)).map(day => [day.date, deliveryAmounts([day])]));
}
