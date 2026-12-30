// Client notices must stay English, on the Los Angeles clock, even when the
// manager's computer is in another timezone. Twilio and email stay mocked.
process.env.TZ = "Europe/Kyiv";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");

function fn(source: string, name: string) {
  const start = source.search(new RegExp(`^(?:async )?function ${name}\\(`, "m"));
  assert.ok(start >= 0, `${name} exists`);
  const lineEnd = source.indexOf("\n", start);
  const line = source.slice(start, lineEnd);
  if (line.trimEnd().endsWith("}")) return `${line}\n`;
  const end = source.indexOf("\n}\n", start);
  assert.ok(end > start, `${name} closes`);
  return `${source.slice(start, end + 3)}\n`;
}

const HELPERS = [
  "clientHasCyrillic", "clientFirstName", "clientGreeting", "clientLaParts", "clientClock", "clientWhenText",
  "clientEventEndIso", "clientEventWhenText", "clientEventTitle", "clientStatusEnglish", "clientEnglishSmsTemplate",
  "clientEnglishEmailTemplate", "clientSmsTemplate", "clientEmailTemplate", "clientFollowUpText",
  "clientNoticeStamp", "clientNoticeKey", "clientNoticeAlreadySent", "rememberClientNotice", "clientSafeTemplate", "smsVars", "emailVars", "fillTemplate",
  "getSmsTemplate", "getEmailTemplate", "orderEventInfo", "clientNoticePortalText", "notifyClientEventScheduled",
  "notifyClientRequestResolved", "autoNotifyClient", "orderCommunicationVars", "orderCommunicationTemplates",
  "orderCommunicationBody",
];

// Dec 30, 2026, 12:00-1:00 PM in Los Angeles is 20:00-21:00 UTC.
const NOON = "2026-12-30T20:00:00.000Z";
const ONE = "2026-12-30T21:00:00.000Z";

function context(extra: { order?: Record<string, unknown>; client?: Record<string, unknown> } = {}) {
  const order: any = {
    id: "o1", number: "R-100", clientId: "c1", status: "measurement_scheduled",
    measurementAt: NOON, measurementWindowEndAt: ONE, consultationAt: NOON,
    installationAt: NOON, clientRequests: [], timeline: [],
    ...extra.order,
  };
  const client = { id: "c1", name: "Alex Rivera", phone: "3105550100", email: "alex@example.com", ...extra.client };
  const sent: Array<Record<string, unknown>> = [];
  const ctx: any = vm.createContext({
    console, sent, Date,
    CLIENT_CALLBACK_PHONE: "(424) 325-0512",
    CLIENT_MESSAGE_TZ: "America/Los_Angeles",
    db: { settings: { companyName: "RolanPRO", sms: { templates: { measurement_scheduled: "Здравствуйте, замер" } }, email: { templates: { measurement_scheduled: { subject: "Замер", body: "Здравствуйте, {client}!" } } } } },
    getOrder: () => order,
    getClient: () => client,
    projectClientAutoNotificationsAllowed: () => true,
    communicationSettings: () => ({}),
    orderAddress: () => "100 Test Ave",
    clientPortalUrl: () => "https://example.test/p/R-100",
    clientVisitLink: async () => "",
    orderRevenue: () => 0,
    orderDebt: () => 0,
    orderAmountDue: () => 0,
    orderClientOwes: () => false,
    fmtMoney: (n: number) => `$${n}`,
    orderUserCanManage: () => true,
    orderClientActiveEvent: () => ({ type: "measure", at: order.measurementAt, title: "Замер" }),
    sendClientOperationalMessage: (_o: unknown, subject: string, body: string, key: string, opts: any = {}) => {
      sent.push({ subject, body, key, sms: opts.smsBody, email: opts.emailBody });
      return true;
    },
    save: () => {},
    dispatchClientCommunication: async (_o: unknown, subject: string, body: string, key: string, opts: any = {}) => {
      sent.push({ subject, body, key, sms: opts.smsBody, email: opts.emailBody });
    },
  });
  const source = HELPERS.map((name) => fn(html, name)).join("")
    + ["measureVisitNotifyClientEnRoute"].map((name) => fn(stages, name)).join("");
  vm.runInContext(`const CLIENT_CALLBACK_PHONE = '(424) 325-0512';\nconst CLIENT_MESSAGE_TZ = 'America/Los_Angeles';\n${source}`, ctx);
  return { ctx, sent, order, client };
}

