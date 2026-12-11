import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { buildRawGmailMessage, isPrivateCrmMail, PASSWORD_RESET_SUBJECT, PRIVATE_MAIL_HEADER } from "@/features/gmail/service";

// Owner, 2026-12-11: a password-reset link sent through the shared mailbox must not be readable in «Почта».
test("a private mail carries the private header", () => {
  const raw = Buffer.from(
    buildRawGmailMessage({ from: "info@example.com", to: "a@example.com", subject: "s", body: "b", privateKind: "password-reset" }),
    "base64url",
  ).toString("utf8");
  assert.match(raw, new RegExp(`\\r\\n${PRIVATE_MAIL_HEADER}: password-reset\\r\\n`));
  const plain = Buffer.from(buildRawGmailMessage({ from: "info@example.com", to: "a@example.com", subject: "s", body: "b" }), "base64url").toString("utf8");
  assert.doesNotMatch(plain, new RegExp(PRIVATE_MAIL_HEADER));
});

test("the CRM recognises private mail, including reset mail sent before the mark", () => {
  assert.equal(isPrivateCrmMail([{ name: PRIVATE_MAIL_HEADER, value: "password-reset" }]), true);
  assert.equal(isPrivateCrmMail([{ name: "Subject", value: PASSWORD_RESET_SUBJECT }]), true);
  assert.equal(isPrivateCrmMail([{ name: "Subject", value: "New lead — Rolan Pro" }]), false);
  assert.equal(isPrivateCrmMail(undefined), false);
});

test("password recovery sends through the private path, and private mail is never stored", () => {
  const recovery = readFileSync("src/features/auth/password-recovery.ts", "utf8");
  assert.match(recovery, /sendPrivatePrimaryGmail\(/);
  assert.doesNotMatch(recovery, /sendPrimaryGmail\(/);
  const service = readFileSync("src/features/gmail/service.ts", "utf8");
  const store = service.slice(service.indexOf("async function storeMessage"));
  assert.match(store.slice(0, 1500), /isPrivateCrmMail\(/);
});
