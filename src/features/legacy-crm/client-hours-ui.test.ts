import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-17: «клиентов должны уведомлять в рабочее время, условно с 8 утра до 6 вечера».
// The server holds the message; the working CRM must say so instead of «отправлено».
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const fn = (name: string) => {
  const start = html.search(new RegExp(`(?:async )?function ${name}\\(`));
  assert.ok(start >= 0, name);
  return html.slice(start, html.indexOf("\n}\n", start) + 3);
};

test("team notices and the Twilio test are marked staff and never wait", () => {
  assert.match(fn("sendSmsViaTwilio"), /audience: context\.audience \|\| null/);
  assert.match(fn("sendWhatsAppViaTwilio"), /audience: context\.audience \|\| null/);
  assert.match(html, /тест Twilio\. Если получили это — настройка верна\.', \{ audience: 'staff' \}\)/);
});

test("a held message shows as «ждёт рабочего времени» with its time, in the order history and the composers", () => {
  const ctx: Record<string, unknown> = {};
  vm.createContext(ctx);
  vm.runInContext(fn("clientHoursScheduledLabel") + fn("communicationStatusLabel") + fn("communicationStatusClass"), ctx);
  const label = ctx.clientHoursScheduledLabel as (r: unknown) => string;
  assert.equal(label({ scheduled: true, send_at_label: "завтра в 8:00" }), "завтра в 8:00");
  assert.equal(label({ sid: "SM1", status: "queued" }), "");
  assert.equal((ctx.communicationStatusLabel as (s: string) => string)("scheduled"), "ждёт рабочего времени");
  assert.match((ctx.communicationStatusClass as (s: string) => string)("scheduled"), /amber/);

  const dispatch = fn("dispatchClientCommunication");
  assert.match(dispatch, /recordCommunicationDispatch\(o, 'sms', 'scheduled', smsBody, `Ждёт рабочего времени, уйдёт \$\{later\}/);
  assert.match(dispatch, /recordCommunicationDispatch\(o, 'email', 'scheduled', emailBody/);
  assert.match(dispatch, /recordCommunicationDispatch\(o, 'whatsapp', 'scheduled', body/);
  assert.match(fn("sendClientConversationMessage"), /Сейчас нерабочее время: сообщение уйдёт клиенту \$\{later\}/);
  assert.match(fn("sendWorkMailComposer"), /письмо уйдёт \$\{later\}/);
});

test("Настройки → Автосвязь: client hours 8:00–18:00 by default, with the waiting queue", () => {
  const ctx: Record<string, unknown> = { db: { settings: {} }, save() {}, render() {}, alert() {} };
  vm.createContext(ctx);
  vm.runInContext(fn("clientHoursSettings") + fn("setClientHoursValue"), ctx);
  const settings = (ctx.clientHoursSettings as () => Record<string, unknown>)();
  assert.deepEqual({ ...settings }, { enabled: true, startHour: 8, endHour: 18, weekends: false });
  (ctx.setClientHoursValue as (k: string, v: unknown) => void)("endHour", "7");
  assert.equal((ctx.db as any).settings.clientHours.endHour, 18, "the end cannot be before the start");
  (ctx.setClientHoursValue as (k: string, v: unknown) => void)("weekends", true);
  assert.equal((ctx.db as any).settings.clientHours.weekends, true);
  assert.match(html, /\$\{clientHoursSettingsBlock\(\)\}/);
  assert.match(fn("clientHoursSettingsBlock"), /Часы для клиентов/);
  assert.match(fn("loadClientHoursQueue"), /\/api\/v1\/integrations\/client-hours\/queue/);
});

test("КП written at night says it will go in working hours", () => {
  const ctx: Record<string, unknown> = {};
  vm.createContext(ctx);
  vm.runInContext(fn("premiumSendDeliveryText"), ctx);
  const text = (ctx.premiumSendDeliveryText as (p: unknown, v?: number) => string)({
    data: { proposal: { delivery: { delivered: [{ channel: "email", to: "c@example.com", scheduled_at: "2026-12-18T16:00:00Z" }], summary: "email (c@example.com) — уйдёт завтра в 8:00" } } },
  }, 2);
  assert.equal(text, "КП v2 уйдёт клиенту в рабочее время: email (c@example.com) — уйдёт завтра в 8:00.");
});

test("project card: «Выходные согласованы» lets this project's messages go on the weekend", () => {
  const order: Record<string, any> = { id: "o1" };
  let saved = 0;
  const ctx: Record<string, unknown> = {
    getOrder: () => order, currentUser: () => ({ id: "u1" }), orderUserCanManage: () => true, orderUserCanAccess: () => true,
    save: () => { saved += 1; }, render() {}, academyEsc: (v: string) => v,
  };
  vm.createContext(ctx);
  vm.runInContext(fn("projectWeekendAgreed") + fn("renderProjectWeekendControl") + fn("setProjectWeekendAgreed"), ctx);
  const render = ctx.renderProjectWeekendControl as (o: unknown, m?: boolean) => string;
  assert.match(render(order, true), /Выходные согласованы/);
  assert.doesNotMatch(render(order, true), /px" checked/);
  (ctx.setProjectWeekendAgreed as (id: string, v: boolean) => boolean)("o1", true);
  assert.equal(order.weekendAgreed, true);
  assert.match(render(order, true), /px" checked/);
  (ctx.setProjectWeekendAgreed as (id: string, v: boolean) => boolean)("o1", false);
  assert.equal("weekendAgreed" in order, false, "unticked goes back to «by the calendar», never a hard no");
  assert.equal(saved, 2);
  assert.match(html, /renderProjectWeekendControl\(o, true\)/);
  assert.match(html, /renderProjectWeekendControl\(o, canManage\)/);
});
