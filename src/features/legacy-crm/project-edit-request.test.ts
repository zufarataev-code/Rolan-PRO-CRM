import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-11-22: the clear project card has «Редактировать»; a manager asks
// the owner before changing a closed project.
const cabinet = readFileSync(join(process.cwd(), "private/legacy/project-cabinet.js"), "utf8");
const html = readFileSync(join(process.cwd(), "private/legacy/rolanpro-crm-cloud.html"), "utf8");

function sandbox(users: any[], current: string) {
  const ctx: any = {
    db: { users, notifications: [] as any[] },
    state: { currentUserId: current },
    orders: [] as any[],
    rendered: 0,
  };
  ctx.getOrder = (id: string) => ctx.orders.find((o: any) => o.id === id);
  ctx.getUser = (id: string) => users.find(u => u.id === id);
  ctx.currentUser = () => ctx.getUser(ctx.state.currentUserId);
  ctx.pushInAppNotification = (userId: string, title: string) => ctx.db.notifications.push({ userId, title });
  ctx.uid = (() => { let n = 0; return () => `id${++n}`; })();
  ctx.save = () => {};
  ctx.render = () => { ctx.rendered += 1; };
  ctx.prompt = () => ctx.promptAnswer;
  ctx.promptAnswer = "поменять адрес";
  ctx.confirm = () => true;
  ctx.alerts = [] as string[];
  ctx.alert = (message: string) => ctx.alerts.push(message);
  ctx.statuses = [] as string[];
  ctx.cloudStatus = (message: string) => ctx.statuses.push(message);
  ctx.jsQuote = (v: string) => v;
  ctx.academyEsc = (v: string) => v;
  ctx.fmtDateTime = (v: string) => v;
  vm.createContext(ctx);
  vm.runInContext(cabinet, ctx);
  return ctx;
}

const users = [
  { id: "own", role: "owner", name: "Zufar" },
  { id: "mgr", role: "manager", name: "Misha" },
];

test("a manager is locked only on a closed project", () => {
  const ctx = sandbox(users, "mgr");
  assert.equal(ctx.projectEditLocked({ status: "measurement_done" }, users[1]), false);
  assert.equal(ctx.projectEditLocked({ status: "completed" }, users[1]), true);
  assert.equal(ctx.projectEditLocked({ status: "completed" }, users[0]), false);
});

test("request notifies the owner and approval unlocks for 24 hours", () => {
  const ctx = sandbox(users, "mgr");
  const order: any = { id: "o1", number: "R-1", status: "completed" };
  ctx.orders.push(order);
  ctx.projectEditRequest("o1");
  assert.equal(order.editRequests.length, 1);
  assert.equal(ctx.db.notifications[0].userId, "own");
  ctx.projectEditRequest("o1");
  assert.equal(order.editRequests.length, 1, "no duplicate pending request");

  ctx.state.currentUserId = "own";
  ctx.projectEditDecide("o1", order.editRequests[0].id, true);
  assert.equal(order.editRequests[0].status, "approved");
  assert.equal(ctx.projectEditLocked(order, users[1]), false);
  assert.equal(ctx.db.notifications.at(-1).userId, "mgr");
});

test("a manager cannot approve, and a declined request keeps the lock", () => {
  const ctx = sandbox(users, "mgr");
  const order: any = { id: "o2", status: "payment_received", editRequests: [{ id: "r", by: "mgr", status: "pending" }] };
  ctx.orders.push(order);
  ctx.projectEditDecide("o2", "r", true);
  assert.equal(order.editRequests[0].status, "pending");
  ctx.state.currentUserId = "own";
  ctx.projectEditDecide("o2", "r", false);
  assert.equal(ctx.projectEditLocked(order, users[1]), true);
});

test("the card hides editing for a locked manager and shows the edit button", () => {
  assert.match(html, /const canManage = orderUserCanManage\(u\) && !editLocked;/);
  assert.match(html, /return editBanner \+ projectCabinetHtml/);
  assert.match(cabinet, /onclick="projectEditStart\('\$\{oid\}'\)">✏️ Редактировать<span class="project-entry-long"> проект<\/span><\/button>/);
});

