import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-17: film missing for a project is ordered by the procurement person (Миша by default,
// changeable by the owner); the order has a task with a deadline the day before the installation; the
// supplier's invoice is attached and the owner is told to pay; the CRM never pays anything itself.
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function sandbox(overrides: Record<string, unknown> = {}) {
  const users = [
    { id: "own", name: "Зуфар", role: "owner", active: true },
    { id: "misha", name: "Миша", role: "manager", active: true },
    { id: "dan", name: "Данил", role: "manager", active: true },
  ];
  const ctx: Record<string, any> = {
    db: { users, settings: {}, purchaseRequests: [], tasks: [], notifications: [], orders: [] },
    state: { currentUserId: "own" },
    currentUser: () => users.find((u) => u.id === ctx.state.currentUserId),
    activeUsers: (roles?: string[]) => users.filter((u) => u.active && (!roles || roles.includes(u.role))),
    getUser: (id: string) => users.find((u) => u.id === id),
    getOrder: (id: string) => ctx.db.orders.find((o: any) => o.id === id),
    academyEsc: (v: unknown) => String(v ?? ""),
    localDateKey: (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`,
    uid: (() => { let n = 0; return () => `u${++n}`; })(),
    save: () => { ctx.saved = (ctx.saved || 0) + 1; },
    render: () => {},
    closeModal: () => {},
    confirm: () => true,
    alert: (m: string) => { ctx.alerted = m; },
    fmtDate: (v: string) => v,
    fmtMoney: (v: number) => `$${v}`,
    warehouseOrderLabel: (o: any) => o.number,
    PURCHASE_STATUS: { draft: ["Черновик", ""], requested: ["Запрошено", ""], invoice_received: ["Счёт получен — ждёт оплаты", ""], paid: ["Оплачено", ""], ordered: ["Заказано", ""] },
    document: { getElementById: (id: string) => ctx.fields?.[id] ?? null },
  };
  vm.createContext(ctx);
  vm.runInContext(stages, ctx);
  // The module's own helpers read the whole project; the tests give their results directly.
  Object.assign(ctx, { installWindowRows: () => [], activeProjectFilmPurchaseRequest: () => null, projectShortFilmCatalogIds: () => [] }, overrides);
  return ctx;
}

test("Миша is the procurement person until the owner picks someone else", () => {
  const ctx = sandbox();
  assert.equal(ctx.procurementResponsibleId(), "misha");
  ctx.setProcurementResponsible("dan");
  assert.equal(ctx.procurementResponsibleId(), "dan");
  ctx.state.currentUserId = "misha";
  ctx.setProcurementResponsible("misha");
  assert.equal(ctx.procurementResponsibleId(), "dan", "only the owner changes the setting");
  assert.match(ctx.procurementResponsibleControlHtml(), /Заказ плёнки ведёт: <b>Данил<\/b>/);
});

test("an open film request gets the procurement person, a deadline the day before installation and one task", () => {
  const ctx = sandbox({
    installWindowRows: () => [
      { planned: true, done: false, plan: { installationAt: "2027-01-12T17:00:00.000Z" } },
      { planned: true, done: false, plan: { installationAt: "2027-01-10T17:00:00.000Z" } },
      { planned: true, done: true, plan: { installationAt: "2027-01-01T17:00:00.000Z" } },
    ],
  });
  const order = { id: "o1", number: "R-1", clientId: "c1" };
  ctx.db.orders.push(order);
  ctx.db.purchaseRequests.push({ id: "pr1", number: "PUR-1", kind: "film", orderId: "o1", status: "draft", itemNameSnapshot: "SP-35", qty: 30, unit: "м", responsibleId: null, neededBy: null });
  assert.equal(ctx.projectFilmOrderSync(order), true);
  const p = ctx.db.purchaseRequests[0];
  assert.equal(p.responsibleId, "misha");
  assert.equal(p.neededBy, ctx.localDateKey(new Date(new Date("2027-01-10T17:00:00.000Z").getTime() - 86400000)));
  assert.equal(ctx.db.tasks.length, 1);
  assert.equal(ctx.db.tasks[0].purchaseRequestId, "pr1");
  assert.equal(ctx.db.tasks[0].responsibleId, "misha");
  assert.equal(ctx.db.tasks[0].dueAt, `${p.neededBy}T09:00:00`);
  assert.match(ctx.db.tasks[0].title, /^Заказать плёнку: SP-35 · 30 м — R-1$/);
  assert.equal(ctx.db.notifications.length, 1);
  assert.equal(ctx.db.notifications[0].userId, "misha");
  // Running again changes nothing and adds no second task.
  assert.equal(ctx.projectFilmOrderSync(order), false);
  assert.equal(ctx.db.tasks.length, 1);
  // A date typed by hand stays.
  p.neededBy = "2027-01-05"; p.neededByAuto = false;
  ctx.projectFilmOrderSync(order);
  assert.equal(p.neededBy, "2027-01-05");
});

test("the responsible person attaches the invoice, the owner is notified, then marks it paid", async () => {
  const ctx = sandbox();
  ctx.db.orders.push({ id: "o1", number: "R-1" });
  ctx.db.purchaseRequests.push({ id: "pr1", number: "PUR-1", kind: "film", orderId: "o1", status: "draft", itemNameSnapshot: "SP-35", qty: 30, unit: "м", responsibleId: "misha" });
  ctx.db.tasks.push({ id: "t1", purchaseRequestId: "pr1", status: "open", notes: "" });
  ctx.state.currentUserId = "misha";
  ctx.fields = { "pi-url": { value: "javascript:alert(1)" }, "pi-amount": { value: "" }, "pi-note": { value: "" } };
  await ctx.savePurchaseInvoice("pr1");
  assert.equal(ctx.db.purchaseRequests[0].status, "draft", "only an http(s) link is taken");
  ctx.fields["pi-url"].value = "https://vendor.example/inv.pdf";
  ctx.fields["pi-amount"].value = "120";
  await ctx.savePurchaseInvoice("pr1");
  const p = ctx.db.purchaseRequests[0];
  assert.equal(p.status, "invoice_received");
  assert.equal(p.invoice.url, "https://vendor.example/inv.pdf");
  assert.equal(p.invoice.amount, 120);
  const ownerNote = ctx.db.notifications.find((n: any) => n.userId === "own");
  assert.match(ownerNote.title, /^Оплатить счёт: PUR-1$/);
  assert.match(ownerNote.body, /\$120/);
  assert.match(ctx.db.tasks[0].notes, /ждёт оплаты/);

  ctx.markPurchaseInvoicePaid("pr1");
  assert.equal(p.status, "invoice_received", "only the owner marks it paid");
  ctx.state.currentUserId = "own";
  ctx.markPurchaseInvoicePaid("pr1");
  assert.equal(p.status, "paid");
  assert.equal(p.paidBy, "own");
  assert.ok(ctx.db.notifications.some((n: any) => n.userId === "misha" && /Счёт оплачен: PUR-1/.test(n.title)));

  ctx.filmOrderCloseTask(p);
  assert.equal(ctx.db.tasks[0].status, "done");
});

test("the invoice link only opens a web address or the CRM's own file view", () => {
  const ctx = sandbox();
  assert.equal(ctx.filmOrderInvoiceLinkHtml({ invoice: { url: "javascript:alert(1)" } }), "");
  assert.match(ctx.filmOrderInvoiceLinkHtml({ invoice: { url: "/api/v1/files/view?key=a", fileName: "inv.pdf" } }), /🧾 Счёт: inv\.pdf/);
});

test("the CRM screens show the deadline, the invoice and who orders film", () => {
  assert.match(html, /invoice_received: \['Счёт получен — ждёт оплаты'/);
  assert.match(html, /paid: \['Оплачено'/);
  assert.match(html, /filmOrderDeadlineHtml\(p\)/);
  assert.match(html, /filmOrderInvoiceLinkHtml\(p\)/);
  assert.match(html, /procurementResponsibleControlHtml\(\)/);
  assert.match(html, /t\.purchaseRequestId && typeof filmOrderTaskHtml === 'function' \? filmOrderTaskHtml\(t\)/);
  assert.match(html, /if\(\['ordered','received'\]\.includes\(status\)&&typeof filmOrderCloseTask==='function'\)filmOrderCloseTask\(p\)/);
  assert.match(stages, /projectCardSyncCrew\(o\);\s*\/\/[^\n]*\n\s*if \(typeof projectFilmOrderSync === 'function'\) projectFilmOrderSync\(o, \{ createMissing: true \}\);/);
});

test("a cancelled film request closes its task, and a restored one opens it again", () => {
  const ctx = sandbox();
  const order = { id: "o1", number: "R-1" };
  ctx.db.orders.push(order);
  ctx.db.purchaseRequests.push({ id: "pr1", number: "PUR-1", kind: "film", orderId: "o1", status: "draft", itemNameSnapshot: "SP-35", qty: 30, unit: "м", responsibleId: null });
  ctx.projectFilmOrderSync(order);
  const task = ctx.db.tasks[0];
  assert.equal(task.status, "open");
  ctx.db.purchaseRequests[0].status = "cancelled";
  assert.equal(ctx.projectFilmOrderSync(order), true);
  assert.equal(task.status, "done");
  assert.equal(task.closedReason, "purchase_cancelled");
  ctx.db.purchaseRequests[0].status = "draft";
  ctx.projectFilmOrderSync(order);
  assert.equal(task.status, "open");
  assert.equal(task.closedReason, undefined);
  assert.equal(ctx.db.tasks.length, 1);
});

test("every way a film request is cancelled or an installation date moves keeps the task in step", () => {
  assert.match(html, /function projectCardSyncCrew\(o\) \{[\s\S]*?refreshManualFilmNeededBy\(o\);[\s\S]*?if \(typeof projectFilmOrderSync === 'function'\) projectFilmOrderSync\(o\);\n\}/);
  assert.match(html, /function cancelPurchaseRequest\(id\)\{[^\n]*filmOrderCloseTask\(p,'purchase_cancelled'\)/);
  assert.match(html, /function cancelManualFilmDraft\([\s\S]*?filmOrderCloseTask\(request, 'purchase_cancelled'\);\n  return true;/);
  assert.match(html, /cancelledRequestIds\.push\(request\.id\)/);
  assert.match(html, /function archiveProject\([\s\S]*?filmOrderCloseTask\(request, 'purchase_cancelled'\);\n    cancelledRequestIds\.push/);
  assert.match(html, /function restoreProject\([\s\S]*?projectFilmOrderSync\(o\);\n  state\.modal = null;/);
});
