import { taskAudience, taskVisibleTo } from "./task-visibility";
import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import { staffCardId } from "@/features/crm-shell/quick-project";
import { crmViewerRole } from "@/features/crm-shell/server";
import { defaultTaskColor, planOfficeTask, searchTaskProjects, taskFormDue, taskPalette, TASK_KIND_COLOR, type TaskFormInput } from "@/features/crm-shell/task-form";
import { applyEmployeeDirectory, loadDirectoryMembers } from "@/features/team/directory";

type Row = Record<string, unknown>;

const WORKSPACE_ID = "primary";

function rows(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter((item): item is Row => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];
}

function text(value: unknown, max = 200) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function savedColors(payload: Row) {
  const settings = payload.settings && typeof payload.settings === "object" ? (payload.settings as Row) : {};
  const colors = settings.calendarColors && typeof settings.calendarColors === "object" ? (settings.calendarColors as Record<string, string>) : {};
  return colors;
}

/** Same employee cards the calendar already reads: PostgreSQL decides who is on the team. */
async function directoryView(payload: Row, userId: string, roles: readonly string[], preview: boolean) {
  const members = await loadDirectoryMembers(payload.users ?? [], { persist: !preview });
  const viewerMembers = preview
    ? members.map((member) => (member.userId === userId ? { ...member, roles: [...roles] } : member))
    : members;
  const view = applyEmployeeDirectory(payload, viewerMembers);
  const legacyUserIds = members.find((member) => member.userId === userId)?.legacyUserIds ?? [];
  return { view, legacyUserIds };
}

function actorOf(payload: Row, legacyUserIds: readonly string[] | undefined, roles: readonly string[]) {
  const role = crmViewerRole(roles);
  if (role !== "owner" && role !== "manager") return null;
  const live = rows(payload.users).filter((user) => user.active !== false);
  const id = staffCardId(live, legacyUserIds, role);
  if (!id) return null;
  const card = live.find((user) => text(user.id, 80) === id);
  return { id, role, name: text(card?.name, 120) || (role === "owner" ? "Владелец" : "Менеджер") };
}

function visibleOrders(payload: Row, actor: { id: string; role: string }, legacyUserIds: readonly string[]) {
  const orders = rows(payload.orders);
  if (actor.role === "owner") return orders;
  const ids = new Set(legacyUserIds.length ? legacyUserIds : [actor.id]);
  return orders.filter((order) => ids.has(text(order.managerId, 80)));
}

export async function readTaskForm(input: {
  userId: string;
  legacyUserIds: readonly string[] | undefined;
  roles: readonly string[];
  preview?: boolean;
  taskId?: string;
  query?: string;
}) {
  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: WORKSPACE_ID } });
  if (!workspace) return { ok: false as const, status: 404, message: "CRM workspace is not initialized." };
  const stored = workspace.payload as Row;
  const { view: payload, legacyUserIds } = await directoryView(stored, input.userId, input.roles, Boolean(input.preview));
  const actor = actorOf(payload, legacyUserIds.length ? legacyUserIds : input.legacyUserIds, input.roles);
  if (!actor) return { ok: false as const, status: 403, message: "Задачу ставит владелец или менеджер." };
  const colors = savedColors(payload);
  const clients = rows(payload.clients);
  const projects = searchTaskProjects(visibleOrders(payload, actor, legacyUserIds), clients, input.query ?? "", colors);
  const team = rows(payload.users)
    .filter((user) => user.active !== false && text(user.id, 80))
    .map((user) => ({ id: text(user.id, 80), name: text(user.name, 120) || "Сотрудник", role: text(user.role, 40) }));
  const taskId = text(input.taskId, 80).replace(/^task:/, "");
  const task = taskId ? rows(payload.tasks).find((item) => text(item.id, 80) === taskId) : null;
  if (taskId && (!task || !taskVisibleTo(task, actor.role === "owner", legacyUserIds.length ? legacyUserIds : [actor.id]))) return { ok: false as const, status: 404, message: "Задача не найдена." };
  const readOnly = Boolean(task && taskAudience(task) && actor.role !== "owner");
  const linkedProject = task ? visibleOrders(payload, actor, legacyUserIds).find(order => text(order.id, 80) === text(task.orderId, 80)) : null;
  const due = task ? taskFormDue(text(task.dueAt, 40), text(task.title, 160)) : { date: "", time: "" };
  const responsibleId = task ? text(task.responsibleId, 80) : "";
  return {
    ok: true as const,
    data: {
      me: actor,
      readOnly,
      team,
      palette: taskPalette(colors),
      taskColor: defaultTaskColor(null, colors) || TASK_KIND_COLOR,
      projects,
      task: task
        ? {
            id: text(task.id, 80),
            title: text(task.title, 160),
            date: due.date,
            time: due.time,
            projectId: linkedProject ? text(task.orderId, 80) : "",
            outsideProject: !linkedProject,
            responsibleId: team.some((person) => person.id === responsibleId) ? responsibleId : actor.id,
            color: text(task.color, 7) || defaultTaskColor(linkedProject, colors),
            notes: text(task.notes, 600),
            visibility: taskAudience(task),
            visibleToIds: actor.role === "owner" && Array.isArray(task.visibleToIds) ? task.visibleToIds : [],
          }
        : undefined,
    },
  };
}

