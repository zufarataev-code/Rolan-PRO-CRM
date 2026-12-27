/**
 * Pure counts for «Менеджеры сейчас». The service loads CRM rows; this file
 * only decides what each number means, so the rules stay testable.
 */

import { inManagerOpsRange, type ManagerOpsRange } from "./period";

export const CLOSED_LEAD_STAGES = new Set(["CLOSED_WON", "DISQUALIFIED", "CLOSED_LOST", "SPAM", "PROJECT_CREATED"]);
export const WON_PROPOSAL = new Set(["approved", "accepted", "agreement_signed", "paid", "deposit paid", "paid in full", "payment pending"]);
export const CONTACT_ACTIONS = new Set(["lead.call_started", "lead.first_touch", "lead.contact_tag_changed", "lead.sms_sent", "lead.email_sent"]);

export type ManagerOpsLead = {
  id: string;
  name: string;
  managerId: string | null;
  createdAt: Date;
  stage: string;
  closed: boolean;
  contactTag: string | null;
  phone: string | null;
};

export type ManagerOpsActivity = {
  actorId: string | null;
  entityId: string | null;
  action: string;
  at: Date;
  contactTag?: string | null;
};

export type ManagerOpsCall = {
  extension: string;
  phone: string;
  direction: string;
  startedAt: Date;
  answeredAt: Date | null;
};

export type ManagerOpsProposal = {
  id: string;
  managerId: string | null;
  title: string;
  client: string;
  status: string;
  sentAt: Date | null;
  amount: number;
  dealId: string | null;
};

export type ManagerOpsFollowUp = {
  leadId: string | null;
  dealId: string | null;
  assignedTo: string | null;
  status: string;
  dueAt: Date;
  completedAt: Date | null;
};

export type ManagerOpsTask = {
  id: string;
  title: string;
  assignedTo: string | null;
  status: string;
  dueAt: Date | null;
};

export type ManagerOpsMoney = {
  revenue: number;
  grossProfit: number | null;
  closed: number;
};

export type ManagerOpsPerson = {
  userId: string;
  name: string;
  lastLoginAt: Date | null;
  lastActivityAt: Date | null;
  extension: string;
};

export type ManagerOpsMetric<T> = { available: true; value: T } | { available: false; value: null };

export type ManagerOpsDrillItem = { id: string; title: string; detail: string; href: string };

export type ManagerOpsCard = {
  userId: string;
  name: string;
  status: { online: boolean; workingToday: boolean; label: string; detail: string };
  leadsAssigned: number;
  leadsContacted: number;
  responseMinutes: number | null;
  callsMade: ManagerOpsMetric<number>;
  kpSent: number;
  kpSentSum: number;
  kpWon: number;
  conversionPct: number | null;
  revenueClosed: number;
  revenueAvailable: boolean;
  averageCheck: number | null;
  overdueTasks: number;
  missedLeads: number;
  kpWithoutFollowUp: number;
  grossProfit: ManagerOpsMetric<number>;
  phoneTouches: ManagerOpsMetric<number>;
  smsTouches: ManagerOpsMetric<number>;
  emailTouches: ManagerOpsMetric<number>;
  callRecordings: ManagerOpsMetric<number>;
  drill: {
    leads: ManagerOpsDrillItem[];
    proposals: ManagerOpsDrillItem[];
    overdue: ManagerOpsDrillItem[];
    missed: ManagerOpsDrillItem[];
    staleKp: ManagerOpsDrillItem[];
  };
};

const missing = (): ManagerOpsMetric<number> => ({ available: false, value: null });
const known = (value: number): ManagerOpsMetric<number> => ({ available: true, value });

