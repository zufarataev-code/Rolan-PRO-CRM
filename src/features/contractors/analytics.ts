/**
 * Hired contractor works, read from project costs. Staff payroll is not included.
 * A labor row or a subcontractor row belongs to the contractor when the name matches.
 */

import type { ProjectPeriodUnit } from "@/features/crm-shell/project-period";

type Row = Record<string, unknown>;

export type ContractorWork = {
  date: string;
  projectId: string;
  project: string;
  service: string;
  amount: number;
  paid: boolean;
  miles: number | null;
};

export type ContractorAnalytics = {
  start: string;
  end: string;
  works: ContractorWork[];
  paid: number;
  owed: number;
  total: number;
};

const ZONE = "America/Los_Angeles";

function records(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter((item): item is Row => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];
}

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function ymd(value: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(value);
}

function addDays(day: string, count: number) {
  const [year, month, date] = day.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, date + count));
  return next.toISOString().slice(0, 10);
}

function weekday(day: string) {
  const noon = new Date(`${day}T20:00:00.000Z`);
  const name = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, weekday: "short" }).format(noon);
  return { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[name] ?? 1;
}

/**
 * The day, week (from Monday), month or year in Los Angeles, both ends included; `shift` moves by one period.
 * «Всё» has no borders: every dated work is in it.
 */
export function contractorPeriod(mode: ProjectPeriodUnit, shift = 0, now = new Date()) {
  const today = ymd(now);
  if (mode === "all") return { start: "0000-01-01", end: "9999-12-31" };
  if (mode === "day") {
    const day = addDays(today, shift);
    return { start: day, end: day };
  }
  if (mode === "year") {
    const year = Number(today.slice(0, 4)) + shift;
    return { start: `${year}-01-01`, end: `${year}-12-31` };
  }
  if (mode === "month") {
    const [year, month] = today.split("-").map(Number);
    const first = new Date(Date.UTC(year, month - 1 + shift, 1));
    const start = first.toISOString().slice(0, 10);
    const end = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
    return { start, end };
  }
  const monday = addDays(today, -((weekday(today) + 6) % 7) + shift * 7);
  return { start: monday, end: addDays(monday, 6) };
}

function dayOf(value: unknown) {
  const raw = text(value);
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  const time = Date.parse(raw);
  return Number.isFinite(time) ? ymd(new Date(time)) : "";
}

function namesOf(contractor: { name: string; company: string }) {
  return [contractor.name, contractor.company].map((item) => item.trim().toLowerCase()).filter(Boolean);
}

function expenseName(expense: Row) {
  if (text(expense.type) === "labor" && text(expense.performerKind) !== "owner") return text(expense.performerName);
  if (text(expense.type) === "subcontractor") {
    const label = text(expense.label);
    return label.split(/\s+[—·-]\s+/)[0]?.trim() || "";
  }
  return "";
}

function serviceName(order: Row, expense: Row) {
  const lineId = text(expense.lineId) || text(expense.serviceId).replace(/^line:/, "");
  const lines = records(order.extraServices);
  const line = lines.find((item) => text(item.id) === lineId || `line:${text(item.id)}` === text(expense.serviceId) || text(item.id) === text(expense.serviceId));
  if (line) return text(line.offeringName) || text(line.label) || "Услуга";
  const offeringId = text(expense.serviceId).startsWith("offering:") ? text(expense.serviceId).slice("offering:".length) : "";
  const offeringLine = offeringId ? lines.find((item) => text(item.offeringId) === offeringId) : undefined;
  if (offeringLine) return text(offeringLine.offeringName) || "Услуга";
  return text(expense.workLabel) || "Услуга";
}

function milesOf(order: Row) {
  const miles = Number(order.distanceMiles);
  if (miles > 0) return Math.round(miles * 10) / 10;
  const travel = order.travel && typeof order.travel === "object" ? Number((order.travel as Row).miles) : 0;
  if (travel > 0) return Math.round(travel * 10) / 10;
  const km = Number(order.distanceKm);
  return km > 0 ? Math.round((km / 1.609344) * 10) / 10 : null;
}

function paidExpense(expense: Row) {
  return expense.paid === true || Boolean(expense.paidAt) || expense.actual === true;
}

export function contractorAnalytics(
  orders: unknown,
  contractor: { name: string; company: string },
  period: { start: string; end: string },
): ContractorAnalytics {
  const names = new Set(namesOf(contractor));
  const works: ContractorWork[] = [];
  for (const order of records(orders)) {
    if (["cancelled", "lost"].includes(text(order.status))) continue;
    for (const expense of records(order.extraExpenses)) {
      const who = expenseName(expense).toLowerCase();
      if (!who || !names.has(who)) continue;
      const date = dayOf(expense.date) || dayOf(expense.paidAt) || dayOf(expense.createdAt) || dayOf(order.installationDoneAt) || dayOf(order.installationAt);
      if (!date || date < period.start || date > period.end) continue;
      const amount = Math.round((Number(expense.amount) || 0) * 100) / 100;
      works.push({
        date,
        projectId: text(order.id),
        project: text(order.number) || text(order.id),
        service: serviceName(order, expense),
        amount,
        paid: paidExpense(expense),
        miles: milesOf(order),
      });
    }
  }
  works.sort((a, b) => b.date.localeCompare(a.date) || a.project.localeCompare(b.project, "ru"));
  return finishAnalytics(period, works);
}

/** Latest recorded payout for this contractor, across every project. Null when none is recorded. */
export function contractorLastRate(orders: unknown, contractor: { name: string; company: string }) {
  const report = contractorAnalytics(orders, contractor, contractorPeriod("all"));
  return report.works[0]?.amount ?? null;
}

function finishAnalytics(period: { start: string; end: string }, works: ContractorWork[]): ContractorAnalytics {
  const paid = works.filter((work) => work.paid).reduce((sum, work) => sum + work.amount, 0);
  const total = works.reduce((sum, work) => sum + work.amount, 0);
  return {
    start: period.start,
    end: period.end,
    works,
    paid: Math.round(paid * 100) / 100,
    owed: Math.round((total - paid) * 100) / 100,
    total: Math.round(total * 100) / 100,
  };
}
