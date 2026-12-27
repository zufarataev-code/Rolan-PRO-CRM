import { ROLE_CODES } from "@/lib/auth/constants";
import { prisma } from "@/lib/db";
import { runCrmEngine } from "@/features/crm-shell/engine";
import { readWorkspaceShared } from "@/features/legacy-crm/workspace-read";
import { extensionForUser } from "@/features/zadarma/lead-calls-core";
import { managerOpsDay, managerOpsMidnight, managerOpsRange, type ManagerOpsRange } from "./period";
import {
  buildManagerOpsCards,
  managerOpsAlerts,
  type ManagerOpsActivity,
  type ManagerOpsCall,
  type ManagerOpsFollowUp,
  type ManagerOpsLead,
  type ManagerOpsMoney,
  type ManagerOpsPerson,
  type ManagerOpsProposal,
  type ManagerOpsTask,
} from "./stats";

type Row = Record<string, unknown>;
const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.filter((item): item is Row => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : []);

type MoneyModel = {
  error?: string;
  managers?: Record<string, ManagerOpsMoney>;
};

function asDate(value: unknown) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}

function metaTag(metadata: unknown) {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return null;
  const tag = (metadata as { contact_tag?: unknown }).contact_tag;
  return typeof tag === "string" ? tag : null;
}

