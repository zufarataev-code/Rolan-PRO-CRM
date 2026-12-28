import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";

/**
 * Tasks of the working CRM for the gateway (Claude, ChatGPT).
 *
 * Owner, 2026-12-07: «настрой шлюз нашего агента CRM, чтобы ты и GPT могли ими управлять». The team is managed
 * through tasks: the assistant sees who is in the team, what is assigned and overdue, and sets a task for a
 * person — the same record «Задачи» shows (`db.tasks`), written with the workspace revision check. It never
 * closes, edits or deletes a task, and never touches a project, a client or money.
 */

type Row = Record<string, unknown>;
export type TaskScope = string[] | null;

const WORKSPACE_ID = "primary";
const MAX_ATTEMPTS = 4;

/** The CRM keeps a task's deadline as the wall clock of the company's time zone, without an offset. */
const CRM_TIME_ZONE = "America/Los_Angeles";

/** `2026-12-08T10:00:00` in the CRM's time zone for an instant. */
export function wallClock(date: Date, timeZone = CRM_TIME_ZONE) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}:${get("second")}`;
}

/** The instant a stored deadline means: with an offset as written, without one as the CRM's wall clock. */
export function instantOf(value: string, timeZone = CRM_TIME_ZONE) {
  const raw = value.trim();
  if (!raw) return NaN;
  if (/(Z|[+-]\d{2}:?\d{2})$/i.test(raw)) return new Date(raw).getTime();
  const asUtc = new Date(`${raw.length <= 10 ? `${raw}T00:00:00` : raw}Z`).getTime();
  if (Number.isNaN(asUtc)) return NaN;
  let guess = asUtc;
  for (let pass = 0; pass < 2; pass++) guess = asUtc - (new Date(`${wallClock(new Date(guess), timeZone)}Z`).getTime() - guess);
  return guess;
}

/**
 * The working CRM draws a task's title and notes as markup. Text that comes from outside must stay text:
 * angle brackets, quotes and backticks are replaced with look-alike characters that cannot start a tag
 * or leave an attribute.
 */
export function plainText(value: string) {
  return value.replace(/</g, "‹").replace(/>/g, "›").replace(/"/g, "”").replace(/'/g, "’").replace(/`/g, "’");
}

const text = (value: unknown, max = 200) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const rows = (value: unknown): Row[] =>
  Array.isArray(value) ? value.filter((item): item is Row => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];

async function readWorkspace() {
  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: WORKSPACE_ID }, select: { payload: true, revision: true } });
  const payload = workspace?.payload;
  if (!workspace || !payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  return { payload: payload as Row, revision: workspace.revision };
}

export function teamOf(payload: Row) {
  return rows(payload.users)
    .filter((user) => user.active !== false && text(user.id, 80))
    .map((user) => ({ id: text(user.id, 80), name: text(user.name, 120), role: text(user.role, 40) }));
}

/** A person by id or by name (whole name first, then a unique part of it). */
export function findPerson(team: ReturnType<typeof teamOf>, wanted: string) {
  const want = wanted.trim().toLowerCase();
  if (!want) return { person: null, problem: "responsible is required: a CRM user id or name (see list_crm_team)." };
  const byId = team.find((user) => user.id.toLowerCase() === want);
  if (byId) return { person: byId, problem: "" };
  const exact = team.filter((user) => user.name.toLowerCase() === want);
  const partial = exact.length ? exact : team.filter((user) => user.name.toLowerCase().includes(want));
  if (partial.length === 1) return { person: partial[0], problem: "" };
  return { person: null, problem: partial.length ? `Several people match «${wanted}»: ${partial.map((user) => user.name).join(", ")}.` : `No active CRM user «${wanted}».` };
}

export function taskSummary(task: Row, names: Map<string, string>) {
  return {
    id: text(task.id, 80),
    title: text(task.title, 200),
    status: text(task.status, 20) || "open",
    due_at: text(task.dueAt, 40) || null,
    responsible_id: text(task.responsibleId, 80) || null,
    responsible: names.get(text(task.responsibleId, 80)) || null,
    crm_client_id: text(task.clientId, 80) || null,
    notes: text(task.notes, 600),
    created_at: text(task.createdAt, 40) || null,
    done_at: text(task.doneAt, 40) || null,
  };
}

export function filterTasks(payload: Row, args: Row, scope: TaskScope, now = new Date()) {
  const team = teamOf(payload);
  const names = new Map(team.map((user) => [user.id, user.name]));
  const status = text(args.status, 20).toLowerCase() || "open";
  const query = text(args.query, 80).toLowerCase();
  const who = text(args.responsible, 120);
  const person = who ? findPerson(team, who).person : null;
  let list = rows(payload.tasks);
  if (scope) list = list.filter((task) => scope.includes(text(task.responsibleId, 80)) || (Array.isArray(task.teamIds) && task.teamIds.some((id) => scope.includes(String(id)))));
  if (status === "overdue") list = list.filter((task) => text(task.status, 20) !== "done" && instantOf(text(task.dueAt, 40)) < now.getTime());
  else if (status !== "all") list = list.filter((task) => (status === "done" ? text(task.status, 20) === "done" : text(task.status, 20) !== "done"));
  if (who) list = person ? list.filter((task) => text(task.responsibleId, 80) === person.id) : [];
  if (query) list = list.filter((task) => `${text(task.title, 200)} ${text(task.notes, 600)}`.toLowerCase().includes(query));
  list.sort((a, b) => String(a.dueAt || "9999").localeCompare(String(b.dueAt || "9999")));
  const limit = Math.min(Math.max(Number(args.limit) || 30, 1), 100);
  const offset = Math.max(Number(args.offset) || 0, 0);
  return { total: list.length, items: list.slice(offset, offset + limit).map((task) => taskSummary(task, names)) };
}

