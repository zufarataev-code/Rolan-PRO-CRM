/**
 * Owner home figures that the overview pulse does not already count.
 * A missing source stays null: the screen says «нет данных» instead of a made-up zero.
 */

import { breakEvenMeter, fixedCostsForPeriod, monthlyFixedTotal, periodOwnerProfit, type FixedCost } from "@/features/legacy-crm/fixed-profit";
import { leadSourceRows } from "@/features/crm-shell/lead-sources";
import { formatProjectPeriodStart } from "@/features/crm-shell/project-period";
import { deliveryDates, type DeliveryAmounts } from "@/features/advertising-delivery/evidence";
import type { CrmLeadSourceRow, CrmOverview } from "@/features/crm-shell/types";

export type OwnerPeriod = "day" | "week" | "month" | "quarter" | "year";

export type OwnerOrder = {
  id: string;
  number?: string;
  clientId?: string;
  managerId?: string;
  status?: string;
  createdAt?: string;
  measurementAt?: string;
  measurementDoneAt?: string;
  proposalSentAt?: string;
  installationAt?: string;
  archived?: boolean;
  payments?: { amount?: number; date?: string; paidAt?: string }[];
  complaints?: { id?: string; status?: string; archived?: boolean; createdAt?: string; title?: string }[];
  materialCost?: number;
  materialsPending?: number;
};

export type OwnerClient = { id: string; name?: string };

const money = (value: number) => Math.round((Number(value) || 0) * 100) / 100;

