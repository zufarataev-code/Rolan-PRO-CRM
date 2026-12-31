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

test("the procurement person fills the request, the owner answers «Купить», pays outside the CRM and marks it", async () => {
  const ctx = sandbox();
  ctx.db.vendors = [{ id: "v1", name: "Xingliao", active: true }];
  ctx.db.orders.push({ id: "o1", number: "R-1" });
  ctx.db.purchaseRequests.push({ id: "pr1", number: "PUR-1", kind: "film", orderId: "o1", status: "draft", itemNameSnapshot: "SP-35", qty: 30, unit: "м", responsibleId: "misha" });
  ctx.db.tasks.push({ id: "t1", purchaseRequestId: "pr1", status: "open", notes: "" });
  ctx.state.currentUserId = "misha";
  ctx.fields = { "pi-vendor": { value: "" }, "pi-qty": { value: "32" }, "pi-amount": { value: "480" }, "pi-eta": { value: "2026-12-24" }, "pi-url": { value: "" }, "pi-note": { value: "" } };
  await ctx.savePurchaseInvoice("pr1");
  assert.equal(ctx.db.purchaseRequests[0].status, "draft", "the supplier comes from the suppliers base");
  ctx.fields["pi-vendor"].value = "v1";
  ctx.fields["pi-url"].value = "javascript:alert(1)";
  await ctx.savePurchaseInvoice("pr1");
  assert.equal(ctx.db.purchaseRequests[0].status, "draft", "only an http(s) link is taken");
  ctx.fields["pi-url"].value = "";
  ctx.fields["pi-eta"].value = "";
  await ctx.savePurchaseInvoice("pr1");
  assert.equal(ctx.db.purchaseRequests[0].status, "draft", "the delivery date is required");
  ctx.fields["pi-eta"].value = "2026-12-24";
  await ctx.savePurchaseInvoice("pr1");
  const p = ctx.db.purchaseRequests[0];
  assert.equal(p.status, "owner_decision");
  assert.equal(p.vendorId, "v1");
  assert.equal(p.qty, 32);
  assert.deepEqual([p.offer.amount, p.offer.eta, p.offer.vendorId], [480, "2026-12-24", "v1"]);
  assert.equal(p.invoice, undefined, "no invoice yet is fine");
  const ownerNote = ctx.db.notifications.find((n: any) => n.userId === "own");
  assert.equal(ownerNote.kind, "purchase_decision");
  assert.match(ownerNote.title, /^Купить плёнку\? PUR-1$/);
  assert.match(ownerNote.body, /SP-35 · 32 м · \$480 · Xingliao · привезут/);
  assert.match(ctx.db.tasks[0].notes, /ждёт «Купить» или «Нет»/);

  // Only the owner decides, and «Оплачено» comes only after «Купить».
  ctx.decidePurchase("pr1", "buy");
  assert.equal(p.status, "owner_decision");
  ctx.state.currentUserId = "own";
  ctx.markPurchaseInvoicePaid("pr1");
  assert.equal(p.status, "owner_decision", "no payment mark before «Купить»");
  ctx.decidePurchase("pr1", "buy");
  assert.equal(p.status, "approved");
  assert.equal(p.decision.choice, "buy");
  assert.ok(ctx.db.notifications.some((n: any) => n.userId === "misha" && n.kind === "purchase_decided" && /Владелец: купить PUR-1/.test(n.title)));
  assert.equal(ctx.filmOrderCanAttachInvoice(p), false, "after «Купить» the request is not changed by hand");
  ctx.markPurchaseInvoicePaid("pr1");
  assert.equal(p.status, "paid");
  assert.equal(p.paidBy, "own");
  assert.ok(ctx.db.notifications.some((n: any) => n.userId === "misha" && /Оплачено: PUR-1/.test(n.title)));

  ctx.filmOrderCloseTask(p);
  assert.equal(ctx.db.tasks[0].status, "done");
});

