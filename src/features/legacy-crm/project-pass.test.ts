import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { stripMoney } from "../push/events";

// Owner, 2026-12-29: «Я должен видеть карточку проекта. Адрес, контакт», «я жму печать заказ-наряд, он не
// печатается» (from his phone). The card stands first on the project page and in its overview; the work order
// is a real PDF file, because a phone does not open the browser's print window from inside the CRM.
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const cabinet = readFileSync("private/legacy/project-cabinet.js", "utf8");
type Row = Record<string, any>;
const fn = (source: string, name: string) => {
  const start = source.search(new RegExp(`(async )?function ${name}\\(`));
  assert.ok(start >= 0, name);
  return source.slice(start, source.indexOf("\n}\n", start) + 3);
};

const NOW = Date.parse("2026-12-29T04:00:00-08:00");
const smart = (): Row => ({
  id: "o1", number: "R-1", clientId: "c1", managerId: "m",
  plans: [
    { id: "power", installationAt: "2026-12-28T14:30:00-08:00", installerIds: [], hiredNames: ["Электрик"] },
    { id: "film", installationAt: "2026-12-29T08:00:00-08:00", installerIds: ["i1", "i2"] },
    { id: "zone", installationAt: "2026-12-29T09:00:00-08:00", installerIds: ["i1"] },
  ],
});

function load(role = "owner") {
  const context: any = vm.createContext({
    Date, Number, String, Math, console,
    academyEsc: (v: unknown) => String(v ?? ""), jsQuote: (v: unknown) => String(v ?? ""),
    currentUser: () => ({ id: "u", role }), orderUserCanManage: (u: Row) => ["owner", "manager"].includes(u.role),
    getUser: (id: string) => ({ i1: { name: "Первый", phone: "+13105550199" }, i2: { name: "Второй" }, m: { name: "Менеджер" } } as Row)[id],
    orderAddress: (o: Row) => o.address ?? "100 Test Street", clientAddressLinkHtml: (a: string) => `<a data-client-address href="map">${a}</a>`,
    // The CRM builds these anew on every call when the project has no saved plan.
    projectPlannedSchedules: (o: Row) => (o.plans || []).map((plan: Row) => ({ ...plan })), projectServiceProgress: (o: Row, key: string) => ({ status: o.done?.includes(key) ? "done" : "planned" }),
    projectServiceGroups: () => [{ id: "power", name: "Электромонтаж", lines: [] }, { id: "film", name: "Смарт", windows: [{}] }, { id: "zone", name: "Подключение зоны", lines: [] }],
    serviceOffering: () => undefined, installPlanEnd: (p: Row) => (p?.installationAt ? new Date(Date.parse(p.installationAt) + 8 * 3600_000) : null),
    measureAllWindows: () => [{}], projectLines: () => [], fmtDateTime: String,
  });
  vm.runInContext(["projectNextInstallPlan", "formatClientPhoneDisplay", "projectCommandContactsHtml", "projectPassVisits", "projectPassVisitHtml", "projectPassHtml"].map(n => fn(html, n)).join("")
    + ["installWorkKind", "installWorkKindMeta", "installRangeText", "installCrewText"].map(n => fn(stages, n)).join(""), context);
  return context;
}
const client = { id: "c1", name: "Анна Тестова", phone: "+13105550101", email: "anna@example.com" };

test("the card has the client, the number to call, SMS, email, the address and «Заказ-наряд», and no money", () => {
  const out = load().projectPassHtml(smart(), client);
  for (const part of [/Анна Тестова/, /href="tel:\+13105550101"/, /\+1 \(310\) 555-0101/, /'o1','sms'\)/, /mailto:anna@example\.com/, /data-client-address/, /onclick="openWorkOrder\('o1'\)" >📋 Заказ-наряд/]) assert.match(out, part);
  assert.doesNotMatch(out, /\$|5550199/, "no sums and no personal number of an installer");
});

test("without a phone, an email or an address the card says so and offers to add the address", () => {
  const out = load().projectPassHtml({ ...smart(), address: "" }, { id: "c1", name: "Анна" });
  assert.match(out, /Телефон не указан/); assert.match(out, /Нет почты/); assert.match(out, /openProjectAddressPrompt\('o1'\)/);
  assert.doesNotMatch(load("installer").projectPassHtml({ ...smart(), address: "" }, client), /openProjectAddressPrompt/);
});

test("the visit on the card is the coming one, not the electrician who was there yesterday", () => {
  const context = load();
  const { next, others } = context.projectPassVisits(smart(), NOW);
  assert.equal(next.title, "Монтаж плёнки"); assert.equal(next.crew, "Первый, Второй");
  assert.deepEqual(Array.from(others, (v: any) => [v.title, v.past]), [["Электрика", true], ["Подключение зоны", false]]);
  assert.equal(context.projectNextInstallPlan({ ...smart(), done: ["film"] }, NOW).id, "zone", "a finished visit gives way to the next");
  assert.equal(context.projectNextInstallPlan({ plans: [] }, NOW), null);
  assert.match(context.projectPassVisitHtml({ id: "o1" }), /Дата не назначена/);
  const single = { ...smart(), plans: [smart().plans[1]] };
  assert.equal(context.projectPassVisits(single, NOW).others.length, 0, "the only visit is not named a second time as «Ещё»");
});