test("the test clock is outside Los Angeles", () => {
  assert.equal(new Date(NOON).getHours(), 22);
});

test("visit time is Los Angeles 12-hour, with a shared AM/PM and start-only fallback", () => {
  const { ctx } = context();
  assert.equal(ctx.clientWhenText(NOON, ONE), "Wed, Dec 30, 12:00-1:00 PM");
  assert.equal(ctx.clientWhenText(NOON, ""), "Wed, Dec 30, 12:00 PM");
  assert.equal(ctx.clientWhenText("2026-12-30T19:00:00.000Z", "2026-12-30T21:00:00.000Z"), "Wed, Dec 30, 11:00 AM-1:00 PM");
  assert.equal(ctx.clientWhenText("2026-07-10T16:00:00.000Z", ""), "Fri, Jul 10, 9:00 AM");
  assert.equal(ctx.clientWhenText("", ONE), "");
  assert.doesNotMatch(ctx.clientWhenText(NOON, ONE), /19:00|22:00|10:00/);
});

test("an empty or dash name greets Hi, and never a dash", () => {
  const { ctx } = context();
  assert.equal(ctx.clientGreeting({ name: "-" }), "Hi,");
  assert.equal(ctx.clientGreeting({ name: "" }), "Hi,");
  assert.equal(ctx.clientGreeting({ name: "Alex Rivera" }), "Hi, Alex,");
  assert.equal(ctx.fillTemplate("Hi, {client}, your visit", { client: "" }), "Hi, your visit");
});

test("measurement SMS and email are English, with the real window", async () => {
  const { ctx, sent } = context({ client: { name: "-" } });
  await ctx.notifyClientEventScheduled("o1", "measure");
  assert.equal(sent.length, 1);
  assert.match(String(sent[0].sms), /^Hi, your Rolan Pro measurement visit for R-100 is scheduled for Wed, Dec 30, 12:00-1:00 PM\./);
  assert.match(String(sent[0].body), /^Hi,\n\nYour measurement visit for project R-100 is scheduled for Wed, Dec 30, 12:00-1:00 PM\./);
  assert.match(String(sent[0].body), /Rolan Pro/);
  assert.match(String(sent[0].sms), /\(424\) 325-0512/);
  assert.doesNotMatch(JSON.stringify(sent[0]), /[А-Яа-яЁё]|Здравствуйте|19:00|—|-!/);
  assert.doesNotMatch(JSON.stringify(sent[0]), /surcharge|processing fee|card fee/i);
});

test("consultation and installation use the same clock", async () => {
  const { ctx, sent, order } = context();
  await ctx.notifyClientEventScheduled("o1", "consultation");
  order.installationAt = "2026-12-31T20:00:00.000Z";
  order.clientNoticeLog = [{ type: "consultation", start: NOON, at: "2026-12-28T20:00:00.000Z" }];
  await ctx.notifyClientEventScheduled("o1", "install");
  assert.match(String(sent[0].body), /consultation for project R-100 is scheduled for Wed, Dec 30, 12:00 PM/);
  assert.match(String(sent[1].sms), /installation for R-100 is scheduled for Thu, Dec 31, 12:00 PM/);
});

test("the same visit window is not messaged twice", async () => {
  const { ctx, sent, order } = context();
  await ctx.notifyClientEventScheduled("o1", "measure");
  await ctx.notifyClientEventScheduled("o1", "measure");
  assert.equal(sent.length, 1);
  assert.equal(order.clientNoticeLog.length, 1);
  assert.equal(order.clientNoticeLog[0].key, "o1|measure|2026-12-30T20:00:00.000Z|2026-12-30T21:00:00.000Z");
});

test("consultation then measurement of the same window within a minute sends once", async () => {
  const { ctx, sent, order } = context({ order: { consultationEndAt: ONE } });
  await ctx.notifyClientEventScheduled("o1", "consultation");
  await ctx.notifyClientEventScheduled("o1", "measure");
  assert.equal(sent.length, 1);
  assert.equal(order.clientNoticeLog.length, 1);
});

