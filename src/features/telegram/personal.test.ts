import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { type TestContext } from "node:test";
import vm from "node:vm";

import { prisma } from "@/lib/db";
import { notifyNewLeadTelegram } from "@/features/sales/lead-first-touch";
import { getTelegramSummary, handleTelegramUpdate } from "./service";
import { isTeamChat, linkTelegramChat, telegramChatsOf } from "./core";

function stubDb(t: TestContext, model: object, key: string, fn: () => Promise<unknown>) {
  const original = Reflect.get(model, key);
  const mock = t.mock.fn(fn);
  Reflect.set(model, key, mock);
  t.after(() => { Reflect.set(model, key, original); });
  return mock;
}

const users = [
  { id: "o", role: "owner", telegramChatId: "101" },
  { id: "m", role: "manager", telegramChatId: "102" },
  { id: "also_m", role: "manager", telegramChatId: "102" },
  { id: "field", role: "installer", telegramChatId: "103" },
  { id: "group", role: "manager", telegramChatId: "-105" },
  { id: "old", role: "owner", telegramChatId: "106", archived: true },
  { id: "off", role: "manager", telegramChatId: "107", active: false },
  { id: "first", role: "sales", telegramChatId: "108" },
  { id: "empty", role: "manager", telegramChatId: "" },
];
const payload = { users, settings: { leadAutoReply: { taskResponsibleId: "first" } } };

test("only personal, active chats are eligible, including users with more than one card", () => {
  assert.deepEqual(telegramChatsOf(payload, users.map(u => u.id)), ["101", "102", "103", "108"]);
  for (const chat of ["-105", "106", "107", ""]) assert.equal(isTeamChat(payload, chat), false);
  const staff = { users: [{ id: "staff", phone: "8185550123" }, ...users] };
  assert.equal(linkTelegramChat(staff, "+448185550123", "222"), null, "an international suffix match is not identity");
  assert.equal(linkTelegramChat(staff, "8185550123", "-100"), null);
  assert.equal(linkTelegramChat(staff, "8185550123", "102"), null);
});

test("personal status and lead delivery use the staff directory, once per eligible chat", async (t) => {
  const old = { ...process.env };
  t.after(() => { process.env = old; });
  process.env.TELEGRAM_BOT_TOKEN = "test-only";
  process.env.APP_URL = "https://office.example.test/";
  stubDb(t, prisma.telegramSettings, "findUnique", async () => null);
  stubDb(t, prisma.legacyWorkspace, "findUnique", async () => ({ payload }));
  const sent: { chat_id: string; text: string }[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return Response.json({ ok: true });
  });
  const summary = await getTelegramSummary(["field"]);
  assert.equal(summary.personalLinked, true);
  assert.equal(summary.linked, 4);
  assert.equal((await getTelegramSummary(["off", "group", "empty"])).personalLinked, false);
  assert.ok(!JSON.stringify(summary).includes("test-only"));
  for (const source of ["CallRail", "Messenger", "Запись в Messenger", "WhatsApp", "CRM"] as const) {
    sent.length = 0;
    await notifyNewLeadTelegram(source);
    assert.deepEqual(sent.map(s => s.chat_id).sort(), ["101", "102", "108"]);
    assert.ok(sent.every(s => s.text.includes(source) && s.text.includes("https://office.example.test/crm/leads")));
  }
});

test("the lead observer receives each new lead without taking over the first-contact assignment", async (t) => {
  const old = { ...process.env };
  t.after(() => { process.env = old; });
  process.env.TELEGRAM_BOT_TOKEN = "test-only";
  const leadAutoReply = { ...payload.settings.leadAutoReply, telegramWatcherId: "field" };
  stubDb(t, prisma.legacyWorkspace, "findUnique", async () => ({ payload: { users, settings: { leadAutoReply } } }));
  const sent: { chat_id: string; text: string }[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return Response.json({ ok: true });
  });

  await notifyNewLeadTelegram("CallRail");
  assert.deepEqual(sent.map((notice) => notice.chat_id).sort(), ["101", "102", "103", "108"]);
  assert.match(sent.find((notice) => notice.chat_id === "103")?.text ?? "", /Новый лид — CallRail/);

  sent.length = 0;
  leadAutoReply.telegramWatcherId = "also_m";
  await notifyNewLeadTelegram("CallRail");
  assert.deepEqual(sent.map((notice) => notice.chat_id).sort(), ["101", "102", "108"]);
});