test("the next step and the work order name the same visit as the card", () => {
  assert.match(fn(html, "orderPrimaryNextAction"), /projectNextInstallPlan\(/);
  assert.match(fn(html, "renderWorkOrderHtml"), /projectNextInstallPlan\(/);
  assert.match(cabinet, /<section class="rpc-card project-command-hero">\$\{projectPassHtml\(o, c\)\}/, "the overview opens with the same card");
  assert.match(fn(html, "renderProjectCommandHeader"), /\$\{projectPassHtml\(o, c\)\}\s*\$\{notices\.trim\(\)/, "the card first, then what is missing");
});

test("«Скачать PDF» makes a file; on an iPhone «Печать» goes the same way", () => {
  const open = fn(html, "workOrderWindowHtml");
  assert.match(open, /data-work-order-pdf onclick="saveWorkOrderPdf\(/);
  assert.match(open, /rpPdfOpensPhoneMenu\(\) \? `saveWorkOrderPdf/);
  assert.match(fn(html, "renderWorkOrderHtml"), /p\.url \|\| p\.dataUrl \|\| p/, "photos kept in the CRM are in the file too");
  const phone = (navigator: Row | undefined) => { const c: any = vm.createContext({ navigator }); vm.runInContext(fn(html, "rpPdfOpensPhoneMenu"), c); return c.rpPdfOpensPhoneMenu(); };
  assert.equal(phone({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", share: () => undefined }), true);
  assert.equal(phone({ userAgent: "Mozilla/5.0 (iPhone)" }), false, "no menu in this browser: the file is saved");
  assert.equal(phone({ userAgent: "Windows NT 10.0", share: () => undefined }), false);
});

test("the PDF is a full sheet on a phone too, and carries no sums from the notes", () => {
  assert.match(readFileSync("src/features/legacy-crm/mobile-workspace.ts", "utf8"), /video,\s*iframe \{\s*max-width: 100% !important/, "the CRM caps iframes on a phone");
  assert.match(fn(html, "rpHtmlToPdf"), /max-width:none!important;max-height:none!important/);
  assert.match(fn(html, "renderWorkOrderHtml"), /printMode \? workOrderNotesWithoutMoney\(order\.notes\)/);
  const c: any = vm.createContext({});
  vm.runInContext(fn(html, "workOrderNotesWithoutMoney"), c);
  for (const note of ["КП одобрено: $5,290. Окно 42x78.5, код 4321", "Аванс 2 645 долларов, собака во дворе", "", "Монтаж в 8:00"])
    assert.equal(c.workOrderNotesWithoutMoney(note), stripMoney(note), note);
  assert.equal(c.workOrderNotesWithoutMoney("Собака во дворе. Сумма $5,290"), "Собака во дворе. Сумма");
});

test("the PDF: rows are not cut between pages, the file is well formed, mixed colours are drawn", () => {
  const c: any = vm.createContext({ TextEncoder, Uint8Array });
  vm.runInContext(["rpPdfPageStarts", "rpPdfColor", "rpPdfBytes"].map(n => fn(html, n)).join(""), c);
  assert.deepEqual(Array.from(c.rpPdfPageStarts([{ top: 80, bottom: 120 }, { top: 170, bottom: 230 }], 250, 100)), [0, 80, 170], "a row on the edge moves to the next page whole");
  assert.deepEqual(Array.from(c.rpPdfPageStarts([], 90, 100)), [0]);
  assert.equal(c.rpPdfColor("color(srgb 1 0.5 0 / 0.4)"), "rgba(255, 128, 0, 0.4)");
  assert.equal(c.rpPdfColor("rgba(0, 0, 0, 0)"), "");
  const page = { width: 2, height: 2, bytes: new Uint8Array([255, 216, 255, 217]) };
  const text = Buffer.from(c.rpPdfBytes([page, page], "Заказ-наряд")).toString("latin1");
  assert.match(text, /^%PDF-1\.4/); assert.match(text, /\/Count 2/); assert.match(text, /%%EOF\n$/);
  const xref = Number(text.match(/startxref\n(\d+)/)![1]);
  assert.equal(text.slice(xref, xref + 4), "xref");
  for (const [index, line] of text.slice(xref).split("\n").slice(3, 12).entries()) assert.ok(text.slice(Number(line.slice(0, 10))).startsWith(`${index + 1} 0 obj`), `object ${index + 1}`);
});

test("on a computer the page is not cut off above an empty strip, and «Следующий шаг» is dark in the dark theme", () => {
  const embed = readFileSync("src/features/legacy-crm/embed-frame.ts", "utf8");
  assert.match(embed, /@media \(min-width: 841px\) \{\s*html\[data-rp-embed="1"\] \.app-shell:is\(\.role-owner, \.role-manager\) \.app-main \{ padding-bottom: 0; \}\s*[^\n]*\.app-content \{ padding-bottom: calc\(72px/, "the mascot's room is inside the scroll");
  const glass = readFileSync("src/features/legacy-crm/living-glass.ts", "utf8");
  assert.match(glass, /\$\{EMERALD\}:not\(#_#_#_\) \.project-feed-next \{ background: #0f3d30 !important;/);
});

/* ---------- «на разную услугу свои исполнители» (2026-12-29) ---------- */
test("the whole sheet names every visit with its services and crew instead of one common date", () => {
  const c: any = vm.createContext({ Date, Map, Set, Number, academyEsc: String, fmtDateTime: (v: string) => v, projectLineCrewText: (line: Row) => ({ people: line.crew }), projectLines: (o: Row) => o.lines });
  vm.runInContext(["workOrderVisits", "workOrderVisitsHtml"].map(n => fn(html, n)).join(""), c);
  const visits = c.workOrderVisits({ lines: [
    { name: "Плёнка", crew: "Первый, Второй", installationAt: "2026-12-29T08:00:00-08:00" }, { name: "Силикон", crew: "Первый, Второй", installationAt: "2026-12-29T16:00:00Z" },
    { name: "Электромонтаж", crew: "Электрик · наёмный", installationAt: "2026-12-28T14:30:00-08:00" }, { name: "Без даты", crew: "не назначен", installationAt: "" }, { name: "Выключено", crew: "Первый", installationAt: "2026-12-20T08:00:00-08:00", excluded: true },
  ] });
  assert.deepEqual(Array.from(visits, (v: any) => [Array.from(v.services).join("+"), v.crew]), [["Электромонтаж", "Электрик · наёмный"], ["Плёнка+Силикон", "Первый, Второй"]]);
  assert.match(c.workOrderVisitsHtml(visits), /Электромонтаж[\s\S]*Плёнка, Силикон/);
  assert.match(fn(html, "renderWorkOrderHtml"), /const several = visits\.length > 1;/);
});

function peopleWindow(role: string, box: Row) {
  const c: any = vm.createContext({ String, encodeURIComponent, academyEsc: String, currentUser: () => ({ role }), state: { workOrderPeople: { orderId: "o1", notes: {}, busy: "", error: "", ...box } } });
  vm.runInContext(fn(readFileSync("private/legacy/contractor-job.js", "utf8"), "contractorJobCanSend") + ["workOrderPeopleBox", "workOrderPersonHtml", "workOrderPeopleHtml"].map(n => fn(html, n)).join(""), c);
  return c.workOrderPeopleHtml({ id: "o1" });
}
const person = (extra: Row = {}): Row => ({ key: "u1", name: "Анна Тестова", kind: "employee", linked: true, state: "open", services: [{ name: "Плёнка", when: "29 дек, 8:00" }], url: "https://x.test/work-order/t", pdf: "/api/public/work-orders/t/pdf", ...extra });

test("the office sees everyone's own work, PDF, link and the bot; a contractor and an unlinked person get no bot button", () => {
  const list = [person(), person({ key: "u2", name: "Борис Примеров", linked: false }), person({ key: "h1", name: "Электрик Пробный", kind: "hired", linked: false })];
  const out = peopleWindow("manager", { list, bot: "test_bot", botReady: true });
  assert.equal(out.match(/data-work-order-person=/g).length, 3); assert.equal(out.match(/>PDF<\/a>/g).length, 3); assert.equal(out.match(/Отправить ссылку/g).length, 3);
  assert.equal(out.match(/>Отправить в бот</g).length, 1);
  assert.match(out, /бот не подключён/); assert.match(out, /Подрядчика в боте нет/); assert.match(out, /@test_bot/);
  assert.equal(peopleWindow("installer", { list }), "", "an installer does not see the others");
  assert.doesNotMatch(peopleWindow("owner", { list: [person({ state: "not_confirmed" })] }), />PDF</);
  assert.match(peopleWindow("owner", { list: [] }), /Исполнители ещё не назначены/); assert.match(peopleWindow("owner", { list: null, error: "Нет связи" }), /Нет связи[\s\S]*Повторить/);
});

test("project notices never carry the client's page, and copies of client messages stay in the office", () => {
  const notify = fn(html, "notifyStatusChange");
  assert.doesNotMatch(notify, /clientPortalUrl/); assert.match(notify, /staffOrderUrl\(order\.id\)/); assert.match(notify, /if \(!u \|\| isInstallerOnly\(u\)\) return;/);
  const people: Row = { o: { id: "o", role: "owner" }, m: { id: "m", role: "manager" }, z: { id: "z", role: "measurer" }, i: { id: "i", role: "installer" } };
  const c: any = vm.createContext({ Set, db: { users: Object.values(people) }, getUser: (id: string) => people[id] });
  vm.runInContext(fn(html, "orderCommunicationTeamIds"), c);
  assert.deepEqual(Array.from(c.orderCommunicationTeamIds({ managerId: "m", measurerId: "z", installerIds: ["i"] })), ["m", "o"]);
});
