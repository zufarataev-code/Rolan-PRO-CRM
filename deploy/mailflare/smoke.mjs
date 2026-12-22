// Disposable CI instance only. All credentials, addresses and contents are synthetic.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const origin = "http://127.0.0.1:3840";
assert.equal(process.env.MAILFLARE_CI_EPHEMERAL, "1");
const hostname = "mailflare-pilot.test";
const password = randomUUID();
const owner = `owner@${hostname}`;

async function call(path, { method = "GET", data, form, token, status = 200 } = {}) {
  const headers = { Origin: origin, Accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (data) headers["Content-Type"] = "application/json";
  const result = await fetch(origin + path, {
    method, headers, body: data ? JSON.stringify(data) : form, redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  const body = await result.json().catch(() => null);
  assert.equal(result.status, status, `${method} ${path.split("?")[0]} HTTP status`);
  return body;
}

const setup = await call("/api/setup/status");
assert.equal(setup.hasAdminAccount, false);
assert.equal(setup.hasPrimaryDomain, false);
assert.equal(setup.managesDns, false);
await call("/api/v1/messages", { status: 401 });
await call("/api/auth/register", { method: "POST", data: {
  username: "owner", domain: hostname, password, resetEmail: `reset@${hostname}`,
  enableSending: false, skipDns: true, replaceMxRecords: false,
}});
const { token } = await call("/api/auth/login", { method: "POST", data: { email: owner, password } });
assert.ok(token);
const { mailboxes } = await call("/api/mailboxes", { token });
const mailbox = mailboxes.find((box) => box.senderAddresses.includes(owner));
assert.ok(mailbox?.id && mailbox.domainId, "owner's test mailbox created");

const denied = await call("/api/mailboxes", { token, method: "POST", status: 403, data: {
  domainId: mailbox.domainId, type: "shared", localPart: "info", displayName: "Team inbox",
}});
assert.match(denied.error, /Team license/);
await call("/api/accounts", { token, method: "POST", status: 403, data: {
  domainId: mailbox.domainId, useAllDomains: false, username: "employee", role: "user", password: randomUUID(),
}});
console.log("Verified team mailbox and employee account require licensed setup.");

const folder = await call("/api/drive/items", { method: "POST", token, data: { name: "Synthetic project documents" } });
assert.ok(folder.item.id);
const drive = `/api/drive/items?parent=${encodeURIComponent(folder.item.id)}`;
const privateFolder = await call(drive, { token });
assert.equal(privateFolder.role, "owner");
assert.deepEqual(privateFolder.items, []);
await call(drive, { status: 401 });
console.log("Verified owner can open a private Drive folder; anonymous requests are denied.");

const eml = [
  "From: customer@example.test", `To: ${owner}`, "Subject: Synthetic archive message",
  "Date: Tue, 8 Dec 2026 16:00:00 +0000", "Message-ID: <mailflare-ci-archive@example.test>",
  "MIME-Version: 1.0", 'Content-Type: multipart/mixed; boundary="mailflare-ci"',
  "", "--mailflare-ci", "Content-Type: text/plain", "", "Synthetic body.", "--mailflare-ci",
  'Content-Type: text/plain; name="sample.txt"', 'Content-Disposition: attachment; filename="sample.txt"',
  "", "Synthetic attachment.", "--mailflare-ci--", "",
].join("\r\n");
const form = new FormData();
form.set("mailboxId", mailbox.id);
form.set("destination", "system:inbox");
form.append("files", new Blob([eml], { type: "message/rfc822" }), "synthetic.eml");
await call("/api/import/messages", { method: "POST", token, form });
const { stepUpToken } = await call("/api/auth/step-up", { method: "POST", token, data: { action: "api_key.create", password } });
const { key } = await call("/api/api-keys", { method: "POST", token, data: { name: "Synthetic test only", scopes: ["read"], mailboxIds: [mailbox.id], stepUpToken } });
assert.ok(key);
const preview = await call(`/api/v1/messages?mailboxId=${encodeURIComponent(mailbox.id)}&direction=inbound&limit=30`, { token: key });
assert.equal(preview.messages.length, 1);
assert.equal(preview.messages[0].subject, "Synthetic archive message");
assert.equal(preview.messages[0].mailboxId, mailbox.id);
await call(drive, { token: key, status: 401 });
console.log("Verified synthetic mail import and scoped preview; the mail key cannot open Drive.");
