import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");

function sandbox(settings: Record<string, unknown> = {}) {
  const users = [
    { id: "own", name: "Owner", role: "owner", active: true },
    { id: "mgr", name: "Manager", role: "manager", active: true },
    { id: "buy", name: "Buyer", role: "manager", active: true },
  ];
  const order: Record<string, any> = { id: "o1", number: "R-100", managerId: "mgr", clientId: "c1", depositReceived: true, installationAt: "2026-12-28T10:00:00", timeline: [] as unknown[] };
  const ctx: Record<string, any> = {
    db: { users, settings: { materialReadiness: settings, procurement: { responsibleUserId: "buy" } }, purchaseRequests: [], tasks: [], notifications: [], orders: [order], vendors: [] },
    state: { currentUserId: "own", _materialTrackerOpen: null },
    currentUser: () => users.find((user) => user.id === ctx.state.currentUserId),
    activeUsers: () => users,
    getUser: (id: string) => users.find((user) => user.id === id),
    getOrder: (id: string) => ctx.db.orders.find((item: { id: string }) => item.id === id),
    getClient: () => ({ name: "Client" }),
    academyEsc: (value: unknown) => String(value ?? ""),
    localDateKey: (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`,
    uid: (() => { let n = 0; return () => `u${++n}`; })(),
    save: () => { ctx.saved = (ctx.saved || 0) + 1; },
    render: () => {},
    alert: (message: string) => { ctx.alerted = message; },
    prompt: () => ctx.promptReason ?? "",
    procurementResponsibleId: () => "buy",
    location: { hash: "" },
  };
  vm.createContext(ctx);
  vm.runInContext(stages, ctx);
  return { ctx, order };
}

test("business-day buffer skips the weekend: Friday plus 2 is Tuesday", () => {
  const { ctx } = sandbox({ enabled: true });
  assert.equal(ctx.materialReadinessAddBusinessDays("2026-12-25", 2), "2026-12-29");
  assert.equal(ctx.materialReadinessSettings().enabled, true);
  assert.equal(ctx.materialReadinessSettings().bufferDays, 2);
  assert.equal(ctx.materialReadinessSettings().smartBufferDays, 5);
  assert.equal(sandbox().ctx.materialReadinessSettings().enabled, false, "automatic start stays off");
  assert.equal(sandbox().ctx.materialReadinessSettings().notifyManager, true, "manager notices stay on");
});

test("deposit starts the tracker only when the setting is on, and asks for a readiness date", () => {
  const off = sandbox();
  assert.equal(off.ctx.materialReadinessOnDeposit(off.order), false);
  assert.equal(off.order.materialReadiness, undefined);

  const on = sandbox({ enabled: true });
  assert.equal(on.ctx.materialReadinessOnDeposit(on.order), true);
  assert.equal(on.order.materialReadiness.stage, "order");
  assert.equal(on.ctx.db.tasks[0].title, "Заказать материал — R-100");
  assert.equal(on.ctx.db.notifications[0].userId, "mgr");
  assert.equal(on.ctx.db.notifications[0].link, "#/order/o1/material");
  assert.equal(on.ctx.materialReadinessSetStage("o1", "ordered", {}), false, "the order stage stays open without a readiness date");
  assert.equal(on.ctx.materialReadinessSetStage("o1", "ordered", { readyDate: "2026-12-24" }), true);
});

test("a stage change notifies the manager; received and ready use the owner's wording", () => {
  const { ctx, order } = sandbox({ enabled: true });
  ctx.materialReadinessOnDeposit(order);
  ctx.db.notifications = [];
  ctx.materialReadinessSetStage("o1", "received", { readyDate: "2026-12-24" });
  assert.equal(ctx.db.notifications[0].title, "Плёнка для R-100 прибыла на склад");
  ctx.materialReadinessSetStage("o1", "ready", { readyDate: "2026-12-24" });
  assert.equal(ctx.db.notifications.at(-1).title, "Готово к монтажу — можно ставить дату");
  assert.equal(ctx.db.notifications.every((note: { userId: string }) => note.userId === "mgr"), true);
});

test("an install before readiness plus the buffer is blocked; the owner override is logged", () => {
  const { ctx, order } = sandbox({ enabled: true });
  ctx.materialReadinessOnDeposit(order);
  order.materialReadiness.readyDate = "2026-12-24";
  ctx.state.currentUserId = "mgr";
  assert.equal(ctx.materialReadinessInstallOk(order, "2026-12-24T10:00:00"), false);
  ctx.state.currentUserId = "own";
  ctx.promptReason = "клиент уезжает";
  assert.equal(ctx.materialReadinessInstallOk(order, "2026-12-24T10:00:00"), true);
  assert.equal(order.materialReadiness.overrides[0].reason, "клиент уезжает");
});

test("an ETA past the booked install flags the project, notifies manager and owner, and only drafts the client text", () => {
  const { ctx, order } = sandbox({ enabled: true });
  ctx.materialReadinessOnDeposit(order);
  order.materialReadiness.readyDate = "2026-12-30";
  order.materialReadiness.eta = "2026-12-30";
  order.installationAt = "2026-12-28T10:00:00";
  ctx.db.notifications = [];
  assert.equal(ctx.materialReadinessCheckSlip(order), true);
  assert.equal(order.materialReadiness.late, true);
  assert.match(order.materialReadiness.clientDraft, /has not been sent/);
  assert.doesNotMatch(order.materialReadiness.clientDraft, /[А-Яа-яЁё]/);
  assert.equal(ctx.db.notifications.some((note: { title: string; userId: string }) => note.title.startsWith("ETA сдвинулся") && note.userId === "mgr"), true);
  assert.equal(ctx.db.notifications.some((note: { userId: string }) => note.userId === "own"), true);
  assert.equal(typeof ctx.sendSms, "undefined");
});

test("the project chip stays collapsed until the manager opens it, and a notice link expands it", () => {
  const { ctx, order } = sandbox({ enabled: true });
  ctx.materialReadinessOnDeposit(order);
  const collapsed = ctx.materialReadinessTrackerHtml(order);
  assert.match(collapsed, /data-material-tracker="collapsed"/);
  assert.match(collapsed, /data-material-chip/);
  assert.doesNotMatch(collapsed, /mr-ready/);
  ctx.state._materialTrackerOpen = "o1";
  const open = ctx.materialReadinessTrackerHtml(order);
  assert.match(open, /data-material-tracker="open"/);
  assert.match(open, /mr-ready/);
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(html, /#\\\/order\\\/\(\[\^\/\]\+\)\\\/material/);
  assert.match(html, /materialReadinessOpenNotice/);
});