export function losAngelesDay(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

function shiftDay(day: string, days: number) {
  const at = new Date(`${day}T12:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

function mondayOf(day: string) {
  const at = new Date(`${day}T12:00:00Z`);
  const shift = (at.getUTCDay() + 6) % 7;
  return shiftDay(day, -shift);
}

/** Inclusive start and exclusive end, as Los Angeles calendar days. */
export function ownerPeriodRange(period: OwnerPeriod, shift: number, now = new Date()) {
  const today = losAngelesDay(now);
  const offset = Number.isFinite(shift) ? Math.trunc(shift) : 0;
  if (period === "day") { const start = shiftDay(today, offset); return { start, end: shiftDay(start, 1) }; }
  if (period === "month") {
    const [year, month] = today.split("-").map(Number);
    const start = new Date(Date.UTC(year, month - 1 + offset, 1));
    const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
    return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
  }
  if (period === "quarter") {
    const [year, month] = today.split("-").map(Number);
    const quarter = Math.floor((month - 1) / 3) + offset;
    const start = new Date(Date.UTC(year, quarter * 3, 1));
    const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 3, 1));
    return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
  }
  if (period === "year") {
    const year = Number(today.slice(0, 4)) + offset;
    return { start: `${year}-01-01`, end: `${year + 1}-01-01` };
  }
  const start = shiftDay(mondayOf(today), offset * 7);
  return { start, end: shiftDay(start, 7) };
}

/** Reuse the common visual period date wording. The owner still counts Los Angeles civil days. */
export function ownerPeriodLabel(period: OwnerPeriod, range: { start: string; end: string }, now = new Date()) {
  if (period === "quarter") return `${Math.floor((Number(range.start.slice(5, 7)) - 1) / 3) + 1} квартал ${range.start.slice(0, 4)}`;
  const civil = (key: string) => {
    const [year, month, day] = key.split("-").map(Number);
    return new Date(year, month - 1, day, 12);
  };
  return formatProjectPeriodStart(period, civil(range.start), civil(losAngelesDay(now)));
}

function dayOf(value: string | undefined) {
  if (!value) return "";
  // A payment date is already a Los Angeles calendar day. Parsing it as UTC midnight
  // and then converting back would move it to the previous evening.
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return value.slice(0, 10);
  return losAngelesDay(at);
}

function inRange(day: string, range: { start: string; end: string }) {
  return !!day && day >= range.start && day < range.end;
}

function paymentDay(payment: { date?: string; paidAt?: string }) {
  return dayOf(payment.paidAt || payment.date);
}

/** A cash total can include several differently dated account snapshots. The newest
 * connection sync cannot establish the freshness of all the balances. */
export function ownerBankSnapshotNote(bank: NonNullable<CrmOverview["bank"]>) {
  const dates = (bank.balanceDates ?? []).flatMap(account => account.updatedAt ? [losAngelesDay(new Date(account.updatedAt))] : []).sort();
  const range = dates.length ? dates[0] === dates.at(-1) ? dates[0] : `${dates[0]} — ${dates.at(-1)}` : "даты неизвестны";
  const missing = (bank.balanceDates ?? []).filter(account => account.needsLogin).map(account => `${account.institution}${account.mask ? ` •${account.mask}` : ""}`);
  const incomplete = dates.length !== (bank.balanceDates ?? []).length || !dates.length;
  return `Последние остатки: ${range}. ${missing.length ? `Нужен вход: ${missing.join(", ")}. ` : bank.needsLogin ? "Нужен повторный вход в банк. " : ""}${incomplete ? "Не все даты подтверждены. " : ""}Не доступный остаток.`;
}

export function ownerFunnel(input: {
  leads: { createdAt: Date | string }[];
  orders: OwnerOrder[];
  range: { start: string; end: string };
}) {
  const leads = input.leads.filter((lead) => inRange(dayOf(typeof lead.createdAt === "string" ? lead.createdAt : lead.createdAt.toISOString()), input.range)).length;
  const measured = input.orders.filter((order) => !order.archived && inRange(dayOf(order.measurementDoneAt), input.range)).length;
  const proposed = input.orders.filter((order) => !order.archived && inRange(dayOf(order.proposalSentAt), input.range)).length;
  const paidOrders = input.orders.filter((order) => !order.archived && (order.payments ?? []).some((payment) => inRange(paymentDay(payment), input.range) && Number(payment.amount) > 0));
  const paidSum = paidOrders.reduce((sum, order) => sum + (order.payments ?? []).filter((payment) => inRange(paymentDay(payment), input.range)).reduce((part, payment) => part + (Number(payment.amount) || 0), 0), 0);
  const rate = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);
  return {
    leads,
    measured,
    proposed,
    paid: paidOrders.length,
    leadToMeasure: rate(measured, leads),
    measureToProposal: rate(proposed, measured),
    proposalToPay: rate(paidOrders.length, proposed),
    averageCheck: paidOrders.length ? money(paidSum / paidOrders.length) : null,
  };
}

export function ownerSources(leads: { id: string; code: string; detail: string | null }[], spend: number | null): { rows: CrmLeadSourceRow[]; spend: number | null; cpl: number | null } {
  const rows = leadSourceRows(leads, {});
  const count = rows.reduce((sum, row) => sum + row.leads, 0);
  return { rows, spend, cpl: spend != null && count > 0 ? money(spend / count) : null };
}

export function ownerProfitBlock(input: {
  contribution: number;
  monthlyFixed: number | null;
  period: OwnerPeriod;
  taxPercent: number;
  exactFixed?: number;
}) {
  if (input.monthlyFixed == null || !(input.monthlyFixed > 0)) return null;
  const fixed = input.exactFixed ?? fixedCostsForPeriod(input.monthlyFixed, input.period);
  const profit = periodOwnerProfit(input.contribution, fixed, input.taxPercent);
  const meter = breakEvenMeter(Math.max(0, input.contribution), fixed);
  return { ...profit, monthlyFixed: money(input.monthlyFixed), covered: meter.covered, target: meter.target, pct: meter.pct, reached: meter.reached, taxPercent: input.taxPercent };
}

function companyFixedExpenses(opex: unknown) {
  if (!Array.isArray(opex)) return [];
  return opex
    .filter((item) => item && typeof item === "object")
    .map((item) => item as { name?: string; amount?: number; frequency?: string; active?: boolean; scope?: string; costBehavior?: string; category?: string; retiredBy?: string })
    .filter((item) => item.active !== false && !item.retiredBy && item.scope !== "personal" && item.costBehavior !== "variable" && item.category !== "tax" && item.category !== "marketing" && Number(item.amount) > 0);
}

export function monthlyFixedFromOpex(opex: unknown): number | null {
  const costs: FixedCost[] = companyFixedExpenses(opex).map((item) => {
      const amount = Math.max(0, Number(item.amount) || 0);
      const frequency = String(item.frequency || "monthly");
      const monthly = frequency === "daily" ? amount * 30 : frequency === "weekly" ? amount * 4.33 : frequency === "quarterly" ? amount / 3 : frequency === "yearly" || frequency === "annual" ? amount / 12 : amount;
      return { name: String(item.name || ""), amount: monthly, frequency: "monthly", active: true };
    });
  const total = monthlyFixedTotal(costs);
  return total > 0 ? total : null;
}

/** Calendar day allocation in LA. Cumulative cent rounding keeps month sums exact. */
export function ownerFixedByDay(opex: unknown, range: { start: string; end: string }) {
  const expenses = companyFixedExpenses(opex);
  if (!expenses.length) return null;
  const result: Record<string, number> = {};
  for (let day = range.start; day < range.end; day = shiftDay(day, 1)) {
    const [year, month, date] = day.split("-").map(Number);
    const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
    result[day] = money(expenses.reduce((sum, item) => {
      const amount = Number(item.amount);
      const frequency = item.frequency || "monthly";
      if (frequency === "daily") return sum + amount;
      if (frequency === "weekly") {
        const n = (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7 + 1;
        return sum + money(amount * n / 7) - money(amount * (n - 1) / 7);
      }
      const monthly = frequency === "quarterly" ? amount / 3 : ["annual", "yearly"].includes(frequency) ? amount / 12 : amount;
      return sum + money(monthly * date / days) - money(monthly * (date - 1) / days);
    }, 0));
  }
  return result;
}

type OwnerPulse = NonNullable<CrmOverview["periodPulse"]>;
export function ownerPeriodCosts(input: {
  pulse: OwnerPulse;
  range: { start: string; end: string };
  opex: unknown;
  googleByDay: Record<string, number> | null;
  bankByDay: Record<string, number> | null;
  verifiedDeliveryByDay?: Record<string, DeliveryAmounts> | null;
  taxPercent?: number;
}) {
  const fixed = ownerFixedByDay(input.opex, input.range);
  const bucket = (day: string) => input.pulse.period === "month" ? mondayOf(day) :
    input.pulse.period === "quarter" || input.pulse.period === "year" ? day.slice(0, 7) : day;
  const sumBuckets = (days: Record<string, number> | null) => {
    const result: Record<string, number> = {};
    for (const [day, amount] of Object.entries(days ?? {})) {
      if (!inRange(day, input.range)) continue;
      const key = bucket(day);
      result[key] = money((result[key] ?? 0) + amount);
    }
    return result;
  };
  // Delivery date, bank posting date and manually entered cash are distinct evidence.
  // None of those observed sources proves completeness or transaction-level matching.
  // Never combine bank, manual and delivery costs or replace the project budget with cash.
  const google = sumBuckets(input.googleByDay);
  const bank = sumBuckets(input.bankByDay);
  const fixedBuckets = sumBuckets(fixed);
  const expectedDays = deliveryDates(input.range);
  // Verified official delivery is one authoritative account-day source. It replaces
  // planned allocation once, and is never added to the observed Google or cash rows.
  const dayCoverage = (dates: string[]) => {
    const known = dates.flatMap(day => input.verifiedDeliveryByDay?.[day] === undefined ? [] : [input.verifiedDeliveryByDay[day]]);
    const complete = dates.length > 0 && known.length === dates.length;
    const amounts = known.length ? {
      google: money(known.reduce((sum, day) => sum + day.google, 0)),
      meta: money(known.reduce((sum, day) => sum + day.meta, 0)),
      total: money(known.reduce((sum, day) => sum + day.total, 0)),
    } : null;
    return { expectedDays: dates.length, coveredDays: known.length, complete, amounts };
  };
  const coverage = dayCoverage(expectedDays);
  const rows = input.pulse.rows.map(row => {
    const allocation = money(row.advertisingAllocated ?? 0);
    const googleDelivery = google[row.key] ?? null;
    const bankPosted = bank[row.key] ?? null;
    const crmRecorded = row.advertisingCash == null || row.advertisingCash === 0 ? null : money(row.advertisingCash);
    const fixedCosts = fixed ? fixedBuckets[row.key] ?? 0 : null;
    // Net already contains the project advertising budget. Its estimate remains stable
    // across period changes until all campaign costs have been reconciled.
    const contribution = money(row.net);
    const directCosts = money(row.costs - allocation);
    const grossBeforeAdvertising = money(row.revenue - directCosts);
    const dayActual = dayCoverage(expectedDays.filter(day => bucket(day) === row.key));
    const actualBeforeTax = dayActual.complete && dayActual.amounts && fixedCosts != null
      ? money(grossBeforeAdvertising - dayActual.amounts.total - fixedCosts) : null;
    return { key: row.key, allocation, googleDelivery, bankPosted, crmRecorded, fixedCosts, contribution, directCosts, grossBeforeAdvertising, dayActual, actualBeforeTax, beforeTax: fixedCosts == null ? null : money(contribution - fixedCosts) };
  });
  const knownTotal = (values: (number | null)[]) => values.some(value => value != null)
    ? money(values.reduce<number>((sum, value) => sum + (value ?? 0), 0)) : null;
  const allocation = money(rows.reduce((sum, row) => sum + row.allocation, 0));
  const bankPosted = knownTotal(rows.map(row => row.bankPosted));
  const crmRecorded = knownTotal(rows.map(row => row.crmRecorded));
  const googleDelivery = knownTotal(rows.map(row => row.googleDelivery));
  const fixedCosts = fixed == null ? null : money(Object.values(fixed).reduce((sum, amount) => sum + amount, 0));
  // Back out the project's planned advertising share from PSS exactly once.
  // Only a complete, owner-reviewed all-account delivery export is an actual advertising
  // expense for this period. A fallback recorded source is strictly provisional.
  const directCosts = money(input.pulse.totals.costs - allocation);
  const grossBeforeAdvertising = money(input.pulse.totals.revenue - directCosts);
  const actualAdvertising = coverage.complete ? coverage.amounts!.total : null;
  const adSource = actualAdvertising != null ? "verified_delivery" : bankPosted != null ? "bank" : crmRecorded != null ? "crm" : googleDelivery != null ? "google" : null;
  const recordedAdvertising = actualAdvertising ?? bankPosted ?? crmRecorded ?? googleDelivery;
  const recordedProfit = fixedCosts == null || recordedAdvertising == null ? null :
    periodOwnerProfit(money(grossBeforeAdvertising - recordedAdvertising), fixedCosts, input.taxPercent ?? 25);
  const film = knownTotal(input.pulse.rows.map(row => row.projectFilm ?? null));
  const installers = knownTotal(input.pulse.rows.map(row => row.projectInstallers ?? null));
  const manager = knownTotal(input.pulse.rows.map(row => row.projectManager ?? null));
  // Residual keeps the displayed components equal to the direct-cost total.
  const otherDirect = film == null || installers == null || manager == null ? null : money(directCosts - film - installers - manager);
  return {
    allocation, googleDelivery, bankPosted, crmRecorded, incompleteAdvertising: !coverage.complete, coverage, actualAdvertising,
    fixedCosts, directCosts, grossBeforeAdvertising, film, installers, manager, otherDirect,
    adSource, recordedAdvertising, recordedProfit,
    contribution: money(rows.reduce((sum, row) => sum + row.contribution, 0)),
    rows,
  };
}

export function ownerClaims(orders: OwnerOrder[], clients: OwnerClient[], slaHours: number, now = new Date()) {
  const names = new Map(clients.map((client) => [client.id, client.name || "Клиент"]));
  const rows = [];
  for (const order of orders) {
    for (const claim of order.complaints ?? []) {
      if (!claim || claim.archived || claim.status === "resolved" || claim.status === "rejected") continue;
      const start = claim.createdAt ? new Date(claim.createdAt).getTime() : NaN;
      const left = Number.isFinite(start) ? Math.round((start + slaHours * 3_600_000 - now.getTime()) / 3_600_000) : null;
      rows.push({
        id: String(claim.id || order.id),
        projectId: order.id,
        client: names.get(order.clientId || "") || "Клиент",
        number: order.number || "",
        hoursLeft: left,
        overdue: left != null && left < 0,
      });
    }
  }
  return rows.sort((a, b) => (a.hoursLeft ?? 0) - (b.hoursLeft ?? 0)).slice(0, 8);
}

export function ownerCashflow(input: { owed: number | null; payroll: number | null; materials: number | null }) {
  if (input.owed == null && input.payroll == null && input.materials == null) return null;
  const incoming = input.owed ?? 0;
  const outgoing = (input.payroll ?? 0) + (input.materials ?? 0);
  return {
    owed: input.owed,
    payroll: input.payroll,
    materials: input.materials,
    net: input.owed == null && input.payroll == null && input.materials == null ? null : money(incoming - outgoing),
  };
}

export function pendingMaterials(orders: OwnerOrder[]): number | null {
  let seen = false;
  let sum = 0;
  for (const order of orders) {
    const value = order.materialsPending ?? order.materialCost;
    if (value == null || !Number.isFinite(Number(value))) continue;
    seen = true;
    sum += Math.max(0, Number(value));
  }
  return seen ? money(sum) : null;
}
