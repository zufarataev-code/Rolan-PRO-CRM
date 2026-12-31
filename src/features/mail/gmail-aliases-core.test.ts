import assert from "node:assert/strict";
import test from "node:test";

import {
  gmailAliasMailboxes,
  gmailAliasReadFilter,
  gmailRowMailbox,
  gmailRowVisible,
  parseGmailAliases,
} from "@/features/mail/gmail-aliases-core";
import { sendingMailbox } from "@/features/mail/mailflare-core";

const ALIASES = JSON.stringify([
  { address: "Daniel@rolan-pro.com", user_id: "u-daniel", label: "Данил" },
  { address: "michael@rolan-pro.com", user_id: "u-misha", label: "Майкл" },
  { address: "info@rolan-pro.com", user_id: "u-x" },
  { address: "broken", user_id: "u-y" },
  { address: "second@rolan-pro.com", user_id: "u-daniel" },
]);
const env = { CRM_GMAIL_ALIASES: ALIASES };
const owner = { userId: "u-owner", isOwner: true };
const daniel = { userId: "u-daniel", isOwner: false };
const misha = { userId: "u-misha", isOwner: false };

function row(sender: string | null, to: string[], cc: string[] = []) {
  return { sender_email: sender, recipient_emails: to, cc_emails: cc };
}

test("aliases: broken, duplicate and shared entries are skipped; nothing set keeps one Gmail box", () => {
  assert.deepEqual(parseGmailAliases(ALIASES, "info@rolan-pro.com").map(box => box.address), ["daniel@rolan-pro.com", "michael@rolan-pro.com"]);
  assert.equal(gmailAliasMailboxes({}), null);
  assert.equal(gmailAliasMailboxes({ CRM_GMAIL_ALIASES: "not json" }), null);
  const boxes = gmailAliasMailboxes(env)!;
  assert.equal(boxes[0].address, "info@rolan-pro.com");
  assert.equal(boxes[0].shared, true);
});

test("aliases: a letter to or from an alias is that manager's; the rest is shared info@", () => {
  const boxes = gmailAliasMailboxes(env)!;
  assert.equal(gmailRowMailbox(boxes, row("client@x.com", ["daniel@rolan-pro.com"])), "daniel@rolan-pro.com");
  assert.equal(gmailRowMailbox(boxes, row("michael@rolan-pro.com", ["client@x.com"])), "michael@rolan-pro.com");
  assert.equal(gmailRowMailbox(boxes, row("client@x.com", ["info@rolan-pro.com"], ["michael@rolan-pro.com"])), "michael@rolan-pro.com");
  assert.equal(gmailRowMailbox(boxes, row("lead@site.com", ["info@rolan-pro.com"])), "info@rolan-pro.com");
});

test("aliases: a manager sees shared info@ and their own letters, never only the other manager's", () => {
  const boxes = gmailAliasMailboxes(env)!;
  const toDaniel = row("client@x.com", ["daniel@rolan-pro.com"]);
  const shared = row("lead@site.com", ["info@rolan-pro.com"]);
  const both = row("client@x.com", ["daniel@rolan-pro.com"], ["michael@rolan-pro.com"]);
  assert.equal(gmailRowVisible(boxes, daniel, toDaniel), true);
  assert.equal(gmailRowVisible(boxes, misha, toDaniel), false);
  assert.equal(gmailRowVisible(boxes, misha, shared), true);
  assert.equal(gmailRowVisible(boxes, misha, both), true);
  assert.equal(gmailRowVisible(boxes, owner, toDaniel), true);
});

test("aliases: database filter matches the same rule", () => {
  const boxes = gmailAliasMailboxes(env)!;
  assert.deepEqual(gmailAliasReadFilter(boxes, owner), {});
  const manager = gmailAliasReadFilter(boxes, misha) as { OR: unknown[] };
  assert.equal(manager.OR.length, 2);
  assert.deepEqual(JSON.stringify(manager.OR[0]).includes("michael@rolan-pro.com"), true);
  assert.deepEqual(JSON.stringify(manager.OR[1]).includes("daniel@rolan-pro.com"), true);
  // Another manager's box asked for by name gives nothing, not an error.
  assert.deepEqual(gmailAliasReadFilter(boxes, misha, "daniel@rolan-pro.com"), { gmail_message_id: { equals: "__no_mailbox__" } });
  const ownerShared = gmailAliasReadFilter(boxes, owner, "info@rolan-pro.com") as { OR: Array<{ NOT?: unknown }> };
  assert.ok(ownerShared.OR[0].NOT);
});

test("aliases: a manager writes from their own alias by default and may not use the other's", () => {
  const boxes = gmailAliasMailboxes(env)!;
  assert.equal(sendingMailbox({ mailboxes: boxes }, misha)?.address, "michael@rolan-pro.com");
  assert.equal(sendingMailbox({ mailboxes: boxes }, misha, "info@rolan-pro.com")?.address, "info@rolan-pro.com");
  assert.equal(sendingMailbox({ mailboxes: boxes }, misha, "daniel@rolan-pro.com"), null);
  assert.equal(sendingMailbox({ mailboxes: boxes }, owner)?.address, "info@rolan-pro.com");
  assert.equal(sendingMailbox({ mailboxes: boxes }, null)?.address, "info@rolan-pro.com");
});

test("aliases: a letter to both managers is in each one's own box", () => {
  const boxes = gmailAliasMailboxes(env)!;
  const both = row("client@x.com", ["daniel@rolan-pro.com"], ["michael@rolan-pro.com"]);
  assert.equal(gmailRowMailbox(boxes, both, daniel), "daniel@rolan-pro.com");
  assert.equal(gmailRowMailbox(boxes, both, misha), "michael@rolan-pro.com");
  // The owner keeps the plain rule: the first alias the letter names.
  assert.equal(gmailRowMailbox(boxes, both, owner), "daniel@rolan-pro.com");
  // A letter only to the other manager is never put in this manager's box.
  assert.equal(gmailRowMailbox(boxes, row("client@x.com", ["daniel@rolan-pro.com"]), misha), "daniel@rolan-pro.com");
});

test("aliases: a box set up with the team card id (u_m1) is that manager's own", () => {
  const cardEnv = { CRM_GMAIL_ALIASES: JSON.stringify([{ address: "danil@rolan-pro.com", user_id: "u_m1", label: "Данил" }]) };
  const boxes = gmailAliasMailboxes(cardEnv)!;
  const danil = { userId: "9b1c-uuid", isOwner: false, ids: ["9b1c-uuid", "u_m1"] };
  const other = { userId: "77aa-uuid", isOwner: false, ids: ["77aa-uuid", "u_srv_77aa"] };
  assert.equal(sendingMailbox({ mailboxes: boxes }, danil)?.address, "danil@rolan-pro.com");
  assert.equal(sendingMailbox({ mailboxes: boxes }, other)?.address, "info@rolan-pro.com");
  assert.equal(gmailRowVisible(boxes, danil, row("client@x.com", ["danil@rolan-pro.com"])), true);
  assert.equal(gmailRowVisible(boxes, other, row("client@x.com", ["danil@rolan-pro.com"])), false);
});
