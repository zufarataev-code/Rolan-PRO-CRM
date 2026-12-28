/**
 * Owner home figures that the overview pulse does not already count.
 * A missing source stays null: the screen says «нет данных» instead of a made-up zero.
 */

import { breakEvenMeter, fixedCostsForPeriod, monthlyFixedTotal, periodOwnerProfit, type FixedCost } from "@/features/legacy-crm/fixed-profit";
import { leadSourceRows } from "@/features/crm-shell/lead-sources";
import type { CrmLeadSourceRow } from "@/features/crm-shell/types";

export type OwnerPeriod = "week" | "month" | "quarter" | "year";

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

export function ownerPeriodLabel(period: OwnerPeriod, range: { start: string; end: string }) {
  const last = shiftDay(range.end, -1);
  if (period === "week") return `${range.start.slice(8)}.${range.start.slice(5, 7)} – ${last.slice(8)}.${last.slice(5, 7)}`;
  if (period === "month") return new Date(`${range.start}T12:00:00Z`).toLocaleDateString("ru-RU", { month: "long", year: "numeric", timeZone: "UTC" });
  if (period === "quarter") return `${Math.floor((Number(range.start.slice(5, 7)) - 1) / 3) + 1} квартал ${range.start.slice(0, 4)}`;
  return range.start.slice(0, 4);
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
}) {
  if (input.monthlyFixed == null || !(input.monthlyFixed > 0)) return null;
  const fixed = fixedCostsForPeriod(input.monthlyFixed, input.period);
  const profit = periodOwnerProfit(input.contribution, fixed, input.taxPercent);
  const meter = breakEvenMeter(Math.max(0, input.contribution), fixed);
  return { ...profit, monthlyFixed: money(input.monthlyFixed), covered: meter.covered, target: meter.target, pct: meter.pct, reached: meter.reached, taxPercent: input.taxPercent };
}

export function monthlyFixedFromOpex(opex: unknown): number | null {
  if (!Array.isArray(opex) || !opex.length) return null;
  const costs: FixedCost[] = opex
    .filter((item) => item && typeof item === "object")
    .map((item) => item as { name?: string; amount?: number; frequency?: string; active?: boolean; scope?: string; costBehavior?: string; category?: string })
    .filter((item) => item.active !== false && item.scope !== "personal" && item.costBehavior !== "variable" && item.category !== "tax" && item.category !== "marketing")
    .map((item) => {
      const amount = Math.max(0, Number(item.amount) || 0);
      const frequency = String(item.frequency || "monthly");
      const monthly = frequency === "daily" ? amount * 30 : frequency === "weekly" ? amount * 4.33 : frequency === "quarterly" ? amount / 3 : frequency === "yearly" || frequency === "annual" ? amount / 12 : amount;
      return { name: String(item.name || ""), amount: monthly, frequency: "monthly", active: true };
    });
  const total = monthlyFixedTotal(costs);
  return total > 0 ? total : null;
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