export async function listCrmTeam() {
  const workspace = await readWorkspace();
  if (!workspace) return { total: 0, items: [] as ReturnType<typeof teamOf> };
  const items = teamOf(workspace.payload);
  return { total: items.length, items };
}

export async function listCrmTasks(args: Row, scope: TaskScope) {
  const workspace = await readWorkspace();
  if (!workspace) return { total: 0, items: [] as ReturnType<typeof taskSummary>[] };
  return filterTasks(workspace.payload, args, scope);
}

export type AddTaskResult = { ok: true; added: boolean; task: ReturnType<typeof taskSummary> } | { ok: false; code: string; message: string };

/** The task to add, or why not. The same title for the same person at the same time is one task, never two. */
export function planTask(payload: Row, args: Row, input: { scope: TaskScope; source: string }, now = new Date()) {
  const title = plainText(text(args.title, 160));
  if (!title) return { ok: false as const, code: "invalid_payload", message: "title is required." };
  const team = teamOf(payload);
  const found = findPerson(team, text(args.responsible, 120));
  const person = found.person;
  if (!person) return { ok: false as const, code: "invalid_payload", message: found.problem };
  if (input.scope && !input.scope.includes(person.id)) {
    return { ok: false as const, code: "forbidden", message: "This key sets tasks only for its own manager." };
  }
  const dueRaw = text(args.due_at, 40);
  const due = dueRaw ? new Date(dueRaw) : new Date(now.getTime() + 24 * 3600 * 1000);
  if (Number.isNaN(due.getTime())) return { ok: false as const, code: "invalid_payload", message: "due_at must be an ISO date-time." };

  // A project by its number or id gives the task its client, so it shows in the client's card.
  const projectRef = text(args.project, 80).toLowerCase();
  const project = projectRef
    ? rows(payload.orders).find((order) => text(order.id, 80).toLowerCase() === projectRef || text(order.number, 80).toLowerCase() === projectRef)
    : undefined;
  if (projectRef && !project) return { ok: false as const, code: "not_found", message: `Project «${text(args.project, 80)}» is not among the open CRM projects.` };

  // The letter to answer: «Открыть письмо» on the task (Owner, 2026-12-28).
  const mailMessageId = text(args.mail_message_id, 200);
  if (mailMessageId && !/^[a-zA-Z0-9_-]{1,128}$/.test(mailMessageId)) return { ok: false as const, code: "invalid_payload", message: "mail_message_id must be the Gmail message id of the letter." };

  const names = new Map(team.map((user) => [user.id, user.name]));
  // Stored the way the CRM's own «Задачи» stores it; compared as an instant, so a task made in the browser
  // for the same moment is recognized.
  const dueAt = wallClock(due);
  const same = rows(payload.tasks).find(
    (task) => text(task.status, 20) !== "done" && text(task.title, 200) === title && text(task.responsibleId, 80) === person.id && instantOf(text(task.dueAt, 40)) === instantOf(dueAt),
  );
  if (same) return { ok: true as const, added: false, task: same, names };

  const owner = team.find((user) => user.role === "owner");
  const who = input.source === "claude" ? "Claude" : input.source === "chatgpt" ? "ChatGPT" : "ИИ-ассистент";
  const notes = [project ? `Проект ${text(project.number, 80)}.` : "", plainText(text(args.notes, 2000)), `Поставил ${who} через шлюз CRM.`].filter(Boolean).join("\n");
  const task: Row = {
    id: `t_ai_${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
    title,
    dueAt,
    teamIds: [person.id],
    responsibleId: person.id,
    clientId: project ? text(project.clientId, 80) || null : null,
    // The task opens its project from «Задачи» (Owner, 2026-12-19).
    orderId: project ? text(project.id, 80) || null : null,
    notes,
    status: "open",
    createdAt: now.toISOString(),
    createdBy: owner?.id ?? person.id,
    doneAt: null,
    source: `ai_gateway_${input.source}`,
    ...(mailMessageId ? { mailMessageId } : {}),
  };
  return { ok: true as const, added: true, task, names };
}

export async function addCrmTask(args: Row, input: { actorUserId: string; scope: TaskScope; source: string }): Promise<AddTaskResult> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const workspace = await readWorkspace();
    if (!workspace) return { ok: false, code: "workspace_not_initialized", message: "CRM workspace is not initialized." };
    const payload = structuredClone(workspace.payload) as Row;
    const plan = planTask(payload, args, input);
    if (!plan.ok) return plan;
    if (!plan.added) return { ok: true, added: false, task: taskSummary(plan.task, plan.names) };
    if (!Array.isArray(payload.tasks)) payload.tasks = [];
    (payload.tasks as Row[]).push(plan.task);
    const updated = await prisma.legacyWorkspace.updateMany({
      where: { workspace_id: WORKSPACE_ID, revision: workspace.revision },
      data: { payload: payload as Prisma.InputJsonValue, revision: { increment: 1 }, updated_by: input.actorUserId },
    });
    if (updated.count === 1) return { ok: true, added: true, task: taskSummary(plan.task, plan.names) };
    // Someone saved in between: read again and plan again.
  }
  return { ok: false, code: "revision_conflict", message: "CRM data kept changing; try again." };
}
