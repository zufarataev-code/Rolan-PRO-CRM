// A manager's laptop is not in Los Angeles: every date here must still be the office clock.
process.env.TZ = "Europe/Kyiv";

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

const root = process.cwd();
const legacy = fs.readFileSync(path.join(root, "private/legacy/rolanpro-crm-cloud.html"), "utf8");
const stages = fs.readFileSync(path.join(root, "private/legacy/production-stages.js"), "utf8");

function fn(source: string, name: string) {
  const start = source.search(new RegExp(`^(?:async )?function ${name}\\(`, "m"));
  assert.ok(start >= 0, `${name} exists`);
  const end = source.indexOf("\n}", start);
  const line = source.slice(start, source.indexOf("\n", start));
  return line.endsWith("}") ? `${line}\n` : `${source.slice(start, end + 2)}\n`;
}

const MEASURE_SMS = "ROLANPRO: Hello, {client}! Your measurement visit for {orderNo} is scheduled for {date}.";
const RU_EMAIL = { subject: "Замер назначен — {orderNo}", body: "Здравствуйте, {client}!\n\nЗамер по заказу {orderNo} назначен.\n\n{company}" };

// Test data only. 9:00-10:00 in Los Angeles on Dec 29 is 19:00-20:00 in Kyiv.
const NINE = "2026-12-29T17:00:00.000Z";
const TEN = "2026-12-29T18:00:00.000Z";

function context({ order = {}, client = {}, sms = {}, email = {}, link = "" }: any = {}) {
  const o = { id: "o1", number: "R-1", clientId: "c1", status: "measurement_scheduled", measurementAt: NINE, measurementWindowEndAt: TEN, clientRequests: [], ...order };
  const c = { id: "c1", name: "Test Client", ...client };
  const sent: any[] = [];
  const ctx: any = vm.createContext({
    console, sent, state: { lang: "ru" },
    I18N: { ru: { measurement_scheduled: "Замер назначен" }, en: { measurement_scheduled: "Measurement scheduled" } },
    db: { settings: { companyName: "RolanPRO", sms: { templates: sms }, email: { templates: email } } },
    getOrder: () => o, getClient: () => c, projectClientAutoNotificationsAllowed: () => true, communicationSettings: () => ({}),
    orderAddress: () => "1 Test St", clientPortalUrl: () => "", clientVisitLink: async () => link, orderRevenue: () => 0, orderDebt: () => 0,
    orderAmountDue: () => 0, orderClientOwes: () => false, fmtMoney: (n: number) => `$${n}`, orderUserCanManage: () => true,
    sendClientOperationalMessage: (_o: any, subject: string, body: string, key: string, opts: any = {}) => sent.push({ subject, body, key, sms: opts.smsBody }),
    dispatchClientCommunication: async (_o: any, subject: string, body: string, key: string, opts: any) => sent.push({ subject, body, key, sms: opts.smsBody }),
  });
  const names = ["T", "fmtDateTime", "clientMessageLang", "clientMessageName", "clientGreeting", "clientWhenText", "clientEventWhenText", "clientEventTitle", "clientStatusText",
    "clientTemplateFits", "clientEnglishEmailTemplate", "clientEmailTemplate", "clientFollowUpText", "orderEventInfo", "orderClientActiveEvent", "clientNoticePortalText",
    "notifyClientEventScheduled", "notifyClientRequestResolved", "autoNotifyClient", "smsVars", "emailVars", "fillTemplate", "getSmsTemplate", "getEmailTemplate",
    "orderCommunicationVars", "orderCommunicationTemplates", "orderCommunicationBody", "datetimeLocalValue", "officeInputIso"];
  vm.runInContext(names.map(name => fn(legacy, name)).join("") + ["officeWallParts", "officeWallIso", "installRangeText", "installPlanEnd", "measureWindow", "measureClockText", "measureWindowTimeText", "measureWhenText"].map(name => fn(stages, name)).join(""), ctx);
  return { ctx, sent, o };
}

