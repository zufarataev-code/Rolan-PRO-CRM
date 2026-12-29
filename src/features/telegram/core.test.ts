import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  isTeamChat,
  linkTelegramChat,
  phoneKey,
  readTelegramUpdate,
  TELEGRAM_TOKEN_PATTERN,
  teamUserByPhone,
  telegramChatsOf,
  telegramNotice,
  textForTeamChat,
} from "./core";

// Owner, 2026-12-10: «нам нужно подключить сейчас бота Telegram для уведомлений».
const payload = {
  users: [
    { id: "u_o1", role: "owner", name: "Zufar", phone: "+1 (818) 321-12-12", telegramChatId: "111" },
    { id: "u_z1", role: "measurer", name: "Zufar Ataev", phone: "8183211212", telegramChatId: "" },
    { id: "u_m1", role: "manager", name: "Danil", phone: "+1 424 555 0101", telegramChatId: "" },
    { id: "u_i1", role: "installer", name: "Gone", phone: "+1 424 555 0199", telegramChatId: "999", active: false },
  ],
};

test("a BotFather token is recognised; anything else is not a token", () => {
  assert.ok(TELEGRAM_TOKEN_PATTERN.test("7123456789:AAHk3l-Zx_abcdefghijklmnopqrstuvwx1"));
  for (const value of ["", "connected", "7123456789", "sk_live_abcdefghijklmnop", "7123456789:short", "abc:AAHk3l-Zx_abcdefghijklmnopqrstuvwx1"]) assert.ok(!TELEGRAM_TOKEN_PATTERN.test(value), value);
});

test("an employee is found by the phone in his card, however it is written", () => {
  assert.equal(phoneKey("+1 (818) 321-12-12"), "8183211212");
  assert.equal(phoneKey("12345"), "");
  assert.equal(teamUserByPhone(payload, "18183211212")?.id, "u_o1", "the office card first");
  assert.equal(teamUserByPhone(payload, "+14245550101")?.id, "u_m1");
  assert.equal(teamUserByPhone(payload, "+14245550199"), null, "a switched-off card is nobody");
  assert.equal(teamUserByPhone(payload, "+13105550000"), null);
});

test("«Отправить мой номер» writes the chat into every card of that person and nowhere else", () => {
  const result = linkTelegramChat(payload, "+18183211212", 555000111);
  assert.ok(result);
  assert.deepEqual(result.linked.map((user) => user.id), ["u_o1", "u_z1"]);
  const users = result.payload.users as { id: string; telegramChatId: string }[];
  assert.equal(users.map((user) => `${user.id}:${user.telegramChatId}`).join(" "), "u_o1:555000111 u_z1:555000111 u_m1: u_i1:999");
  assert.equal(payload.users[0].telegramChatId, "111", "the given payload is not changed");
  assert.equal(linkTelegramChat(payload, "+13105550000", 1234), null);
  assert.equal(linkTelegramChat(payload, "+18183211212", "not-a-chat"), null);
});

test("a notice goes to each person once, only to linked active cards, and only to the team's chats", () => {
  const linked = linkTelegramChat(payload, "+18183211212", "555")!.payload;
  assert.deepEqual(telegramChatsOf(linked, ["u_o1", "u_z1", "u_m1", "u_i1"]), ["555"]);
  assert.equal(isTeamChat(linked, "555"), true);
  assert.equal(isTeamChat(linked, 555), true);
  assert.equal(isTeamChat(linked, "777"), false);
  assert.equal(isTeamChat(linked, ""), false);
  assert.equal(telegramNotice("Новый лид — <позвонить>", "Anna & Co, +1818…"), "🔔 <b>Новый лид — &lt;позвонить&gt;</b>\nAnna &amp; Co, +1818…");
});

