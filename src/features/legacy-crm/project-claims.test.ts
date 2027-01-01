import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const claims = readFileSync("private/legacy/project-claims.js", "utf8");
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function load() {
  const order = { id: "o1", number: "R-1", clientId: "c1", installerIds: ["i1"], complaints: [] as Array<Record<string, string>>, timeline: [], extraExpenses: [] };
  const context = vm.createContext({
    db: { orders: [order], users: [{ id: "i1", name: "Ринат", role: "installer" }], settings: {} },
    state: { currentUserId: "owner", modal: null },
    currentUser: () => ({ id: "owner", role: "owner" }),
    getOrder: (id: string) => (id === "o1" ? order : null),
    getUser: (id: string) => context.db.users.find((user: { id: string }) => user.id === id),
    getClient: () => ({ name: "Клиент" }),
    usersByRole: () => context.db.users,
    academyEsc: (value: unknown) => String(value ?? ""),
    fmtDateTime: (value: string) => value,
    uid: () => "1",
    save: () => {},
    render: () => {},
    closeModal: () => {},
    alert: () => {},
    orderUserOwns: () => true,
    orderUserCanMeasure: () => false,
    orderUserCanInstall: () => false,
    visibleOrdersForUser: () => context.db.orders,
    orderAddress: (item: { address?: string }) => item.address || "",
    fmtDate: (value: string) => String(value).slice(0, 10),
    selectAppView: (view: string) => { context.state.view = view; },
    setTimeout: () => 0,
    document: { getElementById: () => null, querySelectorAll: () => [], head: { appendChild: () => {} }, createElement: () => ({}) },
  });
  vm.runInContext(claims, context);
  return { context, order };
}

