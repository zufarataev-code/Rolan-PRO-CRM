import assert from "node:assert/strict";
import test from "node:test";
import { AGENTIC_MAIL_URL, canAccessOwnerWorkspace, mailFolder, readAgenticMail } from "./service";

test("only the real owner sees the mail and document workspaces", () => {
  assert.equal(canAccessOwnerWorkspace(["OWNER"], null), true);
  assert.equal(canAccessOwnerWorkspace(["OWNER"], { preview: true }), false);
  assert.equal(canAccessOwnerWorkspace(["MANAGER"], null), false);
  assert.equal(mailFolder("https://invalid.example"), "inbox");
});

test("credentials stay server-side, redirects fail closed and unknown response is not an empty inbox", async () => {
  const oldId = process.env.AGENTIC_MAIL_ACCESS_CLIENT_ID;
  const oldSecret = process.env.AGENTIC_MAIL_ACCESS_CLIENT_SECRET;
  try {
    delete process.env.AGENTIC_MAIL_ACCESS_CLIENT_ID;
    delete process.env.AGENTIC_MAIL_ACCESS_CLIENT_SECRET;
    const mustNotFetch: typeof fetch = async () => { assert.fail("unconfigured mailbox must not call the Worker"); };
    assert.deepEqual(await readAgenticMail("inbox", undefined, mustNotFetch), { status: "unconfigured" });
    process.env.AGENTIC_MAIL_ACCESS_CLIENT_ID = "fixture-id";
    process.env.AGENTIC_MAIL_ACCESS_CLIENT_SECRET = "fixture-secret";
    const fake: typeof fetch = async (url, options) => {
      assert.equal(String(url), AGENTIC_MAIL_URL + "?folder=archive");
      assert.equal(options?.redirect, "error");
      assert.equal(options?.cache, "no-store");
      assert.equal(new Headers(options?.headers).get("CF-Access-Client-Secret"), "fixture-secret");
      return Response.json({ unexpected: true });
    };
    assert.deepEqual(await readAgenticMail("archive", undefined, fake), { status: "unavailable" });
    const read: typeof fetch = async () => Response.json({ messages: [{ id: "x", subject: "test", sender: "fixture", date: "2026-12-01", read: true, raw_headers: "omit" }] });
    assert.deepEqual(await readAgenticMail("inbox", undefined, read), {
      status: "list", messages: [{ id: "x", subject: "test", sender: "fixture", date: "2026-12-01", read: true }],
    });
  } finally {
    if (oldId === undefined) delete process.env.AGENTIC_MAIL_ACCESS_CLIENT_ID;
    else process.env.AGENTIC_MAIL_ACCESS_CLIENT_ID = oldId;
    if (oldSecret === undefined) delete process.env.AGENTIC_MAIL_ACCESS_CLIENT_SECRET;
    else process.env.AGENTIC_MAIL_ACCESS_CLIENT_SECRET = oldSecret;
  }
});