test("the device really is outside Los Angeles", () => {
  assert.equal(new Date(NINE).getHours(), 19);
});

test("the measurement notice: Los Angeles time, English, 12-hour clock, no «-» for a name", async () => {
  const { ctx, sent } = context({ client: { name: "-" }, sms: { measurement_scheduled: MEASURE_SMS } });
  await ctx.notifyClientEventScheduled("o1", "measure");
  assert.equal(sent[0].sms, "ROLANPRO: Hello! Your measurement visit for R-1 is scheduled for Tue, Dec 29, 2026, 9:00 AM - 10:00 AM.");
  assert.equal(sent[0].subject, "Your RolanPRO measurement visit is scheduled: R-1");
  assert.match(sent[0].body, /^Hello!\n\nYour measurement visit for project R-1 is scheduled for Tue, Dec 29, 2026, 9:00 AM - 10:00 AM\.\nAddress: 1 Test St\n/);
  assert.doesNotMatch(JSON.stringify(sent[0]), /[а-яё]|19:00|7:00 PM|\u202f/i);
});

test("consultation and installation say the office time too", async () => {
  const { ctx, sent } = context({ order: { consultationAt: NINE, installationAt: "2026-12-30T16:00:00.000Z" } });
  await ctx.notifyClientEventScheduled("o1", "consultation");
  await ctx.notifyClientEventScheduled("o1", "install");
  assert.match(sent[0].body, /^Hello, Test Client!\n\nYour consultation for project R-1 is scheduled for Tue, Dec 29, 2026, 9:00 AM\./);
  assert.match(sent[0].sms, /9:00 AM/);
  assert.match(sent[1].body, /Your installation for project R-1 is scheduled for Wed, Dec 30, 2026, 8:00 AM\./);
  assert.match(sent[1].sms, /Wed, Dec 30, 2026, 8:00 AM/);
});

test("a client with Russian chosen in the card keeps Russian, with the right hour", async () => {
  const { ctx, sent } = context({ client: { name: "Тест", preferredLanguage: "ru" } });
  await ctx.notifyClientEventScheduled("o1", "measure");
  assert.match(sent[0].body, /^Здравствуйте, Тест!\n\nЗамер по заказу R-1 назначен\(а\) на 29\.12\.2026, 09:00–10:00\./);
});

test("a visit over the summer clock keeps its hour", () => {
  const { ctx } = context();
  assert.equal(ctx.clientWhenText("2026-07-10T16:00:00.000Z", "", "en"), "Fri, Jul 10, 2026, 9:00 AM");
  assert.equal(ctx.clientWhenText("", "", "en"), "");
});

test("what is a name and what is not", () => {
  const { ctx } = context();
  for (const name of ["-", "", "  ", "?", "...", "Без имени", "Client", undefined]) assert.equal(ctx.clientMessageName({ name }), "", String(name));
  for (const name of ["Ann", "Иван", "José", "李"]) assert.equal(ctx.clientMessageName({ name }), name);
  assert.equal(ctx.fillTemplate("Здравствуйте, {client}! {orderNo}", { client: "", orderNo: "R-1" }), "Здравствуйте! R-1");
  assert.equal(ctx.fillTemplate("RolanPRO: {client}, your visit", { client: "" }), "RolanPRO: your visit");
});