function phoneKey(value: string | null | undefined) {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function money(value: number) {
  return Math.round(value * 100) / 100;
}

export function managerOpsOutgoing(direction: string) {
  return direction === "outgoing" || direction === "out";
}

function callContactAt(call: ManagerOpsCall) {
  if (managerOpsOutgoing(call.direction)) return call.answeredAt ?? call.startedAt;
  // An unanswered incoming call is not contact by the manager.
  return call.answeredAt;
}

function firstContactAt(lead: ManagerOpsLead, activities: ManagerOpsActivity[], calls: ManagerOpsCall[]) {
  const times: number[] = [];
  for (const row of activities) {
    if (row.entityId !== lead.id) continue;
    if (!CONTACT_ACTIONS.has(row.action)) continue;
    if (row.action === "lead.contact_tag_changed" && row.contactTag && row.contactTag !== "REACHED") continue;
    times.push(row.at.getTime());
  }
  const key = phoneKey(lead.phone);
  if (key) {
    for (const call of calls) {
      if (phoneKey(call.phone) !== key) continue;
      const at = callContactAt(call);
      if (at) times.push(at.getTime());
    }
  }
  if (lead.contactTag === "REACHED" && !times.length) return lead.createdAt;
  if (!times.length) return null;
  return new Date(Math.min(...times));
}

function hasOpenFollowUp(leadId: string | null, dealId: string | null, managerId: string, followUps: ManagerOpsFollowUp[], now: Date) {
  return followUps.some((item) => {
    if (item.completedAt || item.status === "done" || item.status === "completed" || item.status === "cancelled") return false;
    if (item.assignedTo && item.assignedTo !== managerId) return false;
    if (leadId && item.leadId === leadId) return item.dueAt >= now || item.status === "scheduled";
    if (dealId && item.dealId === dealId) return item.dueAt >= now || item.status === "scheduled";
    return false;
  });
}

export function managerOpsStatus(person: ManagerOpsPerson, now: Date, todayStart: Date) {
  const last = [person.lastActivityAt, person.lastLoginAt].filter((value): value is Date => Boolean(value)).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
  const online = Boolean(last && now.getTime() - last.getTime() <= 15 * 60 * 1000);
  const workingToday = Boolean((person.lastLoginAt && person.lastLoginAt >= todayStart) || (person.lastActivityAt && person.lastActivityAt >= todayStart));
  if (online) return { online, workingToday: true, label: "В CRM сейчас", detail: "Последнее действие меньше 15 минут назад" };
  if (workingToday) return { online, workingToday, label: "Работал сегодня", detail: "Вход или действие сегодня по Лос-Анджелесу" };
  return { online, workingToday, label: "Сегодня не входил", detail: "Нет входа и действий за сегодня" };
}

export function buildManagerOpsCards(input: {
  people: ManagerOpsPerson[];
  leads: ManagerOpsLead[];
  activities: ManagerOpsActivity[];
  calls: ManagerOpsCall[];
  proposals: ManagerOpsProposal[];
  followUps: ManagerOpsFollowUp[];
  tasks: ManagerOpsTask[];
  money: Record<string, ManagerOpsMoney | undefined>;
  range: ManagerOpsRange;
  now: Date;
  todayStart: Date;
  callsAvailable: boolean;
}): ManagerOpsCard[] {
  return input.people.map((person) => {
    const assigned = input.leads.filter((lead) => lead.managerId === person.userId && inManagerOpsRange(lead.createdAt, input.range));
    const contacted = assigned.filter((lead) => firstContactAt(lead, input.activities, input.calls));
    const waits = contacted
      .map((lead) => {
        const at = firstContactAt(lead, input.activities, input.calls);
        return at ? Math.max(0, (at.getTime() - lead.createdAt.getTime()) / 60000) : null;
      })
      .filter((value): value is number => value != null);
    const sent = input.proposals.filter((item) => item.managerId === person.userId && item.sentAt && inManagerOpsRange(item.sentAt, input.range));
    const won = sent.filter((item) => WON_PROPOSAL.has(item.status.toLowerCase()));
    const calls = person.extension
      ? input.calls.filter((call) => call.extension === person.extension && managerOpsOutgoing(call.direction) && inManagerOpsRange(call.startedAt, input.range)).length
      : null;
    const overdue = input.tasks.filter((task) => task.assignedTo === person.userId && task.status !== "done" && task.status !== "completed" && task.dueAt && task.dueAt < input.now);
    const missed = input.leads.filter((lead) => {
      if (lead.managerId !== person.userId || lead.closed || CLOSED_LEAD_STAGES.has(lead.stage)) return false;
      if (firstContactAt(lead, input.activities, input.calls)) return false;
      return !hasOpenFollowUp(lead.id, null, person.userId, input.followUps, input.now);
    });
    const staleKp = input.proposals.filter((item) => {
      if (item.managerId !== person.userId || !item.sentAt) return false;
      if (WON_PROPOSAL.has(item.status.toLowerCase()) || ["cancelled", "canceled", "expired", "superseded"].includes(item.status.toLowerCase())) return false;
      return !hasOpenFollowUp(null, item.dealId, person.userId, input.followUps, input.now);
    });
    const cash = input.money[person.userId];
    const revenue = cash ? money(cash.revenue) : 0;
    const closed = cash?.closed ?? 0;
    const revenueKnown = Boolean(cash);
    return {
      userId: person.userId,
      name: person.name,
      status: managerOpsStatus(person, input.now, input.todayStart),
      leadsAssigned: assigned.length,
      leadsContacted: contacted.length,
      responseMinutes: waits.length ? Math.round(waits.reduce((sum, value) => sum + value, 0) / waits.length) : null,
      callsMade: input.callsAvailable && person.extension ? known(calls ?? 0) : missing(),
      kpSent: sent.length,
      kpSentSum: money(sent.reduce((sum, item) => sum + item.amount, 0)),
      kpWon: won.length,
      conversionPct: sent.length ? Math.round((won.length / sent.length) * 1000) / 10 : null,
      revenueClosed: revenue,
      revenueAvailable: revenueKnown,
      averageCheck: closed ? money(revenue / closed) : null,
      overdueTasks: overdue.length,
      missedLeads: missed.length,
      kpWithoutFollowUp: staleKp.length,
      grossProfit: cash && cash.grossProfit != null ? known(money(cash.grossProfit)) : missing(),
      phoneTouches: missing(),
      smsTouches: missing(),
      emailTouches: missing(),
      callRecordings: missing(),
      drill: {
        leads: assigned.slice(0, 40).map((lead) => ({ id: lead.id, title: lead.name, detail: lead.stage, href: "/crm/leads" })),
        proposals: sent.slice(0, 40).map((item) => ({ id: item.id, title: item.title, detail: `${item.client} · ${item.status}`, href: "/crm/section/proposals" })),
        overdue: overdue.slice(0, 40).map((task) => ({ id: task.id, title: task.title, detail: "Просрочена", href: "/crm/tasks" })),
        missed: missed.slice(0, 40).map((lead) => ({ id: lead.id, title: lead.name, detail: "Нет контакта и касания", href: "/crm/leads" })),
        staleKp: staleKp.slice(0, 40).map((item) => ({ id: item.id, title: item.title, detail: `${item.client} · без касания`, href: "/crm/section/proposals" })),
      },
    };
  });
}

export function managerOpsAlerts(cards: ManagerOpsCard[]) {
  const problems = cards.flatMap((card) => {
    const rows: { userId: string; name: string; text: string }[] = [];
    if (card.missedLeads) rows.push({ userId: card.userId, name: card.name, text: `Пропущенные лиды: ${card.missedLeads}` });
    if (card.kpWithoutFollowUp) rows.push({ userId: card.userId, name: card.name, text: `КП без касания: ${card.kpWithoutFollowUp}` });
    if (card.overdueTasks) rows.push({ userId: card.userId, name: card.name, text: `Просроченные задачи: ${card.overdueTasks}` });
    return rows;
  });
  return { ok: problems.length === 0, problems };
}