test("cancelling the prompt sends nothing", () => {
  const ctx = sandbox(users, "mgr");
  ctx.promptAnswer = null;
  const order: any = { id: "o3", status: "completed" };
  ctx.orders.push(order);
  ctx.projectEditRequest("o3");
  assert.equal(order.editRequests, undefined);
  assert.equal(ctx.db.notifications.length, 0);
});

test("every mutating handler of a locked project is guarded", () => {
  const ctx = sandbox(users, "mgr");
  ctx.promptAnswer = null;
  ctx.orders.push({ id: "o4", status: "payment_received" }, { id: "o5", status: "proposal_sent" });
  assert.equal(ctx.projectEditBlocked("o4"), true);
  assert.equal(ctx.projectEditBlocked("o5"), false);
  const stages = readFileSync(join(process.cwd(), "private/legacy/production-stages.js"), "utf8");
  for (const name of ["changeStatus", "openPaymentModal", "markDepositReceived", "kanbanMoveOrder", "orderKanbanAdvance", "openManagerMeasureModal", "openProjectEstimateWorkspace", "scheduleInstallationPrompt", "openServiceCashier", "projectSetServiceProgress"]) {
    assert.match(html, new RegExp(`function ${name}\\([^)]*\\) \\{\\n[^\\n]*projectEditBlocked\\(`), name);
  }
  assert.match(stages, /function openProjectInvoice\(oid\) \{\n[^\n]*projectEditBlocked\(oid\)/);
});

// P0, 2026-12-06 (#6): after the act the card is locked; the manager's «Отметить оплату»
// sent the request with only a corner badge that «Сохранено» overwrote at once.
// What cloudPersist keeps from the server's save answer (edit_request_updates) — round 5.
function serverAnswer(ctx: any, orders: any[]) {
  ctx.cloudBaseSnapshot = { orders };
  ctx.cloudServerEditRequests = new Map(orders.map((order: any) => [order.id, order.editRequests || []]));
}

function serverSandbox(mode: "confirm" | "refuse" | "offline") {
  const ctx = sandbox(users, "mgr");
  ctx.cloudBaseSnapshot = null;
  ctx.cloudServerEditRequests = null;
  ctx.cloudPersistConfirmed = async () => {
    if (mode === "offline") return false;
    const saved = JSON.parse(JSON.stringify(ctx.orders));
    // A refused project is set aside: the server copy has no new request.
    if (mode === "refuse") saved.forEach((order: any) => { order.editRequests = (order.editRequests || []).filter((r: any) => r.status !== "pending"); });
    serverAnswer(ctx, saved);
    return true;
  };
  return ctx;
}

test("a new request says «Запрос ушёл владельцу» only after the server holds it", async () => {
  const ctx = serverSandbox("confirm");
  const order: any = { id: "p1", number: "R-1", status: "act_signed" };
  ctx.orders.push(order);
  await ctx.projectEditRequest("p1");
  assert.equal(order.editRequests.length, 1);
  assert.equal(ctx.alerts.length, 1);
  assert.match(ctx.alerts[0], /^Запрос ушёл владельцу/);
});

test("a request the server already holds is announced clearly and no second request is made", async () => {
  const ctx = serverSandbox("confirm");
  const order: any = { id: "p2", status: "act_signed", editRequests: [{ id: "r", by: "mgr", status: "pending", at: "x" }], paid: 0 };
  ctx.orders.push(order);
  ctx.cloudBaseSnapshot = { orders: JSON.parse(JSON.stringify(ctx.orders)) };
  assert.equal(ctx.projectEditBlocked("p2"), true);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(ctx.alerts, ["Запрос уже ушёл владельцу. Изменить проект можно после его разрешения."]);
  await ctx.projectEditRequest("p2");
  assert.equal(order.editRequests.length, 1, "one request record");
  assert.equal(order.paid, 0, "payment untouched");
});

// P0 review #8: «ожидает подтверждения» until the server-saved copy has the request; a retry
// sends the same request (same id), never a second one.
test("a refused or unconfirmed save shows «ожидает подтверждения»; the retry resends the same request", async () => {
  for (const mode of ["refuse", "offline"] as const) {
    const ctx = serverSandbox(mode);
    const order: any = { id: "p3", status: "act_signed" };
    ctx.orders.push(order);
    await ctx.projectEditRequest("p3");
    assert.equal(ctx.alerts.length, 1, mode);
    assert.match(ctx.alerts[0], /^Запрос ожидает подтверждения/, mode);
    assert.doesNotMatch(ctx.alerts[0], /Запрос ушёл владельцу/, mode);
    const firstId = order.editRequests[0].id;
    assert.match(ctx.projectEditBanner(order, users[1]), /Запрос ожидает подтверждения/, `${mode}: the card does not say «отправлен»`);
    assert.doesNotMatch(ctx.projectEditBanner(order, users[1]), /Запрос отправлен/, mode);
    // A second press (or the guard) does not say «уже ушёл»: it saves the same request again.
    assert.equal(ctx.projectEditBlocked("p3"), true);
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(!ctx.alerts.some((m: string) => /уже ушёл/.test(m)), mode);
    assert.equal(order.editRequests.length, 1, `${mode}: one request record`);
    assert.equal(order.editRequests[0].id, firstId, `${mode}: the same request id`);
    assert.equal(ctx.db.notifications.length, 1, `${mode}: one owner notice`);
  }
  // Once the server holds it, the retry confirms it.
  const ctx = serverSandbox("offline");
  const order: any = { id: "p5", status: "act_signed" };
  ctx.orders.push(order);
  await ctx.projectEditRequest("p5");
  ctx.cloudPersistConfirmed = async () => { serverAnswer(ctx, JSON.parse(JSON.stringify(ctx.orders))); return true; };
  await ctx.projectEditRequest("p5");
  assert.match(ctx.alerts.at(-1), /^Запрос ушёл владельцу/);
  assert.equal(order.editRequests.length, 1);
  assert.equal(ctx.db.notifications[0].editRequestId, order.editRequests[0].id, "the notice names its request");
  assert.match(ctx.projectEditBanner(order, users[1]), /Запрос отправлен/);
});

// P0 review #8, round 4: two tabs — the server keeps the first tab's request; the second tab
// is confirmed only by its own request id, else it shows «уже ушёл» for the kept one.
test("a second tab is not confirmed by another tab's request: the kept one is shown, the local one dropped", async () => {
  const ctx = serverSandbox("confirm");
  const kept = { id: "first-tab", by: "mgr", at: "2026-12-06T10:00:00.000Z", reason: "адрес", status: "pending" };
  const order: any = { id: "p6", number: "R-6", status: "act_signed" };
  ctx.orders.push(order);
  // The server keeps its own request and drops this tab's (one waiting request per manager).
  ctx.cloudPersistConfirmed = async () => {
    const saved = JSON.parse(JSON.stringify(ctx.orders));
    saved[0].editRequests = [kept];
    serverAnswer(ctx, saved);
    return true;
  };
  await ctx.projectEditRequest("p6");
  assert.deepEqual(ctx.alerts, ["Запрос уже ушёл владельцу. Изменить проект можно после его разрешения."]);
  assert.ok(!ctx.alerts.some((m: string) => /^Запрос ушёл владельцу/.test(m)), "this tab's request is not announced as sent");
  assert.deepEqual([...order.editRequests.map((r: any) => r.id)], ["first-tab"],"the local request is dropped, the server's one shown");
  assert.equal((order.timeline || []).filter((e: any) => e.key === "edit_requested").length, 0, "the dropped request leaves no timeline line");
  assert.equal(ctx.db.notifications.length, 0, "the dropped request's owner notice is removed");
  assert.match(ctx.projectEditBanner(order, users[1]), /Запрос отправлен 2026-12-06T10:00:00.000Z/);
  // A press with a stale local request while the server holds another: the same answer, local dropped.
  const ctx2 = serverSandbox("confirm");
  const order2: any = { id: "p7", status: "act_signed", editRequests: [{ id: "mine", by: "mgr", at: "x", status: "pending" }] };
  ctx2.orders.push(order2);
  ctx2.cloudBaseSnapshot = { orders: [{ ...JSON.parse(JSON.stringify(order2)), editRequests: [kept] }] };
  await ctx2.projectEditRequest("p7");
  assert.deepEqual(ctx2.alerts, ["Запрос уже ушёл владельцу. Изменить проект можно после его разрешения."]);
  assert.deepEqual([...order2.editRequests.map((r: any) => r.id)], ["first-tab"]);
  // The server holds this tab's own request: «Запрос ушёл владельцу».
  const ctx3 = serverSandbox("confirm");
  ctx3.orders.push({ id: "p8", status: "act_signed" });
  await ctx3.projectEditRequest("p8");
  assert.match(ctx3.alerts[0], /^Запрос ушёл владельцу/);
});

// P0 review #8, round 5: the confirmation reads the requests the SERVER stored (its save
// answer), never the snapshot this tab sent — that snapshot still carries the dropped request.
test("the request is confirmed from the server's save answer, not from the submitted snapshot", async () => {
  const kept = { id: "first-tab", by: "mgr", at: "2026-12-06T10:00:00.000Z", reason: "адрес", status: "pending" };
  const ctx = serverSandbox("confirm");
  const order: any = { id: "p9", number: "R-9", status: "act_signed" };
  ctx.orders.push(order);
  ctx.cloudPersistConfirmed = async () => {
    // The submitted snapshot (what cloudBaseSnapshot used to hold) has this tab's request…
    ctx.cloudBaseSnapshot = { orders: JSON.parse(JSON.stringify(ctx.orders)) };
    // …while the server answered that it stored the other tab's request.
    ctx.cloudServerEditRequests = new Map([["p9", [kept]]]);
    return true;
  };
  await ctx.projectEditRequest("p9");
  assert.deepEqual(ctx.alerts, ["Запрос уже ушёл владельцу. Изменить проект можно после его разрешения."]);
  assert.deepEqual([...order.editRequests.map((r: any) => r.id)], ["first-tab"]);
  // A save answer without the list (no server data) is not taken as confirmation.
  const ctx2 = serverSandbox("confirm");
  ctx2.orders.push({ id: "p10", status: "act_signed" });
  ctx2.cloudPersistConfirmed = async () => {
    ctx2.cloudBaseSnapshot = { orders: JSON.parse(JSON.stringify(ctx2.orders)) };
    ctx2.cloudServerEditRequests = null;
    return true;
  };
  await ctx2.projectEditRequest("p10");
  assert.match(ctx2.alerts[0], /^Запрос ожидает подтверждения/);
  // cloudPersist keeps the server's list and puts it into the server-saved copy.
  const stages = readFileSync(join(process.cwd(), "private/legacy/production-stages.js"), "utf8");
  const persist = stages.slice(stages.indexOf("async function cloudPersist("), stages.indexOf("\n}\n", stages.indexOf("async function cloudPersist(")));
  assert.match(persist, /const editRequestUpdates = Array\.isArray\(result\.data\.edit_request_updates\) \? result\.data\.edit_request_updates : null;/);
  assert.match(persist, /if \(saved\) saved\.editRequests = cloneCloudWorkspaceValue\(update\.editRequests \|\| \[\]\);/);
  assert.match(persist, /cloudServerEditRequests = editRequestUpdates\s*\? new Map/);
  assert.ok(persist.indexOf("cloudServerEditRequests = editRequestUpdates") < persist.indexOf("cloudBaseSnapshot = cloneCloudWorkspaceValue(snapshot);"));
  assert.match(html, /^let cloudServerEditRequests = null;$/m);
  assert.match(cabinet, /cloudServerEditRequests\.get\(oid\)/);
});

test("cancelling the confirm on a locked card sends nothing; owner, granted manager and testing mode pass", () => {
  const ctx = serverSandbox("confirm");
  ctx.confirm = () => false;
  const order: any = { id: "p4", status: "payment_received" };
  ctx.orders.push(order);
  assert.equal(ctx.projectEditBlocked("p4"), true);
  assert.equal(order.editRequests, undefined);
  assert.equal(ctx.alerts.length, 0);

  ctx.state.currentUserId = "own";
  assert.equal(ctx.projectEditBlocked("p4"), false, "owner");
  ctx.state.currentUserId = "mgr";
  order.editAccess = { userId: "mgr", until: new Date(Date.now() + 3600_000).toISOString() };
  assert.equal(ctx.projectEditBlocked("p4"), false, "manager with a live grant");
  delete order.editAccess;
  ctx.crmTestingMode = () => true;
  assert.equal(ctx.projectEditBlocked("p4"), false, "testing mode");
  assert.equal(ctx.alerts.length, 0);
});
