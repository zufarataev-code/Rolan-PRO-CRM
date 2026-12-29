import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import { staffCardId } from "@/features/crm-shell/quick-project";
import { crmViewerRole } from "@/features/crm-shell/server";
import { defaultTaskColor, planOfficeTask, searchTaskProjects, taskPalette, TASK_KIND_COLOR, type TaskFormInput } from "@/features/crm-shell/task-form";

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

function actorOf(payload: Row, legacyUserIds: readonly string[] | undefined, roles: readonly string[]) {
  const role = crmViewerRole(roles);
  if (role !== "owner" && role !== "manager") return null;
  const id = staffCardId(rows(payload.users), legacyUserIds, role);
  if (!id) return null;
  const card = rows(payload.users).find((user) => text(user.id, 80) === id);
  return { id, role, name: text(card?.name, 120) || (role === "owner" ? "Владелец" : "Менеджер") };
}

function visibleOrders(payload: Row, actor: { id: string; role: string }) {
  const orders = rows(payload.orders);
  if (actor.role === "owner") return orders;
  return orders.filter((order) => text(order.managerId, 80) === actor.id);
}

export async function readTaskForm(input: {
  legacyUserIds: readonly string[] | undefined;
  roles: readonly string[];
  taskId?: string;
  query?: string;
}) {
  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: WORKSPACE_ID } });
  if (!workspace) return { ok: false as const, status: 404, message: "CRM workspace is not initialized." };
  const payload = workspace.payload as Row;
  const actor = actorOf(payload, input.legacyUserIds, input.roles);
  if (!actor) return { ok: false as const, status: 403, message: "Задачу ставит владелец или менеджер." };
  const colors = savedColors(payload);
  const clients = rows(payload.clients);
  const projects = searchTaskProjects(visibleOrders(payload, actor), clients, input.query ?? "", colors);
  const team = rows(payload.users)
    .filter((user) => user.active !== false && text(user.id, 80))
    .map((user) => ({ id: text(user.id, 80), name: text(user.name, 120) || "Сотрудник", role: text(user.role, 40) }));
  const taskId = text(input.taskId, 80).replace(/^task:/, "");
  const stored = taskId ? rows(payload.tasks).find((task) => text(task.id, 80) === taskId) : null;
  const due = stored ? text(stored.dueAt, 40) : "";
  const timeMatch = /T(\d{2}):(\d{2})/.exec(due);
  const hasTime = Boolean(timeMatch) && !(timeMatch?.[1] === "00" && timeMatch?.[2] === "00");
  return {
    ok: true as const,
    data: {
      me: actor,
      team,
      palette: taskPalette(colors),
      taskColor: defaultTaskColor(null, colors) || TASK_KIND_COLOR,
      projects,
      task: stored
        ? {
            id: text(stored.id, 80),
            title: text(stored.title, 160),
            date: due.slice(0, 10),
            time: hasTime && timeMatch ? `${timeMatch[1]}:${timeMatch[2]}` : "",
            projectId: text(stored.orderId, 80),
            outsideProject: !text(stored.orderId, 80),
            responsibleId: text(stored.responsibleId, 80) || actor.id,
            color: text(stored.color, 7) || defaultTaskColor(rows(payload.orders).find((order) => text(order.id, 80) === text(stored.orderId, 80)) ?? null, colors),
            notes: text(stored.notes, 600),
          }
        : undefined,
    },
  };
}

export async function saveOfficeTask(input: {
  legacyUserIds: readonly string[] | undefined;
  roles: readonly string[];
  actorUserId: string;
  body: TaskFormInput & { id?: unknown };
}) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: WORKSPACE_ID } });
    if (!workspace) return { ok: false as const, status: 404, message: "CRM workspace is not initialized." };
    const payload = structuredClone(workspace.payload) as Row;
    const actor = actorOf(payload, input.legacyUserIds, input.roles);
    if (!actor) return { ok: false as const, status: 403, message: "Задачу ставит владелец или менеджер." };
    const taskId = text(input.body.id, 80).replace(/^task:/, "");
    const tasks = rows(payload.tasks);
    const existing = taskId ? tasks.find((task) => text(task.id, 80) === taskId) ?? null : null;
    if (taskId && !existing) return { ok: false as const, status: 404, message: "Задача не найдена." };
    const planned = planOfficeTask(payload, input.body, actor, { existing });
    if (!planned.ok) return { ok: false as const, status: 400, message: planned.message };
    if (planned.task.orderId) {
      const allowed = visibleOrders(payload, actor).some((order) => text(order.id, 80) === planned.task.orderId);
      if (!allowed) return { ok: false as const, status: 403, message: "Этот проект вам не открыт." };
    }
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