test("two accounts sharing a phone cannot claim each other’s notices, one account with two roles can link", async (t) => {
  const old = { ...process.env };
  t.after(() => { process.env = old; });
  process.env.TELEGRAM_BOT_TOKEN = "test-only";
  const phone = "8185550123";
  const cards = [{ id: "a", phone }, { id: "b", phone }];
  stubDb(t, prisma.legacyWorkspace, "findUnique", async () => ({ payload: { users: cards }, revision: 4 }));
  let accounts = [{ legacy_user_ids: ["a"] }, { legacy_user_ids: ["b"] }];
  stubDb(t, prisma.user, "findMany", async () => accounts);
  const write = stubDb(t, prisma.legacyWorkspace, "updateMany", async () => ({ count: 1 }));
  t.mock.method(globalThis, "fetch", async () => Response.json({ ok: true }));
  const update = { message: { chat: { id: 222, type: "private" }, from: { id: 222 }, contact: { user_id: 222, phone_number: phone } } };
  await handleTelegramUpdate(update);
  assert.equal(write.mock.callCount(), 0);
  accounts = [{ legacy_user_ids: ["a", "b"] }];
  await handleTelegramUpdate(update);
  assert.equal(write.mock.callCount(), 1);
});

test("the employee sees a verified bot link or a personal status, never a token form", () => {
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  const render = vm.runInNewContext(html.slice(html.indexOf("function personalTelegramContent"), html.indexOf("async function refreshPersonalTelegram")) + "\npersonalTelegramContent");
  const ready = { configured: true, webhook: true, bot: "test_team_bot" };
  for (const value of [null, {}, { ...ready, webhook: false }, { ...ready, bot: 'x" onclick="evil()' }]) {
    assert.doesNotMatch(render(value), /href=|<input|evil/);
  }
  assert.match(render(ready), /https:\/\/t.me\/test_team_bot\?start=crm/);
  assert.match(render({ ...ready, personalLinked: true }), /Личный Telegram подключён/);
});

test("existing and replayed leads do not trigger extra new-lead alerts", () => {
  const fb = readFileSync("src/features/integrations/facebook-messenger.ts", "utf8");
  assert.match(fb, /if \(!captured.idempotent_replay\) \{[\s\S]{0,500}if \(captured.created && !payload.callback_time\) after\(\(\) => notifyNewLeadTelegram/);
  assert.match(fb, /if \(!booking.idempotent_replay && !booking.reused_lead\) after\(\(\) => notifyNewLeadTelegram/);
  assert.match(readFileSync("src/features/sales/whatsapp-bot.ts", "utf8"), /if \(created\) void notifyNewLeadTelegram/);
  assert.match(readFileSync("app/api/webhooks/callrail/route.ts", "utf8"), /call.direction === "inbound" && "created" in result && result.created\) \{\s+after\(\(\) => notifyNewLeadTelegram/);
});

test("the same bell screen checks progress on desktop and mobile without messaging anyone", async () => {
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  const js = html.slice(html.indexOf("function personalTelegramContent"), html.indexOf("// ---------- ORDER MODAL ----------", html.indexOf("function renderNotifications()")));
  for (const innerWidth of [375, 1440]) {
    const panel = { textContent: "", innerHTML: "" };
    let linked = false;
    let update: () => Promise<void> = async () => assert.fail();
    const context = vm.createContext({
      window: { innerWidth },
      myNotifications: () => [],
      renderPushCard: () => "",
      T: (key: string) => key,
      setTimeout: (fn: typeof update) => { update = fn; },
      document: { getElementById: (id: string) => id === "tg-personal" ? panel : null },
      fetch: async (path: string, init: RequestInit) => {
        assert.equal(path, "/api/v1/telegram/status");
        assert.equal(init.method ?? "GET", "GET");
        return Response.json({ data: { configured: true, webhook: true, bot: "example_bot", personalLinked: linked } });
      },
    });
    assert.match(vm.runInContext(js + "\nrenderNotifications()", context), /id="tg-personal"/);
    await update();
    assert.match(panel.innerHTML, /Открыть бота/);
    linked = true;
    await update();
    assert.match(panel.innerHTML, /Личный Telegram подключён/);
    assert.doesNotMatch(panel.innerHTML, /Открыть бота/);
  }
});
