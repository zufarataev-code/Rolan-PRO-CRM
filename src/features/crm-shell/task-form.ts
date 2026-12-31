/**
 * One task record of «Задачи» (`db.tasks`). The calendar form writes the same
 * shape as the working section's `addTask`: title, due day, optional hour,
 * responsible person, and the existing `orderId` link. Colour is stored on
 * that same record so the calendar can paint the card.
 */

import { taskAudience, type TaskVisibility } from "./task-visibility";

export const TASK_KIND_COLOR = "#7c3aed";

export const CALENDAR_TASK_PALETTE = [
  { id: "consultation", title: "Консультация", color: "#3b82f6" },
  { id: "measure", title: "Замер", color: "#f5b82e" },
  { id: "install", title: "Монтаж", color: "#22c55e" },
  { id: "complaint", title: "Рекламация", color: "#ef4444" },
  { id: "task", title: "Задача", color: TASK_KIND_COLOR },
  { id: "electric", title: "Электрика", color: "#38bdf8" },
  { id: "finish", title: "Стройка", color: "#c084fc" },
  { id: "film", title: "Плёнка", color: "#22c55e" },
  { id: "silicone", title: "Силикон", color: "#94a3b8" },
  { id: "other", title: "Другое", color: "#f59e0b" },
] as const;

export type TaskPaletteId = (typeof CALENDAR_TASK_PALETTE)[number]["id"];

const WORK_DEFAULTS: Record<string, string> = {
  film: "#22c55e",
  electric: "#38bdf8",
  finish: "#c084fc",
  silicone: "#94a3b8",
  other: "#f59e0b",
};

const HEX = /^#[0-9a-fA-F]{6}$/;

type Row = Record<string, unknown>;

const text = (value: unknown, max = 200) => (typeof value === "string" ? value.trim().slice(0, max) : "");

export function isTaskColor(value: unknown): value is string {
  return typeof value === "string" && HEX.test(value);
}

export function paletteColor(id: string, saved: Record<string, string> = {}) {
  const item = CALENDAR_TASK_PALETTE.find((entry) => entry.id === id);
  const stored = saved[id];
  if (isTaskColor(stored)) return stored;
  return item?.color ?? TASK_KIND_COLOR;
}

export function taskPalette(saved: Record<string, string> = {}) {
  return CALENDAR_TASK_PALETTE.map((item) => ({ ...item, color: paletteColor(item.id, saved) }));
}

function mapWorkText(value: unknown, add: (kind: string) => void) {
  const raw = String(value || "").toLowerCase();
  if (/силикон|silicon|герметик|sealant/.test(raw)) add("silicone");
  if (/блок|питан|электр|провод|power|wiring|electric|transform|трансформ/.test(raw)) add("electric");
  if (/стройк|отделк|finish|construction/.test(raw)) add("finish");
  if (/smart|solar|protective|tint|плёнк|пленк|film|тонир|защитн|privacy|decorative/.test(raw)) add("film");
}

/** Work kinds of a project, the same reading the calendar uses for a service card. */
export function projectWorkKinds(order: Row | null | undefined) {
  if (!order) return [] as string[];
  const kinds = new Set<string>();
  const add = (kind: string) => {
    if (kind === "film" || kind === "silicone" || kind === "electric" || kind === "finish" || kind === "other") kinds.add(kind);
  };
  mapWorkText(order.serviceType, add);
  for (const type of Array.isArray(order.serviceTypes) ? order.serviceTypes : []) mapWorkText(type, add);
  for (const line of Array.isArray(order.extraServices) ? order.extraServices : []) {
    const row = line && typeof line === "object" ? (line as Row) : {};
    mapWorkText(`${row.offeringName || ""} ${row.label || ""} ${row.name || ""} ${row.type || ""}`, add);
  }
  const rooms = order.measurements && typeof order.measurements === "object" ? (order.measurements as Row).rooms : null;
  if (Array.isArray(rooms) && rooms.some((room) => room && typeof room === "object" && Array.isArray((room as Row).windows) && ((room as Row).windows as unknown[]).length)) {
    add("film");
  }
  return [...kinds];
}