test("a smart film request goes to the owner without a sum: only he sees and enters it", async () => {
  const ctx = sandbox({ catalogIsSmartFilm: (id: string) => id === "smart95" });
  ctx.db.vendors = [{ id: "v1", name: "Factory", active: true }];
  ctx.db.orders.push({ id: "o1", number: "R-1", timeline: [] });
  ctx.db.purchaseRequests.push({ id: "pr1", number: "PUR-1", kind: "film", itemId: "smart95", orderId: "o1", status: "draft", itemNameSnapshot: "Smart 95", qty: 40, unit: "sq ft", responsibleId: "misha" });
  ctx.state.currentUserId = "misha";
  ctx.openPurchaseInvoiceModal("pr1");
  assert.doesNotMatch(ctx.state.modal, /pi-amount|Сумма/);
  ctx.fields = { "pi-vendor": { value: "v1" }, "pi-qty": { value: "40" }, "pi-amount": { value: "777" }, "pi-eta": { value: "2026-12-24" }, "pi-url": { value: "https://x.test/i" }, "pi-note": { value: "" } };
  await ctx.savePurchaseInvoice("pr1");
  const p = ctx.db.purchaseRequests[0];
  assert.equal(p.status, "owner_decision");
  assert.equal("amount" in p.offer, false);
  assert.equal("amount" in p.invoice, false);
  assert.doesNotMatch(ctx.filmOrderDecisionHtml(p), /\$|сумма/);

  ctx.state.currentUserId = "own";
  assert.match(ctx.filmOrderDecisionHtml(p), /сумма не указана/);
  ctx.openPurchaseInvoiceModal("pr1");
  assert.match(ctx.state.modal, /pi-amount/);
  await ctx.savePurchaseInvoice("pr1");
  assert.equal(p.offer.amount, 777);
  assert.match(ctx.filmOrderDecisionHtml(p), /\$777/);
  assert.doesNotMatch(JSON.stringify([ctx.db.orders[0].timeline, ctx.db.notifications, ctx.db.tasks]), /777/, "the sum is not copied where a manager reads it");
});

test("«Нет» sends the request back to the procurement person with the reason", async () => {
  const ctx = sandbox({ prompt: () => "дорого, найди дешевле" });
  ctx.db.vendors = [{ id: "v1", name: "Xingliao", active: true }];
  ctx.db.orders.push({ id: "o1", number: "R-1" });
  ctx.db.purchaseRequests.push({ id: "pr1", number: "PUR-1", kind: "film", orderId: "o1", status: "draft", itemNameSnapshot: "SP-35", qty: 30, unit: "м", responsibleId: "misha" });
  ctx.state.currentUserId = "misha";
  ctx.fields = { "pi-vendor": { value: "v1" }, "pi-qty": { value: "30" }, "pi-amount": { value: "600" }, "pi-eta": { value: "2026-12-24" }, "pi-url": { value: "" }, "pi-note": { value: "" } };
  await ctx.savePurchaseInvoice("pr1");
  ctx.state.currentUserId = "own";
  ctx.decidePurchase("pr1", "no");
  const p = ctx.db.purchaseRequests[0];
  assert.equal(p.status, "draft");
  assert.deepEqual([p.decision.choice, p.decision.reason], ["no", "дорого, найди дешевле"]);
  const note = ctx.db.notifications.find((n: any) => n.userId === "misha" && n.kind === "purchase_decided");
  assert.match(note.title, /Владелец ответил «Нет»: PUR-1/);
  assert.match(note.body, /дорого, найди дешевле/);
  assert.equal(ctx.filmOrderCanAttachInvoice(p), true, "Миша can offer another supplier");
  // Cancelling the prompt changes nothing.
  const quiet = sandbox({ prompt: () => null });
  quiet.db.purchaseRequests.push({ id: "pr2", number: "PUR-2", kind: "film", status: "owner_decision", offer: { at: "x" } });
  quiet.decidePurchase("pr2", "no");
  assert.equal(quiet.db.purchaseRequests[0].status, "owner_decision");
});