test("a failed or disabled send is not remembered, so a later retry still goes", async () => {
  const failed = context();
  failed.ctx.sendClientOperationalMessage = () => false;
  await failed.ctx.notifyClientEventScheduled("o1", "measure");
  assert.equal(failed.order.clientNoticeLog, undefined);
  failed.ctx.sendClientOperationalMessage = (_o: unknown, subject: string, body: string, key: string, opts: any = {}) => {
    failed.sent.push({ subject, body, key, sms: opts.smsBody });
    return true;
  };
  await failed.ctx.notifyClientEventScheduled("o1", "measure");
  assert.equal(failed.sent.length, 1);
  assert.equal(failed.order.clientNoticeLog.length, 1);

  const disabled = context();
  disabled.ctx.state = { currentUserId: "u1" };
  disabled.ctx.communicationSettings = () => ({ autoOnSchedule: false });
  disabled.ctx.sendClientOperationalMessage = undefined;
  // Use the real sender: schedule notices stay off, so nothing is recorded.
  const htmlNow = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  const start = htmlNow.search(/^async function sendClientOperationalMessage\(/m);
  const end = htmlNow.indexOf("\n}\n", start);
  vm.runInContext(htmlNow.slice(start, end + 3), disabled.ctx);
  await disabled.ctx.notifyClientEventScheduled("o1", "measure");
  assert.equal(disabled.sent.length, 0);
  assert.equal(disabled.order.clientNoticeLog, undefined);
});

test("changing the window, or moving a visit and back, sends the updated confirmation", async () => {
  const { ctx, sent, order } = context();
  await ctx.notifyClientEventScheduled("o1", "measure");
  order.measurementWindowEndAt = "2026-12-30T22:00:00.000Z";
  await ctx.notifyClientEventScheduled("o1", "measure");
  assert.equal(sent.length, 2);
  assert.match(String(sent[1].sms), /12:00-2:00 PM/);
  order.measurementAt = "2026-12-31T20:00:00.000Z";
  order.measurementWindowEndAt = "2026-12-31T21:00:00.000Z";
  await ctx.notifyClientEventScheduled("o1", "measure");
  order.measurementAt = NOON;
  order.measurementWindowEndAt = ONE;
  await ctx.notifyClientEventScheduled("o1", "measure");
  assert.equal(sent.length, 4);
  assert.match(String(sent[3].sms), /Wed, Dec 30, 12:00-1:00 PM/);
});

test("a later measurement on another day still sends", async () => {
  const { ctx, sent, order } = context();
  await ctx.notifyClientEventScheduled("o1", "consultation");
  order.measurementAt = "2026-12-31T20:00:00.000Z";
  order.measurementWindowEndAt = "2026-12-31T21:00:00.000Z";
  await ctx.notifyClientEventScheduled("o1", "measure");
  assert.equal(sent.length, 2);
  assert.match(String(sent[1].sms), /Thu, Dec 31, 12:00-1:00 PM/);
});

test("status letters ignore a saved Russian template", async () => {
  const { ctx, sent, order } = context();
  await ctx.autoNotifyClient(order, "measurement_scheduled");
  assert.equal(sent.length, 1);
  assert.match(String(sent[0].subject), /measurement visit is scheduled/i);
  assert.match(String(sent[0].body), /^Hi, Alex,/);
  assert.doesNotMatch(JSON.stringify(sent[0]), /[А-Яа-яЁё]/);
});

test("follow-up copy sent to a client is English", () => {
  const { ctx } = context();
  const review = ctx.clientFollowUpText({ id: "fu_review_24h", label: "Запрос отзыва", template: "RolanPRO: Спасибо за заказ {orderNo}!" });
  assert.match(review.text, /^Hi, \{client\}, thank you for project/);
  assert.doesNotMatch(review.text, /[А-Яа-яЁё]/);
});

test("measurer on-the-way email is English", async () => {
  const { ctx, sent, order } = context({ client: { name: "" } });
  ctx.projectClientAutoNotificationsAllowed = () => true;
  await ctx.measureVisitNotifyClientEnRoute(order);
  assert.match(String(sent[0].body), /^Hi,\n\nYour Rolan Pro measurement specialist is on the way/);
  assert.doesNotMatch(String(sent[0].body), /[А-Яа-яЁё]/);
});

test("the client visit page pins Los Angeles time", () => {
  const card = readFileSync("src/components/public-visit-card.tsx", "utf8");
  assert.equal(card.match(/timeZone: "America\/Los_Angeles"/g)?.length, 2);
});
