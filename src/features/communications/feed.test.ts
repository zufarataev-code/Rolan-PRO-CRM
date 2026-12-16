import assert from "node:assert/strict";
import { test } from "node:test";
import { conversations, gmailFeed, mergeFeed, twilioFeed, type GmailRow, type TwilioRow } from "./feed";

const mail = (overrides: Partial<GmailRow> = {}): GmailRow => ({
  id: "same", thread_id: "t1", direction: "inbound", sender_name: "Example", sender_email: "example@example.test",
  recipient_emails: ["office@example.test"], subject: "Measurement", snippet: "hello", body: "early detail",
  sent_at: "2026-12-15T10:00:00Z", is_unread: true, label_ids: ["INBOX"], legacy_order_id: "order1",
  attachments: [{ attachment_id: "a/b", name: "sample.pdf" }], ...overrides,
});
const chat = (overrides: Partial<TwilioRow> = {}): TwilioRow => ({
  id: "same", at: "2026-12-15T12:00:00Z", orderId: null, channel: "sms", direction: "in",
  status: "received", body: "hi", media: [], meta: { from: "+15550100000", to: "+15550100001" }, ...overrides,
});

test("provider identities are namespaced, deduplication does not drop another channel, newest first", () => {
  const feed = mergeFeed(gmailFeed([mail(), mail()]), twilioFeed([chat()]));
  assert.deepEqual(feed.map(m => m.id), ["twilio:same", "gmail:same"]);
});
test("mail uses source thread and preserves linked order and attachment; drafts, spam and trash stay in Gmail", () => {
  const feed = gmailFeed([mail(), mail({ id: "spam", label_ids: ["SPAM"] }), mail({ id: "draft", label_ids: ["DRAFT"] }), mail({ id: "trash", label_ids: ["TRASH"] })]);
  assert.equal(feed.length, 1);
  assert.equal(feed[0].threadId, "gmail:t1");
  assert.equal(feed[0].orderId, "order1");
  assert.equal(feed[0].attachments[0].href, "/api/v1/integrations/gmail/messages/same/attachments/a%2Fb");
});
test("SMS and WhatsApp are separate conversations even when phone matches; outgoing and incoming join", () => {
  const feed = mergeFeed(twilioFeed([
    chat(), chat({ id: "2", direction: "out", meta: { from: "+15550100001", to: "5550100000" } }),
    chat({ id: "3", channel: "whatsapp", meta: { from: "whatsapp:+15550100000", to: "+15550100001" } }),
  ]));
  const groups = conversations(feed, "all", "");
  assert.equal(groups.length, 2);
  assert.equal(groups.find(g => g.latest.channel === "sms")?.messages.length, 2);
  assert.equal(groups.find(g => g.latest.channel === "whatsapp")?.messages.length, 1);
});
test("search considers older messages in a thread and does not discard them", () => {
  const feed = mergeFeed(gmailFeed([mail(), mail({ id: "reply", direction: "outbound", body: "latest", snippet: "latest", sent_at: "2026-12-15T11:00:00Z", is_unread: false, label_ids: ["SENT"] })]));
  const [group] = conversations(feed, "gmail", "early detail");
  assert.equal(group.messages.length, 2);
  assert.equal(group.latest.id, "gmail:reply");
  assert.equal(group.unread, 1);
});
test("Twilio only accepts same-origin authenticated media links and does not invent unread state", () => {
  const [message] = twilioFeed([chat({media: [
    {contentType: "image/png", url: "https://example.test/track"},
    {contentType: "image/png", url: "/api/v1/integrations/twilio/media?sid=SMx&i=0"},
  ]})]);
  assert.equal(message.attachments.length, 1);
  assert.equal(message.unread, null);
});