export async function loadManagerOps(options: {
  unit?: string | null;
  offset?: number;
  from?: string | null;
  to?: string | null;
  now?: Date;
}) {
  const now = options.now ?? new Date();
  const range = managerOpsRange(options.unit ?? "week", options.offset ?? 0, now, { from: options.from, to: options.to });
  const todayStart = managerOpsMidnight(managerOpsDay(now));
  const workspace = await readWorkspaceShared();
  const payload = (workspace?.payload ?? {}) as Row;

  const managers = await prisma.user.findMany({
    where: { is_active: true, user_accesses: { some: { is_active: true, role: { code: ROLE_CODES.MANAGER } } } },
    select: { user_id: true, full_name: true, last_login_at: true, legacy_user_ids: true },
    orderBy: { full_name: "asc" },
  });

  const ids = managers.map((item) => item.user_id);
  const [leads, activities, calls, proposals, followUps, tasks, lastActs] = await Promise.all([
    prisma.lead.findMany({
      where: { assigned_manager_id: { in: ids } },
      select: {
        lead_id: true, name: true, assigned_manager_id: true, created_at: true, contact_tag: true, phone: true,
        pipeline_status: { select: { status_code: true, is_closed: true } },
      },
    }),
    prisma.activityLog.findMany({
      where: {
        OR: [
          { actor_user_id: { in: ids }, created_at: { gte: range.from, lt: range.to } },
          { entity_type: "lead", created_at: { gte: new Date(range.from.getTime() - 14 * 86400000), lt: range.to } },
        ],
      },
      select: { actor_user_id: true, entity_id: true, action_key: true, created_at: true, metadata: true },
    }),
    prisma.zadarmaCall.findMany({
      where: { started_at: { gte: new Date(range.from.getTime() - 14 * 86400000), lt: range.to } },
      select: { internal_number: true, phone_number: true, direction: true, started_at: true, answered_at: true },
    }),
    prisma.proposal.findMany({
      where: {
        OR: [{ created_by: { in: ids } }, { deal: { assigned_manager_id: { in: ids } } }],
      },
      select: {
        proposal_id: true, created_by: true, title: true, status: true, sent_at: true, selected_total_amount: true, deal_id: true,
        client: { select: { name: true } },
        deal: { select: { assigned_manager_id: true } },
      },
    }),
    prisma.followUp.findMany({
      where: { OR: [{ assigned_to: { in: ids } }, { created_by: { in: ids } }] },
      select: { lead_id: true, deal_id: true, assigned_to: true, status: true, due_at: true, completed_at: true },
    }),
    prisma.task.findMany({
      where: { assigned_to: { in: ids } },
      select: { task_id: true, title: true, assigned_to: true, status: true, due_at: true },
    }),
    prisma.activityLog.groupBy({
      by: ["actor_user_id"],
      where: { actor_user_id: { in: ids } },
      _max: { created_at: true },
    }),
  ]);

  const lastByUser = new Map(lastActs.map((row) => [row.actor_user_id, row._max.created_at]));
  const people: ManagerOpsPerson[] = managers.map((manager) => ({
    userId: manager.user_id,
    name: manager.full_name,
    lastLoginAt: manager.last_login_at,
    lastActivityAt: lastByUser.get(manager.user_id) ?? null,
    extension: extensionForUser(payload, manager.legacy_user_ids),
  }));

  const leadRows: ManagerOpsLead[] = leads.map((lead) => ({
    id: lead.lead_id,
    name: lead.name,
    managerId: lead.assigned_manager_id,
    createdAt: lead.created_at,
    stage: lead.pipeline_status.status_code,
    closed: lead.pipeline_status.is_closed,
    contactTag: lead.contact_tag,
    phone: lead.phone,
  }));

  const activityRows: ManagerOpsActivity[] = activities.map((row) => ({
    actorId: row.actor_user_id,
    entityId: row.entity_id,
    action: row.action_key,
    at: row.created_at,
    contactTag: metaTag(row.metadata),
  }));

  const callRows: ManagerOpsCall[] = calls.map((call) => ({
    extension: String(call.internal_number ?? "").replace(/\D/g, ""),
    phone: call.phone_number,
    direction: call.direction,
    startedAt: call.started_at,
    answeredAt: call.answered_at,
  }));

  const proposalRows: ManagerOpsProposal[] = proposals.map((item) => ({
    id: item.proposal_id,
    managerId: item.deal.assigned_manager_id ?? item.created_by,
    title: item.title,
    client: item.client.name,
    status: item.status,
    sentAt: item.sent_at,
    amount: Number(item.selected_total_amount) || 0,
    dealId: item.deal_id,
  }));

  const followRows: ManagerOpsFollowUp[] = followUps.map((item) => ({
    leadId: item.lead_id,
    dealId: item.deal_id,
    assignedTo: item.assigned_to,
    status: item.status,
    dueAt: item.due_at,
    completedAt: item.completed_at,
  }));

  const taskRows: ManagerOpsTask[] = tasks.map((item) => ({
    id: item.task_id,
    title: item.title,
    assignedTo: item.assigned_to,
    status: item.status,
    dueAt: item.due_at,
  }));

  // Workspace tasks use the CRM card ids; map them onto the same managers.
  const legacyToUser = new Map<string, string>();
  for (const manager of managers) for (const legacy of manager.legacy_user_ids) legacyToUser.set(legacy, manager.user_id);
  for (const task of rows(payload.tasks)) {
    const assigned = legacyToUser.get(String(task.responsibleId ?? task.assigneeId ?? ""));
    if (!assigned) continue;
    taskRows.push({
      id: `ws-${String(task.id ?? "")}`,
      title: String(task.title ?? "Задача"),
      assignedTo: assigned,
      status: String(task.status ?? "open"),
      dueAt: asDate(task.dueAt),
    });
  }

  const money: Record<string, ManagerOpsMoney> = {};
  let moneyReady = false;
  try {
    const owner = await prisma.user.findFirst({
      where: { is_active: true, user_accesses: { some: { is_active: true, role: { code: ROLE_CODES.OWNER } } } },
      select: { legacy_user_ids: true },
    });
    if (workspace && owner) {
      const model = runCrmEngine<MoneyModel>(payload, { legacyUserIds: owner.legacy_user_ids, role: "owner", timeZone: "America/Los_Angeles" }, {
        model: "managerOpsMoney",
        from: range.from.toISOString(),
        to: range.to.toISOString(),
      });
      if (!model.error && model.managers) {
        moneyReady = true;
        for (const manager of managers) {
          const hit = manager.legacy_user_ids.map((id) => model.managers?.[id]).find(Boolean);
          money[manager.user_id] = hit ?? { revenue: 0, grossProfit: 0, closed: 0 };
        }
      }
    }
  } catch (error) {
    console.error("[manager-ops] money calculation failed", error);
  }

  const cards = buildManagerOpsCards({
    people,
    leads: leadRows,
    activities: activityRows,
    calls: callRows,
    proposals: proposalRows,
    followUps: followRows,
    tasks: taskRows,
    money,
    range,
    now,
    todayStart,
    callsAvailable: true,
  });

  return {
    today: managerOpsDay(now),
    range: publicRange(range),
    managers: cards,
    alerts: managerOpsAlerts(cards),
  };
}

function publicRange(range: ManagerOpsRange) {
  return { unit: range.unit, offset: range.offset, fromDay: range.fromDay, toDay: range.toDay, label: range.label };
}
