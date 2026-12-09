import assert from "node:assert/strict";
import test from "node:test";

import { encryptGmailToken } from "@/features/gmail/crypto";
import { cleanGmailLabelName, parseGmailMessageMutation, providerLabelChange, userGmailLabels } from "@/features/gmail/labels";
import { createPrimaryGmailLabel, listPrimaryGmailLabels, updatePrimaryGmailMessage } from "@/features/gmail/service";
import { prisma } from "@/lib/db";

test("mailbox decodes only valid changes and preserves the existing read request", () => {
  assert.deepEqual(parseGmailMessageMutation({}), { action: "read" });
  assert.deepEqual(parseGmailMessageMutation({ action: "star", starred: false }), { action: "star", starred: false });
  assert.deepEqual(parseGmailMessageMutation({ action: "label", label_id: "Label_42", add: true }),
    { action: "label", labelId: "Label_42", add: true });
  for (const input of [null, ["STARRED"], { label_id: "Label_42" }, { action: "star", starred: "true" },
    { action: "label", label_id: "TRASH", add: true }, { action: "label", label_id: "Label_42/../send", add: true },
    { action: "read", user: "untrusted" }]) {
    assert.equal(parseGmailMessageMutation(input), null);
  }
});

test("provider payloads change only the targeted read, star, or custom label", () => {
  assert.deepEqual(providerLabelChange({ action: "read" }), { removeLabelIds: ["UNREAD"] });
  assert.deepEqual(providerLabelChange({ action: "star", starred: true }), { addLabelIds: ["STARRED"] });
  assert.deepEqual(providerLabelChange({ action: "star", starred: false }), { removeLabelIds: ["STARRED"] });
  assert.deepEqual(providerLabelChange({ action: "label", labelId: "Label_42", add: false }), { removeLabelIds: ["Label_42"] });
});

test("label catalog exposes only Gmail user labels, sorted and deduplicated", () => {
  assert.deepEqual(userGmailLabels([
    { id: "STARRED", name: "STARRED", type: "system" },
    { id: "Label_2", name: "Suppliers / Orders", type: "user" },
    { id: "Label_1", name: "A", type: "user" },
    { id: "Label_1", name: "A", type: "user" },
    { id: "Label_3", name: "Fake", type: "system" },
  ]), [{ id: "Label_1", name: "A" }, { id: "Label_2", name: "Suppliers / Orders" }]);
  assert.equal(cleanGmailLabelName(" Клиенты / Заказы "), "Клиенты / Заказы");
  assert.equal(cleanGmailLabelName(" "), null);
  assert.equal(cleanGmailLabelName("name\ncontrol"), null);
  assert.equal(cleanGmailLabelName("x".repeat(226)), null);
});

test("Gmail catalog, creation and star/label updates use provider outcomes and the connected mailbox only", async (t) => {
  const previous = process.env.GMAIL_TOKEN_ENCRYPTION_KEY;
  process.env.GMAIL_TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 17).toString("base64");
  t.after(() => {
    if (previous === undefined) delete process.env.GMAIL_TOKEN_ENCRYPTION_KEY;
    else process.env.GMAIL_TOKEN_ENCRYPTION_KEY = previous;
  });

  const originalConnection = prisma.gmailConnection;
  const originalMessage = prisma.gmailMessage;
  let activeMessageMailbox = "mailbox-test";
  const writes: unknown[] = [];
  Object.defineProperty(prisma, "gmailConnection", { configurable: true, value: {
    findUnique: async () => ({
      is_active: true, gmail_connection_id: "mailbox-test", token_expires_at: new Date(Date.now() + 3600_000),
      access_token_encrypted: encryptGmailToken("test-not-a-real-token"),
    }),
  } });
  Object.defineProperty(prisma, "gmailMessage", { configurable: true, value: {
    findUnique: async () => ({ gmail_connection_id: activeMessageMailbox }),
    update: async (args: unknown) => { writes.push(args); return args; },
  } });
  t.after(() => {
    Object.defineProperty(prisma, "gmailConnection", { configurable: true, value: originalConnection });
    Object.defineProperty(prisma, "gmailMessage", { configurable: true, value: originalMessage });
  });

  const requests: Array<{ path: string; method: string; body: unknown }> = [];
  let providerLabels = ["INBOX", "UNREAD", "Label_11"];
  let providerFailure = false;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const path = url.split("/users/me")[1];
    const method = init.method || "GET";
    const body = typeof init.body === "string" ? JSON.parse(init.body) : null;
    requests.push({ path, method, body });
    if (path === "/labels" && method === "GET") return Response.json({ labels: [
      { id: "INBOX", name: "INBOX", type: "system" },
      { id: "Label_11", name: "Clients", type: "user" },
    ] });
    if (path === "/labels" && method === "POST") return Response.json({ id: "Label_72", name: body.name, type: "user" });
    if (path === "/messages/abc123/modify" && method === "POST") {
      if (providerFailure) return Response.json({ error: { message: "Provider unavailable" } }, { status: 503 });
      providerLabels = [...new Set([...providerLabels, ...(body.addLabelIds || [])])]
        .filter(id => !body.removeLabelIds?.includes(id));
      return Response.json({ id: "abc123", labelIds: providerLabels });
    }
    throw new Error("Unexpected Gmail request");
  });

  assert.deepEqual(await listPrimaryGmailLabels(), [{ id: "Label_11", name: "Clients" }]);
  assert.deepEqual(await createPrimaryGmailLabel(" Suppliers "), { id: "Label_72", name: "Suppliers" });
  await updatePrimaryGmailMessage("abc123", { action: "star", starred: true });
  await updatePrimaryGmailMessage("abc123", { action: "label", labelId: "Label_72", add: true });
  await updatePrimaryGmailMessage("abc123", { action: "label", labelId: "Label_11", add: false });
  await updatePrimaryGmailMessage("abc123", { action: "read" });
  assert.deepEqual(requests.map(r => [r.path, r.method, r.body]), [
    ["/labels", "GET", null],
    ["/labels", "POST", { name: "Suppliers", labelListVisibility: "labelShow", messageListVisibility: "show" }],
    ["/messages/abc123/modify", "POST", { addLabelIds: ["STARRED"] }],
    ["/messages/abc123/modify", "POST", { addLabelIds: ["Label_72"] }],
    ["/messages/abc123/modify", "POST", { removeLabelIds: ["Label_11"] }],
    ["/messages/abc123/modify", "POST", { removeLabelIds: ["UNREAD"] }],
  ]);
  assert.deepEqual(writes.at(-1), {
    where: { gmail_message_id: "abc123" },
    data: { is_unread: false, label_ids: { set: ["INBOX", "STARRED", "Label_72"] } },
  });
  providerFailure = true;
  await assert.rejects(updatePrimaryGmailMessage("abc123", { action: "star", starred: false }), /Provider unavailable/);
  assert.equal(writes.length, 4);
  activeMessageMailbox = "other-mailbox";
  const count = requests.length;
  await assert.rejects(updatePrimaryGmailMessage("abc123", { action: "star", starred: false }), /message was not found/i);
  assert.equal(requests.length, count);
});