test("the delivery date plus a day is the earliest installation, and the installer sees whether the film is in", () => {
  const ctx = sandbox();
  const order = { id: "o1", number: "R-1", status: "deposit_paid" };
  ctx.db.orders.push(order);
  ctx.db.purchaseRequests.push({ id: "pr1", kind: "film", orderId: "o1", status: "ordered", offer: { eta: "2026-12-24" }, decision: { choice: "buy" } });
  ctx.db.purchaseRequests.push({ id: "pr2", kind: "film", orderId: "o1", status: "paid", offer: { eta: "2026-12-22" }, decision: { choice: "buy" } });
  assert.equal(ctx.filmOrderEarliestInstallKey(order), "2026-12-25");
  let asked = "";
  ctx.confirm = (m: string) => { asked = m; return false; };
  assert.equal(ctx.filmOrderInstallTooEarlyOk(order, new Date(2026, 11, 24, 9).toISOString()), false);
  assert.match(asked, /не раньше/);
  assert.equal(ctx.filmOrderInstallTooEarlyOk(order, new Date(2026, 11, 25, 9).toISOString()), true);
  assert.match(ctx.projectFilmMaterialBadgeHtml(order), /Плёнка в пути — привезут/);
  assert.equal(ctx.projectWaitingOnFilm(order), true);
  ctx.db.purchaseRequests.forEach((p: any) => { p.status = "received"; });
  assert.equal(ctx.filmOrderEarliestInstallKey(order), "");
  assert.match(ctx.projectFilmMaterialBadgeHtml(order), /Плёнка пришла/);
  assert.equal(ctx.projectWaitingOnFilm(order), false);
  assert.equal(ctx.projectFilmMaterialBadgeHtml({ id: "none" }), "");
});

test("the invoice link only opens a web address or the CRM's own file view", () => {
  const ctx = sandbox();
  assert.equal(ctx.filmOrderInvoiceLinkHtml({ invoice: { url: "javascript:alert(1)" } }), "");
  assert.match(ctx.filmOrderInvoiceLinkHtml({ invoice: { url: "/api/v1/files/view?key=a", fileName: "inv.pdf" } }), /🧾 Счёт: inv\.pdf/);
});

test("the CRM screens show the deadline, the invoice and who orders film", () => {
  assert.match(html, /invoice_received: \['Счёт получен — ждёт оплаты'/);
  assert.match(html, /owner_decision: \['Ждёт решения: купить\?'/);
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

test("the deposit, the project card, the purchases list, the installer card and the projects list carry the flow", () => {
  assert.match(html, /function markOrderDepositReceived\(o, amount\) \{[\s\S]*?projectFilmOrderSync\(o, \{ createMissing: true \}\);/);
  assert.match(html, /if \(p\.status==='owner_decision'\)[^\n]*decidePurchase\('\$\{p\.id\}','buy'\)">Купить<\/button>[^\n]*decidePurchase\('\$\{p\.id\}','no'\)">Нет<\/button>/);
  assert.match(html, /p\.kind==='film'\?'Плёнка пришла':'Принять'/);
  assert.match(html, /projectFilmMaterialBadgeHtml\(o\)/);
  assert.match(html, /⏳ Заказы в производстве/);
  assert.match(html, /state\.productionOrdersFilter && !\(typeof projectWaitingOnFilm === 'function' && projectWaitingOnFilm\(o\)\)/);
  assert.match(html, /state\.productionOrdersFilter = false;/);
  assert.match(stages, /projectFilmOrdersFeedHtml\(o, \{ money \}\)/);
  assert.match(stages, /function installSaveService[\s\S]*?filmOrderInstallTooEarlyOk\(o, d\.installationAt\)/);
});