test("a new claim starts as Новая and stays on the project", () => {
  const { context, order } = load();
  assert.equal(context.claimStatusLabel("new"), "Новая");
  assert.equal(context.claimStatusLabel("scheduled"), "Назначен выезд");
  assert.equal(context.claimStatusLabel("resolved"), "Устранена");
  order.complaints.push({ id: "claim_1", status: "new", createdAt: new Date().toISOString(), description: "Пузыри" });
  assert.equal(context.claimOpenOnes(order).length, 1);
  assert.doesNotMatch(readFileSync("private/legacy/project-cabinet.js", "utf8"), /claimOpenCreate/);
  assert.match(readFileSync("src/features/legacy-crm/embed-frame.ts", "utf8"), /\.project-command-hero \.project-command-title,[\s\S]*color: #f7fffb !important/);
});

test("warranty rework pays nothing until the owner chooses an hourly or fixed rule", () => {
  const { context } = load();
  assert.equal(context.claimLaborAmount({ type: "warranty", hours: 2 }), 0);
  context.db.settings.claimRules = { payMode: "fixed", fixed: 80 };
  assert.equal(context.claimLaborAmount({ type: "warranty", hours: 2 }), 80);
});

test("the project card, the claims list and the calendar know the claim", () => {
  assert.match(html, /claimProjectBarHtml/);
  assert.match(html, /case 'claims'/);
  assert.match(claims, /calendarEventDatesForOrder/);
  assert.match(claims, /claimConfirmAct/);
  assert.match(readFileSync("src/features/legacy-crm/page-cache.ts", "utf8"), /project-claims\.js/);
});

test("client notifications stay off until the owner turns them on", () => {
  const { context } = load();
  assert.equal(context.claimSettings().clientNotify, false);
  assert.doesNotMatch(claims, /sendSms|sendWhatsApp|sendEmail|clientNotifyQueued\s*=\s*true/);
  assert.match(claims, /Уведомлять клиента/);
});

test("the claim card offers the next status, and the create form is titled in Russian", () => {
  const { context, order } = load();
  order.complaints.push({ id: "claim_new", status: "new", createdAt: new Date().toISOString(), description: "Пузыри" });
  order.complaints.push({ id: "claim_visit", status: "scheduled", createdAt: new Date().toISOString(), description: "Выезд" });
  order.complaints.push({ id: "claim_work", status: "in_progress", createdAt: new Date().toISOString(), description: "Работа" });
  const section = context.renderClaims();
  // Whose claim it is stands inside its card: on the page's own ground these words were pale on a light screen.
  assert.match(section, /<article class="claim-card" data-claim-id="claim_new"[^>]*>\s*<div class="claim-whose"><b>Клиент<\/b><span class="claim-muted">R-1<\/span>/);
  assert.match(section, /Назначить выезд/);
  assert.match(section, /В работу/);
  assert.match(section, /Устранена \(акт\)/);
  context.claimOpenCreate("o1");
  assert.match(String(context.state.modal), /Новая рекламация/);
  assert.match(String(context.state.modal), /Добавить фото\/видео/);
  assert.doesNotMatch(String(context.state.modal), /Choose Files/);
});

test("a visit keeps the office clock and the client passport can open a claim", () => {
  const { context } = load();
  assert.equal(context.claimWallClock("2026-12-28T10:00"), "2026-12-28T10:00:00");
  assert.equal(context.claimDayKey("2026-12-28T10:00:00"), "2026-12-28");
  assert.match(html, /claimClientBarHtml\(clientId\)/);
  assert.match(claims, /calendarEventPeople/);
  assert.doesNotMatch(claims, /scheduledAt = new Date\(local\)\.toISOString/);
});

// Owner, 2026-12-26: the claims bar on top of every project is gone, a claim is added in the section «Рекламации».
test("a project shows one line for an open claim and nothing without one", () => {
  const { context, order } = load();
  assert.equal(context.claimProjectBarHtml(order), "");
  order.complaints.push({ id: "claim_done", status: "resolved", createdAt: new Date().toISOString(), description: "Старая" });
  order.complaints.push({ id: "claim_no", status: "rejected", createdAt: new Date().toISOString(), description: "Отказ" });
  assert.equal(context.claimProjectBarHtml(order), "");
  order.complaints.push({ id: "claim_1", status: "new", createdAt: new Date().toISOString(), description: "Пузыри" });
  const line = context.claimProjectBarHtml(order);
  assert.equal(line.match(/<button/g)?.length, 1);
  assert.match(line, /claimOpenInSection\('o1'\)/);
  assert.match(line, /Новая/);
  assert.match(line, /Пузыри/);
  assert.doesNotMatch(line, /\+ Рекламация|claimOpenCreate|Назначить выезд|Старая/);
  order.complaints.push({ id: "claim_2", status: "scheduled", createdAt: "2020-01-01T00:00:00.000Z", description: "Скол" });
  assert.match(context.claimProjectBarHtml(order), /Рекламации: 2[\s\S]*Срок вышел/);
  assert.doesNotMatch(context.claimProjectBarHtml(order), /Пузыри|Скол/, "with several claims the line does not speak for one of them");
  context.currentUser = () => ({ id: "i1", role: "installer" });
  assert.equal(context.claimProjectBarHtml(order), "");
});

test("the line opens the claim in the section, in the shell by its address", () => {
  const { context, order } = load();
  order.complaints.push({ id: "claim_1", status: "new", createdAt: new Date().toISOString(), description: "Пузыри" });
  context.state.claimShowArchive = true;
  context.claimOpenInSection("o1");
  assert.equal(context.state.view, "claims");
  assert.equal(context.state.claimFocus.id, "claim_1");
  assert.equal(context.state.claimShowArchive, false);
  const went: string[] = [];
  context.state.view = "orderDetails";
  context.document.documentElement = { dataset: { rpEmbed: "1" } };
  context.window = { crmStay: (href: string) => went.push(href) };
  context.claimOpenInSection("o1");
  assert.deepEqual(went, ["/crm/section/claims"]);
  assert.equal(context.state.view, "orderDetails");
});

test("the section adds a claim: the project is found by client, address, phone or number", () => {
  const { context, order } = load();
  assert.match(context.renderClaims(), /onclick="claimOpenPicker\(\)">\+ Рекламация/);
  const clients: Record<string, { name: string; phone: string }> = { c1: { name: "Анна Тестова", phone: "+1 (310) 555-0101" }, c2: { name: "Семён Пример", phone: "+13105550102" } };
  context.getClient = (id: string) => clients[id];
  Object.assign(order, { number: "R-261226-101", address: "100 Test Street, Los Angeles", createdAt: "2026-12-01T00:00:00Z" });
  context.db.orders.push({ ...order, id: "o2", number: "R-261226-202", clientId: "c2", address: "200 Sample Avenue, Burbank", createdAt: "2026-12-02T00:00:00Z", complaints: [] });
  const ids = (query: string) => [...context.claimPickMatches(query)].map((item: { id: string }) => item.id);
  assert.deepEqual(ids("анна"), ["o1"]);
  assert.deepEqual(ids("семен"), ["o2"]);
  assert.deepEqual(ids("sample burbank"), ["o2"]);
  assert.deepEqual(ids("202"), ["o2"]);
  assert.deepEqual(ids("310 555-0101"), ["o1"]);
  assert.deepEqual(ids("r-261226"), ["o2", "o1"]);
  assert.deepEqual(ids("а"), []);
  assert.deepEqual(ids("анна burbank"), []);
  context.visibleOrdersForUser = () => [order];
  assert.deepEqual(ids("202"), []);
  context.claimOpenPicker();
  assert.match(String(context.state.modal), /data-claim-picker/);
  assert.match(context.claimPickResultsHtml("анна"), /claimOpenCreate\('o1'\)[\s\S]*Анна Тестова[\s\S]*R-261226-101 · 100 Test Street/);
  assert.match(context.claimPickResultsHtml("нет такого"), /Проект не найден/);
  context.claimOpenCreate("o1");
  assert.match(String(context.state.modal), /R-261226-101 · Анна Тестова/);
});


test("claim created from historical editor returns to the same existing card without changing financial history", async () => {
  const { context, order } = load();
  Object.assign(order, { status: "completed", paid: 700, approvedTotal: 700 });
  context.historyCardEditable = () => true;
  context.projectOpenWorkspaceId = () => "o1";
  context.state.historyLegacyForm = true;
  context.state.modal = '<div>Историческая карточка в окне</div>';
  const opens: unknown[][] = [];
  context.openQuickProjectEntry = (...args: unknown[]) => opens.push(args);
  context.claimOpenCreate("o1", true);
  assert.match(String(context.state.modal), /claimSaveCreate\('o1',true\)/);
  assert.match(String(context.state.modal), /claimCloseCreate\('o1',true\)/);
  context.claimCloseCreate("o1", true);
  assert.deepEqual(opens, [["o1", true]]);
  context.document.getElementById = (id: string) => id === "claim-description" ? { value: "Дефект" } : null;
  await context.claimSaveCreate("o1", true);
  assert.equal(order.complaints.length, 1);
  assert.equal(order.complaints[0].orderId, "o1");
  assert.equal((order as any).paid, 700);
  assert.equal((order as any).approvedTotal, 700);
  assert.equal((order as any).status, "completed");
  assert.deepEqual(opens, [["o1", true], ["o1", true]]);
});
