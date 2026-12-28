import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  attachmentHref, attachmentLabel, botIsSilent, canReply, planMessages, readConversations, readOutgoingFiles,
  safeAttachmentUrl, sendRefusalText, type IncomingMessage, type KnownMessage,
} from "@/features/messenger/core";
import { leadConversation, textDelivery } from "@/features/messenger/lead-conversation";

const at = (minutes: number) => new Date(Date.UTC(2026, 11, 28, 16, minutes));
const incoming = (change: Partial<IncomingMessage> = {}): IncomingMessage => ({
  externalMessageId: "m1", direction: "in", author: "client", text: "Hi", attachments: [], status: "sent", error: null, sentAt: at(0), ...change,
});
const known = (change: Partial<KnownMessage> = {}): KnownMessage => ({
  messageId: "row1", externalMessageId: "m1", direction: "in", author: "client", body: "Hi", sentAt: at(0), ...change,
});

test("only readable messages and only Meta's own links get in", () => {
  const read = readConversations({ conversations: [
    { platform: "messenger", page_id: "p", external_contact_id: "c", contact_name: "Anna", messages: [
      { external_message_id: "m1", direction: "in", author: "manager", text: " Hi ", sent_at: at(0).toISOString() },
      { direction: "in", text: "", sent_at: at(0).toISOString() },
      { direction: "in", text: "", sent_at: at(1).toISOString(), attachments: [{ type: "image", url: "https://scontent.xx.fbcdn.net/a.jpg", key: "crm/x/2026-12/a.jpg" }, { type: "image", url: "https://evil.test/a.jpg" }] },
      { direction: "sideways", text: "x", sent_at: at(0).toISOString() },
      { direction: "in", text: "x", sent_at: "never" },
    ] },
    { platform: "telegram", page_id: "p", external_contact_id: "c", messages: [] },
  ] });
  assert.equal(read?.length, 1);
  assert.equal(read?.[0].messages.length, 2);
  assert.equal(read?.[0].messages[0].author, "client", "the Worker cannot name a message a manager's");
  assert.deepEqual(read?.[0].messages[1].attachments, [{ type: "image", url: "https://scontent.xx.fbcdn.net/a.jpg" }, { type: "image" }]);
  assert.equal(readConversations({}), null);
  for (const url of ["http://scontent.fbcdn.net/a", "https://fbcdn.net.evil.test/a", "https://evilfbcdn.net/a", "javascript:alert(1)", 5]) assert.equal(safeAttachmentUrl(url), undefined);
});

test("one message is one record, whoever brings it first", () => {
  assert.deepEqual(planMessages([known()], [incoming()], false), { create: [], update: [] });
  assert.equal(planMessages([known()], [incoming({ externalMessageId: "m2" })], false).create.length, 1, "«да» twice is two messages");
  assert.equal(planMessages([known()], [incoming({ externalMessageId: "t_other" })], true).create.length, 0, "the history names it differently");
  const second = planMessages([known()], [incoming({ externalMessageId: "m2" }), incoming()], true);
  assert.deepEqual(second.create.map((message) => message.externalMessageId), ["m2"], "the known «да» does not hide the missed one");
  const echo = planMessages([known({ externalMessageId: null, direction: "out", author: "page" })], [incoming({ direction: "out", author: "bot" })], false);
  assert.deepEqual(echo, { create: [], update: [{ messageId: "row1", author: "bot", externalMessageId: "m1" }] });
});

test("the 24 hours of Meta and the silence of the bot", () => {
  const now = at(0);
  assert.equal(canReply(new Date(now.getTime() - 23 * 3_600_000), now), true);
  assert.equal(canReply(new Date(now.getTime() - 24 * 3_600_000), now), false);
  assert.equal(canReply(null, now), false);
  assert.equal(botIsSilent(at(1), now), true);
  assert.equal(botIsSilent(now, now), false);
  assert.match(sendRefusalText("window_closed", "messenger"), /24 часов/);
  assert.match(sendRefusalText("anything", "messenger"), /не ушёл/);
});

