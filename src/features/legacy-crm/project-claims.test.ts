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
  assert.match(context.claimProjectBarHtml(order), /\+ Рекламация/);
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
  const htmlBar = context.claimProjectBarHtml(order);
  assert.match(htmlBar, /Назначить выезд/);
  assert.match(htmlBar, /В работу/);
  assert.match(htmlBar, /Устранена \(акт\)/);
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

// The project's act is signed only by the client's link (Owner, 2026-12-20), so the CRM page
// has no signature pad of its own; the claim act draws its own and keeps working.
test("the claim act brings its own signature field", () => {
  assert.match(claims, /function claimPadInit\(\)/);
  assert.match(claims, /function claimPadClear\(\)/);
  assert.match(claims, /<canvas id="claim-sign-pad" class="claim-sign-pad"/);
  assert.match(claims, /\.claim-sign-pad \{[^}]*background:#fff !important;/);
  assert.match(claims, /setTimeout\(claimPadInit, 0\)/);
  assert.doesNotMatch(claims, /actSignaturePad|act-sign-pad|act-signature-pad/);
  const act = claims.slice(claims.indexOf("function claimOpenAct("), claims.indexOf("function claimMakeInvoice("));
  assert.match(act, /class="modal-content claim-dialog"/, "the dark claim window, light text");
  assert.match(act, /Number\(canvas\.dataset\.strokes \|\| 0\) < 3/, "an empty field is not a signature");
});
