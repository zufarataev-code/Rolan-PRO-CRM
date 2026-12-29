import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { MCP_TOOLS } from "@/lib/mcp/tools";
import { isOperationsAgentWriteAction } from "@/lib/operations-agent/policy";

// The module pulls the database client in; its pure rules are compiled here on their own.
async function rules() {
  const source = readFileSync("src/lib/operations-agent/crm-tasks.ts", "utf8");
  const pure = source.slice(source.indexOf("type Row ="), source.indexOf("export async function listCrmTeam")) + source.slice(source.indexOf("export type AddTaskResult"), source.indexOf("export async function addCrmTask"));
  const body = pure.slice(0, pure.indexOf("async function readWorkspace")) + pure.slice(pure.indexOf("export function teamOf"));
  const ts = await import("typescript");
  const js = ts.transpileModule(`${body}\nexports.api = { teamOf, findPerson, filterTasks, planTask, wallClock, instantOf, plainText };`, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const box: { api?: any } = {};
  new Function("exports", js)(box);
  return box.api;
}

const payload = () => ({
  users: [
    { id: "u_o1", name: "Zufar", role: "owner" },
    { id: "u_m1", name: "Misha Ivanov", role: "manager" },
    { id: "u_m2", name: "Misha Petrov", role: "manager" },
    { id: "u_x", name: "Old", role: "manager", active: false },
  ],
  orders: [{ id: "o1", number: "R-261204-419", clientId: "c1" }],
  tasks: [
    { id: "t1", title: "Позвонить", responsibleId: "u_m1", teamIds: ["u_m1"], status: "open", dueAt: "2026-12-01T10:00:00.000Z" },
    { id: "t2", title: "Сделано", responsibleId: "u_m2", teamIds: ["u_m2"], status: "done", dueAt: "2026-12-02T10:00:00.000Z" },
  ],
});
const now = new Date("2026-12-07T20:00:00.000Z");

// Owner, 2026-12-07: «настрой шлюз нашего агента CRM, чтобы ты и GPT могли ими управлять».
test("the gateway sees the team and tasks, and setting a task is a write the owner switches on", () => {
  const byName = (name: string) => MCP_TOOLS.find((tool) => tool.name === name);
  assert.equal(byName("list_crm_team")?.write, false);
  assert.equal(byName("list_crm_tasks")?.write, false);
  assert.equal(byName("add_crm_task")?.write, true);
  assert.equal(isOperationsAgentWriteAction("add_crm_task"), true);
  const source = readFileSync("src/lib/operations-agent/crm-tasks.ts", "utf8");
  assert.doesNotMatch(source, /\.delete\(|\.deleteMany\(|splice\(|status = "done"/, "never closes or removes a task");
  assert.match(source, /where: \{ workspace_id: WORKSPACE_ID, revision: workspace\.revision \}/);
});

test("a person is found by id or name; an ambiguous or inactive name is refused", async () => {
  const { teamOf, findPerson } = await rules();
  const team = teamOf(payload());
  assert.equal(team.length, 3);
  assert.equal(findPerson(team, "u_m2").person.name, "Misha Petrov");
  assert.equal(findPerson(team, "zufar").person.id, "u_o1");
  assert.equal(findPerson(team, "Misha").person, null);
  assert.match(findPerson(team, "Misha").problem, /Several people/);
  assert.equal(findPerson(team, "Old").person, null);
});

test("tasks are listed open by default, overdue on request, and a manager's key sees only its own", async () => {
  const { filterTasks } = await rules();
  assert.deepEqual(filterTasks(payload(), {}, null, now).items.map((task: any) => task.id), ["t1"]);
  assert.equal(filterTasks(payload(), { status: "overdue" }, null, now).total, 1);
  assert.equal(filterTasks(payload(), { status: "all" }, null, now).total, 2);
  assert.equal(filterTasks(payload(), { status: "all" }, ["u_m2"], now).items[0].id, "t2");
  assert.equal(filterTasks(payload(), { responsible: "Petrov", status: "all" }, null, now).total, 1);
});

test("a task is planned for the person with the project's client, and never twice", async () => {
  const { planTask } = await rules();
  const data = payload();
  const plan = planTask(data, { title: "Перезвонить клиенту", responsible: "Misha Ivanov", due_at: "2026-12-08T10:00:00-08:00", project: "r-261204-419", notes: "Спросить про шторы" }, { scope: null, source: "claude" }, now);
  assert.equal(plan.ok && plan.added, true);
  assert.equal(plan.task.responsibleId, "u_m1");
  assert.equal(plan.task.clientId, "c1");
  assert.equal(plan.task.dueAt, "2026-12-08T10:00:00", "the CRM's own format: Los Angeles wall clock");
  assert.equal(plan.task.createdBy, "u_o1");
  assert.match(plan.task.notes, /Проект R-261204-419\.\nСпросить про шторы\nПоставил Claude через шлюз CRM\./);
  data.tasks.push(plan.task);
  const again = planTask(data, { title: "Перезвонить клиенту", responsible: "u_m1", due_at: "2026-12-08T10:00:00-08:00" }, { scope: null, source: "chatgpt" }, now);
  assert.equal(again.ok && again.added, false);
  assert.equal(planTask(data, { title: "X", responsible: "Zufar" }, { scope: ["u_m1"], source: "claude" }, now).code, "forbidden");
  assert.equal(planTask(data, { title: "X", responsible: "Zufar", project: "R-000" }, { scope: null, source: "claude" }, now).code, "not_found");
  assert.equal(planTask(data, { title: "", responsible: "Zufar" }, { scope: null, source: "claude" }, now).code, "invalid_payload");
  assert.equal(planTask(data, { title: "X", responsible: "Zufar" }, { scope: null, source: "claude" }, now).task.dueAt, "2026-12-08T12:00:00");
});

// Review of PR 692.
test("text from outside cannot become markup in the CRM, and deadlines are compared in the CRM's time zone", async () => {
  const { planTask, filterTasks, instantOf, wallClock, plainText } = await rules();
  assert.equal(plainText(`<img src=x onerror="alert(1)">`), "‹img src=x onerror=”alert(1)”›");
  const data = payload();
  const plan = planTask(data, { title: "<b>Срочно</b>", responsible: "Zufar", notes: "<script>alert('x')</script>" }, { scope: null, source: "claude" }, now);
  assert.doesNotMatch(`${plan.task.title}${plan.task.notes}`, /[<>"'`]/);
  // 10:00 in Los Angeles, written by the browser without an offset, is 18:00 UTC in December and 17:00 UTC in July.
  assert.equal(new Date(instantOf("2026-12-08T10:00:00")).toISOString(), "2026-12-08T18:00:00.000Z");
  assert.equal(new Date(instantOf("2026-07-08T10:00:00")).toISOString(), "2026-07-08T17:00:00.000Z");
  assert.equal(new Date(instantOf("2026-12-08T18:00:00.000Z")).toISOString(), "2026-12-08T18:00:00.000Z");
  assert.equal(wallClock(new Date("2026-12-08T18:00:00Z")), "2026-12-08T10:00:00");
  // A browser task for 10:00 is not overdue at 07:00 Los Angeles, and is at 11:00.
  const one = { ...payload(), tasks: [{ id: "b1", title: "Замер", responsibleId: "u_m1", teamIds: ["u_m1"], status: "open", dueAt: "2026-12-08T10:00:00" }] };
  assert.equal(filterTasks(one, { status: "overdue" }, null, new Date("2026-12-08T15:00:00Z")).total, 0);
  assert.equal(filterTasks(one, { status: "overdue" }, null, new Date("2026-12-08T19:00:00Z")).total, 1);
  // The same task for the same moment, made in the browser, is not added again.
  const again = planTask(one, { title: "Замер", responsible: "u_m1", due_at: "2026-12-08T10:00:00-08:00" }, { scope: null, source: "chatgpt" }, now);
  assert.equal(again.added, false);
});

// Owner, 2026-12-28: «задачу пишешь, ответить, а нету ссылок на эту почту. Как нам найти?»
test("a task about a letter keeps the letter, so «Открыть письмо» works; a wrong id is refused", async () => {
  const { planTask } = await rules();
  const letter = planTask(payload(), { title: "Ответить на письмо", responsible: "Misha Ivanov", mail_message_id: "18f0abc_-9" }, { scope: null, source: "codex", actorUserId: "u" }, now);
  assert.equal(letter.ok && letter.task.mailMessageId, "18f0abc_-9");
  const plain = planTask(payload(), { title: "Позвонить поставщику", responsible: "Misha Ivanov" }, { scope: null, source: "codex", actorUserId: "u" }, now);
  assert.equal("mailMessageId" in plain.task, false);
  const wrong = planTask(payload(), { title: "Ответить", responsible: "Misha Ivanov", mail_message_id: "https://evil.example/?a=1" }, { scope: null, source: "codex", actorUserId: "u" }, now);
  assert.deepEqual([wrong.ok, wrong.code], [false, "invalid_payload"]);
  const tool = MCP_TOOLS.find((item) => item.name === "add_crm_task");
  assert.ok((tool?.inputSchema as any).properties.mail_message_id);
});