test("only the person's own shared phone links him; a forwarded contact or a group does not", () => {
  const own = readTelegramUpdate({ message: { chat: { id: 42, type: "private" }, from: { id: 42, first_name: "Misha" }, contact: { phone_number: "+14245550101", user_id: 42 } } });
  assert.deepEqual(own, { chatId: "42", privateChat: true, text: "", ownPhone: "+14245550101", firstName: "Misha" });
  const forwarded = readTelegramUpdate({ message: { chat: { id: 42, type: "private" }, from: { id: 42 }, contact: { phone_number: "+18183211212", user_id: 7 } } });
  assert.equal(forwarded?.ownPhone, "");
  assert.equal(readTelegramUpdate({ message: { chat: { id: 42, type: "private" }, from: { id: 42 }, contact: { phone_number: "+18183211212" } } })?.ownPhone, "");
  assert.equal(readTelegramUpdate({ message: { chat: { id: -100, type: "group" }, from: { id: 42 }, text: "/start" } })?.privateChat, false);
  assert.equal(readTelegramUpdate({ edited_message: {} }), null);
  assert.equal(readTelegramUpdate(null), null);
});

// Owner, 2026-12-29: «они могут к нашему боту подключиться и получать только свои уведомления?» The project notice
// carried the client's page, and the prices are on it. A CRM tab left open sends that old text, so the server cleans it.
test("only an office chat may get the client's page with prices or a sum", () => {
  const team = { users: [
    { id: "o", role: "owner", name: "О", phone: "", telegramChatId: "1" }, { id: "o2", role: "installer", name: "О", phone: "", telegramChatId: "1" },
    { id: "m", role: "manager", name: "М", phone: "", telegramChatId: "2" }, { id: "i", role: "installer", name: "И", phone: "", telegramChatId: "3" }, { id: "z", role: "measurer", name: "З", phone: "", telegramChatId: "4" },
  ] };
  const text = '<b>R-1</b>\nСумма: $1,250.50 · долг 300 USD\nМонтаж 29.12.2026, 08:00\n<a href="https://crm.example.com/proposal/abc?x=1">Открыть заказ</a>\nhttps://crm.example.com/proposal/abc';
  assert.equal(textForTeamChat(team, "1", text), text); assert.equal(textForTeamChat(team, 2, text), text);
  for (const chat of ["3", "4", "9"]) {
    const seen = textForTeamChat(team, chat, text);
    assert.doesNotMatch(seen, /proposal|\$|1,250|300|USD|<a|<\/a>/); assert.match(seen, /<b>R-1<\/b>/); assert.match(seen, /Монтаж 29\.12\.2026, 08:00/);
  }
  const own = '<a href="https://crm.example.com/work-order/abc">Заказ-наряд</a>';
  assert.equal(textForTeamChat(team, "3", own), own, "their own link stays");
});

// The wiring needs the database and Telegram, so the rule is pinned in the source.
test("the bot token stays on the server: the working CRM sends through the CRM, never to Telegram itself", () => {
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.doesNotMatch(html, /api\.telegram\.org/);
  assert.doesNotMatch(html, /db\.settings\??\.telegramBotToken\s*[?)]/, "nothing decides by a token in the browser");
  const send = html.slice(html.indexOf("async function sendTelegram("), html.indexOf("function whatsappLink("));
  assert.match(send, /fetch\('\/api\/v1\/telegram\/send'/);
  assert.match(html, /<input id="set-tg" type="password" autocomplete="off" value=""/);
  const service = readFileSync("src/features/telegram/service.ts", "utf8");
  assert.match(service, /token_encrypted: encryptBankSecret\(token\)/);
  assert.match(service, /const payload = await workspacePayload\(\);\s+if \(!isTeamChat\(payload, chat\)\) return \{ ok: false as const/);
  assert.match(service, /sendTelegramMessage\(chat, textForTeamChat\(payload, chat, text\)\)/);
  assert.match(service, /expected\.length > 0 && expected\.length === given\.length && timingSafeEqual\(expected, given\)/);
  const hook = readFileSync("app/api/webhooks/telegram/route.ts", "utf8");
  assert.match(hook, /telegramWebhookSecretMatches\(request\.headers\.get\("x-telegram-bot-api-secret-token"\)\)/);
  const lead = readFileSync("src/features/sales/lead-first-touch.ts", "utf8");
  assert.match(lead, /await notifyLeadTeamTelegram\(title, message\);\s+if \(!recipientUserId\) return;/);
});