test("a status letter saved in Russian goes in English to an English client, an English one goes as saved", async () => {
  const russian = context({ email: { measurement_scheduled: RU_EMAIL } });
  await russian.ctx.autoNotifyClient(russian.o, "measurement_scheduled");
  assert.equal(russian.sent[0].subject, "Your measurement visit is scheduled: project R-1");
  assert.match(russian.sent[0].body, /^Hello, Test Client!/);
  assert.doesNotMatch(JSON.stringify(russian.sent[0]), /[а-яё]/i);

  const own = context({ email: { measurement_scheduled: { subject: "Own {orderNo}", body: "Own text for {client}" } } });
  await own.ctx.autoNotifyClient(own.o, "measurement_scheduled");
  assert.equal(own.sent[0].subject, "Own R-1");

  const ru = context({ client: { preferredLanguage: "ru" }, email: { measurement_scheduled: RU_EMAIL } });
  await ru.ctx.autoNotifyClient(ru.o, "measurement_scheduled");
  assert.match(ru.sent[0].body, /^Здравствуйте, Test Client!/);
});

test("every status with a Russian default letter has an English one", () => {
  const { ctx } = context();
  const start = legacy.search(/consultation_scheduled: \{ subject: '✅ Консультация/);
  assert.ok(start > 0);
  const keys = [...legacy.slice(start, legacy.indexOf("review_request:", start) + 60).matchAll(/^\s*(\w+): *\{ subject:/gm)].map(match => match[1]);
  assert.ok(keys.length >= 13, `found ${keys.length}`);
  for (const key of [...keys, "consultation_scheduled"]) {
    const letter = ctx.clientEnglishEmailTemplate(key);
    assert.ok(letter, key);
    assert.doesNotMatch(letter.subject + letter.body, /[а-яё]/i);
  }
});

test("texts from the project card and the answer to a client's request follow the client's language", () => {
  const { ctx, sent } = context({ client: { name: "-" }, order: { clientRequests: [{ id: "q", type: "reschedule", eventType: "measure", requestedAt: NINE }] } });
  assert.match(ctx.orderCommunicationBody("o1", "appointment"), /^Hello! Scheduled for project R-1: measurement visit: Tue, Dec 29, 2026, 9:00 AM - 10:00 AM\./);
  assert.doesNotMatch(ctx.orderCommunicationBody("o1", "status"), /[а-яё]/i);
  ctx.notifyClientRequestResolved("o1", "q", true);
  assert.match(sent[0].body, /^Hello!\n\nWe accepted your request about the measurement visit for project R-1\.\nNew time: Tue, Dec 29, 2026, 9:00 AM\./);
});

test("follow-ups after the installation are in the client's language", () => {
  const { ctx } = context();
  const rule = { id: "fu_review_24h", label: "Запрос отзыва", template: "RolanPRO: Спасибо! {portalUrl}" };
  assert.doesNotMatch(JSON.stringify(ctx.clientFollowUpText(rule, "en")), /[а-яё]/i);
  assert.equal(ctx.clientFollowUpText(rule, "ru").text, rule.template);
  assert.equal(ctx.clientFollowUpText({ id: "own", label: "Hi", template: "My text" }, "en").text, "My text");
});

test("the CRM shows and saves the office clock on any device", () => {
  const { ctx, o } = context();
  assert.equal(ctx.measureWhenText(o), "29.12.2026, 09:00–10:00");
  assert.equal(ctx.datetimeLocalValue(NINE), "2026-12-29T09:00");
  assert.equal(ctx.officeInputIso("2026-12-29T09:00"), NINE);
  assert.equal(ctx.officeInputIso(""), "");
  assert.match(ctx.installRangeText({ installationAt: NINE, endsAt: "2026-12-30T02:00:00.000Z" }), /29 дек\.? 09:00–18:00/);
  assert.equal(ctx.fmtDateTime("2026-12-29T09:00"), "29.12.2026, 09:00", "a time without a zone is already a wall clock");
  for (const name of ["projectCardSetDate", "readProjectServiceSchedule", "updateWorkItem", "requestClientScheduleChange"]) assert.match(fn(legacy, name), /officeInputIso\(/);
});

test("the client's visit page shows Los Angeles time", () => {
  const card = fs.readFileSync(path.join(root, "src/components/public-visit-card.tsx"), "utf8");
  assert.equal(card.match(/timeZone: "America\/Los_Angeles"/g)?.length, 2);
});