/** Default colour of a task: the project's service colour, or the task colour outside a project. */
export function defaultTaskColor(order: Row | null | undefined, saved: Record<string, string> = {}) {
  if (!order) return paletteColor("task", saved);
  const kind = projectWorkKinds(order)[0];
  if (kind) return paletteColor(kind, saved) || WORK_DEFAULTS[kind] || TASK_KIND_COLOR;
  return paletteColor("install", saved);
}

export function taskDueAt(date: string, time: string) {
  const day = text(date, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const hour = text(time, 5);
  if (!hour) return `${day}T00:00:00`;
  if (!/^\d{2}:\d{2}$/.test(hour)) return null;
  return `${day}T${hour}:00`;
}

const OFFICE_ZONE = "America/Los_Angeles";

/** Day and hour the calendar shows for a stored deadline. A zoned timestamp is read in Los Angeles. */
export function taskFormDue(dueAt: string, title = "") {
  const due = text(dueAt, 40);
  if (!due) return { date: "", time: "" };
  const legacyUtc = !/(?:Z|[+-]\d{2}:?\d{2})$/.test(due)
    && (/^📞 Перезвонить:/.test(title) || /^AI follow-up:/.test(title));
  const stamp = legacyUtc ? `${due}Z` : due;
  const zoned = /(?:Z|[+-]\d{2}:?\d{2})$/.test(stamp);
  if (!zoned) {
    const timeMatch = /T(\d{2}):(\d{2})/.exec(due);
    const hasTime = Boolean(timeMatch) && !(timeMatch?.[1] === "00" && timeMatch?.[2] === "00");
    return { date: due.slice(0, 10), time: hasTime && timeMatch ? `${timeMatch[1]}:${timeMatch[2]}` : "" };
  }
  const at = new Date(stamp);
  if (!Number.isFinite(at.getTime())) return { date: due.slice(0, 10), time: "" };
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: OFFICE_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? "";
  return { date: `${part("year")}-${part("month")}-${part("day")}`, time: `${part("hour")}:${part("minute")}` };
}

export type TaskFormInput = {
  title?: unknown;
  date?: unknown;
  time?: unknown;
  projectId?: unknown;
  outsideProject?: unknown;
  responsibleId?: unknown;
  color?: unknown;
  notes?: unknown;
  visibility?: unknown;
  visibleToIds?: unknown;
};

export type TaskFormPerson = { id: string; name: string; role: string };

export type PlannedTask = {
  id: string;
  title: string;
  dueAt: string | null;
  teamIds: string[];
  responsibleId: string | null;
  clientId: string | null;
  orderId: string | null;
  notes: string;
  color: string;
  status: "open";
  createdAt: string;
  createdBy: string;
  doneAt: null;
  /** Only a save from the calendar form. The calendar shows a task only with this stamp. */
  source?: "calendar";
  visibility?: TaskVisibility;
  visibleToIds?: string[];
};

/** Editing keeps every person already on the task. A new responsible person is added, and nobody is dropped. */
function keptTeamIds(existing: Row | null | undefined, responsibleId: string) {
  if (!existing) return [responsibleId];
  const prior = Array.isArray(existing.teamIds) ? existing.teamIds.map((id) => text(id, 80)).filter(Boolean) : [];
  const ids = [...new Set(prior)];
  if (responsibleId && !ids.includes(responsibleId)) ids.push(responsibleId);
  return ids.length ? ids : [responsibleId];
}

export function planOfficeTask(
  payload: { tasks?: unknown; orders?: unknown; users?: unknown; settings?: unknown },
  input: TaskFormInput,
  actor: { id: string; role: string },
  options: { existing?: Row | null; now?: Date; id?: string } = {},
): { ok: true; task: PlannedTask } | { ok: false; message: string } {
  if (actor.role !== "owner" && actor.role !== "manager") {
    return { ok: false, message: "Задачу ставит владелец или менеджер." };
  }
  const title = text(input.title, 160);
  if (!title) return { ok: false, message: "Напишите, что нужно сделать." };
  const date = text(input.date, 10);
  const dueAt = date ? taskDueAt(date, text(input.time, 5)) : null;
  if (date && !dueAt) return { ok: false, message: "Проверьте дату и время." };

  const outside = input.outsideProject === true || text(input.projectId, 80) === "" || text(input.projectId, 80) === "outside";
  const projectId = outside ? "" : text(input.projectId, 80);
  const orders = Array.isArray(payload.orders) ? payload.orders.filter((item): item is Row => Boolean(item) && typeof item === "object") : [];
  const order = projectId ? orders.find((item) => text(item.id, 80) === projectId) : null;
  if (projectId && !order) return { ok: false, message: "Такого проекта нет." };

  const users = Array.isArray(payload.users) ? payload.users.filter((item): item is Row => Boolean(item) && typeof item === "object") : [];
  const team = users.filter((user) => user.active !== false && text(user.id, 80));
  const wanted = text(input.responsibleId, 80) || actor.id;
  const person = team.find((user) => text(user.id, 80) === wanted);
  if (!person) return { ok: false, message: "Выберите ответственного из команды." };

  const saved = payload.settings && typeof payload.settings === "object" ? ((payload.settings as Row).calendarColors as Record<string, string> | undefined) ?? {} : {};
  const fallback = defaultTaskColor(order, saved);
  const color = isTaskColor(input.color) ? input.color : fallback;
  const existing = options.existing;
  const now = options.now ?? new Date();
  const responsibleId = text(person.id, 80);
  const prior = existing ? taskAudience(existing) : undefined;
  const visibility = input.visibility === "legacy" ? undefined : input.visibility ?? prior;
  let audience: Pick<PlannedTask, "visibility" | "visibleToIds"> = {};
  if (visibility !== undefined || prior) {
    if (actor.role !== "owner") return { ok: false, message: "Видимость задачи меняет владелец." };
    if (visibility !== "owner" && visibility !== "selected" && visibility !== "team") return { ok: false, message: "Выберите, кому видна задача." };
    const raw = input.visibleToIds ?? existing?.visibleToIds ?? [];
    if (!Array.isArray(raw) || raw.some(id => typeof id !== "string" || !team.some(user => user.id === id))) return { ok: false, message: "Выберите сотрудников из команды." };
    const selected = [...new Set(raw as string[])];
    if (visibility === "selected" && !selected.length) return { ok: false, message: "Выберите хотя бы одного сотрудника." };
    if (person.role !== "owner" && (visibility === "owner" || (visibility === "selected" && !selected.includes(responsibleId)))) return { ok: false, message: "Ответственный должен видеть задачу." };
    audience = { visibility, visibleToIds: visibility === "selected" ? selected : [] };
  }

  return {
    ok: true,
    task: {
      id: existing ? text(existing.id, 80) : options.id || `t_${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
      title,
      dueAt,
      teamIds: keptTeamIds(existing, responsibleId),
      ...audience,
      responsibleId,
      clientId: order ? text(order.clientId, 80) || null : existing && !audience.visibility ? text(existing.clientId, 80) || null : null,
      orderId: order ? text(order.id, 80) : null,
      notes: text(input.notes, 600) || (existing ? text(existing.notes, 600) : ""),
      color,
      status: "open",
      createdAt: existing ? text(existing.createdAt, 40) || now.toISOString() : now.toISOString(),
      createdBy: existing ? text(existing.createdBy, 80) || actor.id : actor.id,
      doneAt: null,
    },
  };
}

export function searchTaskProjects(
  orders: Row[],
  clients: Row[],
  query: string,
  saved: Record<string, string> = {},
) {
  const needle = query.trim().toLowerCase();
  const nameOf = (id: unknown) => {
    const client = clients.find((item) => text(item.id, 80) === text(id, 80));
    return client ? text(client.name, 120) : "";
  };
  return orders
    .filter((order) => order && text(order.id, 80) && !order.archived)
    .map((order) => ({
      id: text(order.id, 80),
      number: text(order.number, 40) || "Проект",
      client: nameOf(order.clientId) || "Без клиента",
      address: text(order.address, 160),
      color: defaultTaskColor(order, saved),
    }))
    .filter((row) => !needle || `${row.number} ${row.client} ${row.address}`.toLowerCase().includes(needle))
    .slice(0, 40);
}
