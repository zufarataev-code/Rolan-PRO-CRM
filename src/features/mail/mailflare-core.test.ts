import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";

import {
  applyLocalLabelChange,
  buildMailflareSendBody,
  mailflareRowToStored,
  mailProviderFromEnv,
  normalizeMailflareUrl,
  verifyMailflareSignature,
} from "@/features/mail/mailflare-core";

const SECRET = "s".repeat(40);
const FULL = {
  CRM_MAIL_PROVIDER: "mailflare",
  CRM_MAILFLARE_URL: "https://mail.example.com/",
  CRM_MAILFLARE_API_KEY: "key",
  CRM_MAILFLARE_MAILBOX_ID: "mbx_1",
  CRM_MAILFLARE_FROM: "Info@Example.com",
  CRM_MAILFLARE_WEBHOOK_SECRET: SECRET,
  NODE_ENV: "production",
};

test("Gmail stays the provider unless Mailflare is chosen and fully configured", () => {
  assert.equal(mailProviderFromEnv({}).provider, "gmail");
  assert.equal(mailProviderFromEnv({ ...FULL, CRM_MAIL_PROVIDER: "gmail" }).provider, "gmail");
  const partial = mailProviderFromEnv({ ...FULL, CRM_MAILFLARE_API_KEY: "" });
  assert.equal(partial.provider, "gmail");
  assert.deepEqual(partial.missing, ["CRM_MAILFLARE_API_KEY"]);
  assert.equal(mailProviderFromEnv({ ...FULL, CRM_MAILFLARE_WEBHOOK_SECRET: "short" }).provider, "gmail");
  const full = mailProviderFromEnv(FULL);
  assert.equal(full.provider, "mailflare");
  assert.equal(full.mailflare?.baseUrl, "https://mail.example.com");
  assert.equal(full.mailflare?.from, "info@example.com");
});

test("Mailflare URL must be HTTPS; loopback HTTP only outside production", () => {
  assert.equal(normalizeMailflareUrl("http://mail.example.com", "production"), null);
  assert.equal(normalizeMailflareUrl("http://127.0.0.1:3840", "production"), null);
  assert.equal(normalizeMailflareUrl("http://127.0.0.1:3840", "development"), "http://127.0.0.1:3840");
  assert.equal(normalizeMailflareUrl("https://user:pw@mail.example.com", "production"), null);
  assert.equal(normalizeMailflareUrl("https://mail.example.com/?x=1", "production"), null);
  assert.equal(normalizeMailflareUrl("not a url", "production"), null);
});

test("send body keeps the CRM's plain text and threads replies", () => {
  const config = mailProviderFromEnv(FULL).mailflare!;
  const body = buildMailflareSendBody(config, { to: "client@example.net\r\nBcc: x@y.z", subject: "КП\nRolan PRO", body: "Hello", inReplyTo: "<a@b>" });
  assert.equal(body.mailboxId, "mbx_1");
  assert.equal(body.from, "info@example.com");
  assert.equal(body.to, "client@example.net Bcc: x@y.z");
  assert.equal(body.subject, "КП Rolan PRO");
  assert.equal(body.text, "Hello");
  assert.deepEqual(body.references, ["<a@b>"]);
  assert.throws(() => buildMailflareSendBody(config, { to: " ", subject: "s", body: "b" }));
});

test("webhook signature is HMAC-SHA256 hex over the raw body", () => {
  const raw = JSON.stringify({ type: "message.inbound", data: { messageId: "msg_1" } });
  const good = createHmac("sha256", SECRET).update(raw).digest("hex");
  assert.equal(verifyMailflareSignature(raw, good, SECRET), true);
  assert.equal(verifyMailflareSignature(raw + " ", good, SECRET), false);
  assert.equal(verifyMailflareSignature(raw, good.slice(1), SECRET), false);
  assert.equal(verifyMailflareSignature(raw, null, SECRET), false);
  assert.equal(verifyMailflareSignature(raw, good, ""), false);
});

test("Mailflare rows map to the CRM mail table and skip spam and drafts", () => {
  const stored = mailflareRowToStored({
    id: "msg_1",
    direction: "inbound",
    fromAddr: '"Jane Client" <Jane@Example.net>',
    toAddr: "info@example.com, Ops <ops@example.com>",
    subject: "Window film quote",
    textBody: "Hi,\n\nhow much?",
    threadId: "thr_9",
    read: false,
    status: "received",
    createdAt: 1_798_000_000,
  });
  assert.ok(stored);
  assert.equal(stored.gmail_message_id, "mf_msg_1");
  assert.equal(stored.gmail_thread_id, "mf_thr_9");
  assert.equal(stored.sender_email, "jane@example.net");
  assert.equal(stored.sender_name, "Jane Client");
  assert.deepEqual(stored.recipient_emails, ["info@example.com", "ops@example.com"]);
  assert.equal(stored.snippet, "Hi, how much?");
  assert.equal(stored.is_unread, true);
  assert.deepEqual(stored.label_ids, ["INBOX", "UNREAD"]);
  assert.equal(stored.sent_at.getTime(), 1_798_000_000_000);
  assert.equal(mailflareRowToStored({ id: "msg_2", status: "spam" }), null);
  assert.equal(mailflareRowToStored({ id: "msg_3", status: "draft" }), null);
  assert.equal(mailflareRowToStored({ id: "" }), null);
  const sent = mailflareRowToStored({ id: "msg_4", direction: "outbound", toAddr: "a@b.co", createdAt: "2026-12-28T10:00:00Z" });
  assert.equal(sent?.is_unread, false);
  assert.deepEqual(sent?.label_ids, ["SENT"]);
  assert.equal(sent?.gmail_thread_id, "mf_msg_4");
});

test("local label changes mirror Gmail's add and remove", () => {
  assert.deepEqual(applyLocalLabelChange(["INBOX", "UNREAD"], { removeLabelIds: ["UNREAD"] }), ["INBOX"]);
  assert.deepEqual(applyLocalLabelChange(["INBOX"], { addLabelIds: ["STARRED"] }), ["INBOX", "STARRED"]);
  assert.deepEqual(applyLocalLabelChange(["INBOX", "Label_1"], { addLabelIds: ["Label_1"] }), ["INBOX", "Label_1"]);
});