// Owner, 2026-12-28: «Нам нужно иметь возможность отправлять файлы».
test("a manager's files: only from the CRM's storage, with the kind Meta knows", () => {
  const isKey = (key: string) => key.startsWith("crm/");
  const files = readOutgoingFiles([
    { key: "crm/m/a.jpg", contentType: "image/jpeg", name: "a.jpg" }, { key: "crm/m/b.pdf", contentType: "application/pdf" },
    { key: "crm/m/c.mp4", contentType: "video/mp4" }, { key: "https://evil.test/x", contentType: "image/png" }, null,
  ], isKey);
  assert.deepEqual(files, [
    { type: "image", key: "crm/m/a.jpg", name: "a.jpg" }, { type: "file", key: "crm/m/b.pdf" }, { type: "video", key: "crm/m/c.mp4" },
  ]);
  assert.equal(readOutgoingFiles(Array(20).fill({ key: "crm/m/a.jpg", contentType: "image/jpeg" }), isKey).length, 10);
  assert.deepEqual(readOutgoingFiles("x", isKey), []);
  assert.equal(attachmentHref(files[0]), "/api/v1/files/view?key=crm%2Fm%2Fa.jpg");
  assert.equal(attachmentHref({ type: "image", url: "https://a.fbcdn.net/x", key: "crm/m/a.jpg" }), "/api/v1/files/view?key=crm%2Fm%2Fa.jpg", "the CRM's copy outlives Meta's link");
  assert.equal(attachmentLabel([{ type: "image" }, { type: "image" }]), "📷 Фото · 2");
  const service = readFileSync("src/features/messenger/service.ts", "utf8");
  assert.ok(service.indexOf("data: { bot_paused_until: pausedUntil }") < service.indexOf('action: "send"'), "Gene is silent before the first part leaves");
});

test("the lead card shows all channels in one list and answers where the client wrote last", () => {
  const messenger = {
    threads: [{ id: "c1", platform: "messenger" as const, canReply: true }],
    messages: [
      { id: "a", contactId: "c1", at: at(1).toISOString(), direction: "in" as const, author: "client", authorName: null, body: "Hi", attachments: [], status: "received", error: null },
      { id: "b", contactId: "c1", at: at(3).toISOString(), direction: "out" as const, author: "bot", authorName: null, body: "Hello", attachments: [], status: "sent", error: null },
    ],
  };
  const text = { id: "s", at: at(2).toISOString(), channel: "whatsapp", direction: "in", body: "Photo", status: "received", kind: null, media: [{ contentType: "image/jpeg", url: "/x" }] };
  const both = leadConversation("+13105550141", messenger, [text]);
  assert.deepEqual(both.messages.map((message) => [message.channel, message.who]), [["messenger", "Клиент"], ["whatsapp", "Клиент"], ["messenger", "Gene, бот"]]);
  assert.deepEqual(both.reply.map((item) => item.channel), ["whatsapp", "messenger", "sms"]);
  const closed = leadConversation(null, { ...messenger, threads: [{ ...messenger.threads[0], canReply: false }] }, []);
  assert.deepEqual(closed.reply, [{ channel: "messenger", contactId: "c1", blocked: "прошло 24 часа" }]);
});

test("an SMS says «доставлено» only when the phone company confirmed it", () => {
  const out = (status: string, detail: string | null = null, sendAtLabel: string | null = null) => textDelivery({ direction: "out", status, detail, sendAtLabel });
  for (const status of ["queued", "accepted", "sending", "sent"]) {
    assert.equal(out(status)?.state, "pending");
    assert.match(out(status)?.text ?? "", /доставка ещё не подтверждена/);
  }
  assert.deepEqual(out("delivered"), { state: "delivered", text: "доставлено" });
  assert.deepEqual(out("undelivered", "Twilio undelivered, code 30006"), { state: "failed", text: "не доставлено: это городской номер, SMS он не принимает" });
  assert.deepEqual(out("undelivered", "Не доставлено: файл слишком большой (Twilio 11751)"), { state: "failed", text: "не доставлено: файл слишком большой (Twilio 11751)" });
  assert.deepEqual(out("scheduled", "", "завтра в 8:00"), { state: "scheduled", text: "ещё не отправлено, уйдёт завтра в 8:00" });
  assert.equal(textDelivery({ direction: "in", status: "received" }), null);
});

test("a new lead can be written to first; STOP closes SMS and says so", () => {
  const nobody = { threads: [], messages: [] };
  const fresh = leadConversation("+13105550141", nobody, [], { sender: "+1 833 555-0100", consent: false, stopped: false });
  assert.deepEqual(fresh.reply, [{ channel: "sms", contactId: null, blocked: null }]);
  assert.deepEqual(fresh.sms, { sender: "+1 833 555-0100", consent: false, stopped: false });
  assert.equal(leadConversation("+13105550141", nobody, [], { sender: null, consent: true, stopped: true }).reply[0].blocked, "клиент ответил STOP");
  assert.deepEqual(leadConversation(null, nobody, []).reply, [], "no phone, no SMS");
});
