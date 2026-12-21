import assert from "node:assert/strict";
import { test } from "node:test";
import { mailflareDriveUrl, mailflareOrigin, readMailflareInbox } from "./service";

const env = {
  NODE_ENV: "test",
  CRM_MAILFLARE_ENABLED: "1",
  CRM_MAILFLARE_URL: "https://mail.example.test",
  CRM_MAILFLARE_MAILBOX_ID: "mbx_pilot",
  CRM_MAILFLARE_READ_KEY: "fake-read-only-key",
  CRM_MAILFLARE_PROJECT_FOLDERS: '{"project_123":"drv_private"}',
};

test("the pilot is disabled by default and forbids insecure or ambiguous URLs", async () => {
  assert.equal(mailflareOrigin({ ...env, CRM_MAILFLARE_ENABLED: "0" }), null);
  for (const url of ["https://name:pass@mail.example.test", "http://mail.example.test", "https://mail.example.test/prefix", "https://mail.example.test?next=test"]) {
    assert.equal(mailflareOrigin({ ...env, CRM_MAILFLARE_URL: url }), null);
  }
  const local = { ...env, CRM_MAILFLARE_URL: "http://127.0.0.1:3840" };
  assert.equal(mailflareOrigin(local), local.CRM_MAILFLARE_URL);
  assert.equal(mailflareOrigin({ ...local, NODE_ENV: "production" }), null);
  assert.deepEqual(await readMailflareInbox("", { ...env, CRM_MAILFLARE_READ_KEY: "" }, async () => {
    assert.fail("unconfigured pilot must never call Mailflare");
  }), { status: "not-configured" });
});

test("opens only the mapped private Drive folder on the configured origin", () => {
  assert.equal(mailflareDriveUrl("project_123", env), "https://mail.example.test/drive?folder=drv_private");
  for (const id of ["missing", "__proto__", "../project_123"]) assert.equal(mailflareDriveUrl(id, env), null);
  for (const mapping of ['[]', '{', '{"project_123":"https://share.example.test/token"}']) {
    assert.equal(mailflareDriveUrl("project_123", { ...env, CRM_MAILFLARE_PROJECT_FOLDERS: mapping }), null);
  }
});

test("uses Mailflare v0.6.4's GET contract and returns only preview fields", async () => {
  const result = await readMailflareInbox("subject:test&mailboxId=wrong", env, async (input, options) => {
    const url = new URL(String(input));
    assert.equal(url.origin, env.CRM_MAILFLARE_URL);
    assert.equal(url.pathname, "/api/v1/messages");
    assert.deepEqual(Object.fromEntries(url.searchParams), { mailboxId: "mbx_pilot", direction: "inbound", limit: "30", q: "subject:test&mailboxId=wrong" });
    assert.equal(options?.method, "GET");
    assert.equal(options?.redirect, "error");
    assert.equal(options?.cache, "no-store");
    assert.equal(new Headers(options?.headers).get("Authorization"), "Bearer fake-read-only-key");
    return Response.json({ messages: [{
      id: "msg1", mailboxId: "mbx_pilot", direction: "inbound", fromAddr: "test@example.test",
      subject: "Hello", createdAt: "2026-01-01T00:00:00.000Z", htmlBody: "<img src='https://tracking.test'>",
      rawR2Key: "message-private",
    }] });
  });
  assert.deepEqual(result, { status: "ok", messages: [{ id: "msg1", subject: "Hello", from: "test@example.test", createdAt: "2026-01-01T00:00:00.000Z" }] });
});

test("does not confuse an empty mailbox with provider errors or a different mailbox", async () => {
  for (const response of [
    Response.json({ messages: [{ id: "msg1", mailboxId: "mbx_wrong", direction: "inbound" }] }),
    Response.json({ messages: [{ id: "msg1", mailboxId: "mbx_pilot", direction: "outbound" }] }),
    Response.json({ error: "do not show this" }, { status: 401 }),
    Response.redirect("https://another.example.test/login"),
    new Response("<html>upstream login</html>"),
  ]) {
    assert.deepEqual(await readMailflareInbox("", env, async () => response), { status: "unavailable" });
  }
  assert.deepEqual(await readMailflareInbox("", env, async () => Response.json({ messages: [] })), { status: "ok", messages: [] });
});