export async function saveOfficeTask(input: {
  legacyUserIds: readonly string[] | undefined;
  roles: readonly string[];
  actorUserId: string;
  preview?: boolean;
  body: TaskFormInput & { id?: unknown; from?: unknown };
}) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: WORKSPACE_ID } });
    if (!workspace) return { ok: false as const, status: 404, message: "CRM workspace is not initialized." };
    const stored = structuredClone(workspace.payload) as Row;
    const { view, legacyUserIds } = await directoryView(stored, input.actorUserId, input.roles, Boolean(input.preview));
    const actor = actorOf(view, legacyUserIds.length ? legacyUserIds : input.legacyUserIds, input.roles);
    if (!actor) return { ok: false as const, status: 403, message: "Задачу ставит владелец или менеджер." };
    const taskId = text(input.body.id, 80).replace(/^task:/, "");
    const tasks = rows(view.tasks);
    const existing = taskId ? tasks.find((task) => text(task.id, 80) === taskId) ?? null : null;
    if (taskId && (!existing || !taskVisibleTo(existing, actor.role === "owner", legacyUserIds.length ? legacyUserIds : [actor.id]))) return { ok: false as const, status: 404, message: "Задача не найдена." };
    const planned = planOfficeTask(view, input.body, actor, { existing });
    if (!planned.ok) return { ok: false as const, status: 400, message: planned.message };
    if (existing) {
      const shown = taskFormDue(text(existing.dueAt, 40), text(existing.title, 160));
      if (text(input.body.date, 10) === shown.date && text(input.body.time, 5) === shown.time) {
        planned.task.dueAt = text(existing.dueAt, 40) || planned.task.dueAt;
      }
    }
    // The calendar shows a task only when this save came from «Создать задачу».
    if (text(input.body.from, 20) === "calendar") planned.task.source = "calendar";
    if (planned.task.orderId) {
      const allowed = visibleOrders(view, actor, legacyUserIds).some((order) => text(order.id, 80) === planned.task.orderId);
      if (!allowed) return { ok: false as const, status: 403, message: "Этот проект вам не открыт." };
    }
    const payload = structuredClone(view) as Row;
    if (!Array.isArray(payload.tasks)) payload.tasks = [];
    const list = payload.tasks as Row[];
    if (existing) {
      const index = list.findIndex((task) => text(task.id, 80) === planned.task.id);
      list[index] = { ...existing, ...planned.task, status: text(existing.status, 20) || "open", doneAt: existing.doneAt ?? null };
    } else {
      list.push(planned.task);
    }
    const updated = await prisma.legacyWorkspace.updateMany({
      where: { workspace_id: WORKSPACE_ID, revision: workspace.revision },
      data: { payload: payload as Prisma.InputJsonValue, revision: { increment: 1 }, updated_by: input.actorUserId },
    });
    if (updated.count === 1) return { ok: true as const, data: { id: planned.task.id, task: planned.task } };
  }
  return { ok: false as const, status: 409, message: "Данные CRM сейчас меняются. Сохраните ещё раз." };
}
