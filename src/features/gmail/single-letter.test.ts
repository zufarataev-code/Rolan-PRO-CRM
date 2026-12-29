import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { canViewMailRow } from "@/features/mail/mailflare";
import { mailProviderFromEnv } from "@/features/mail/mailflare-core";

// «Открыть письмо» loads one letter by its id. It must show no more than the list does.
const config = mailProviderFromEnv({
  CRM_MAIL_PROVIDER: "mailflare", CRM_MAILFLARE_URL: "https://mail.example.test", CRM_MAILFLARE_API_KEY: "made-up", CRM_MAILFLARE_MAILBOX_ID: "box-shared",
  CRM_MAILFLARE_FROM: "info@company.test", CRM_MAILFLARE_WEBHOOK_SECRET: "x".repeat(32),
  CRM_MAILFLARE_MAILBOXES: JSON.stringify([{ id: "box-a", address: "a@company.test", user_id: "ua" }, { id: "box-b", address: "b@company.test", user_id: "ub" }]),
}).mailflare!;
const row = (mailbox: string) => ({ gmail_message_id: "mf_1", raw_headers: { provider: "mailflare", mailbox } });

test("a manager opens letters of the shared box and their own, not a colleague's", () => {
  const manager = { userId: "ua", isOwner: false };
  assert.equal(canViewMailRow(config, manager, row("info@company.test")), true);
  assert.equal(canViewMailRow(config, manager, row("a@company.test")), true);
  assert.equal(canViewMailRow(config, manager, row("b@company.test")), false);
  assert.equal(canViewMailRow(config, { userId: "uo", isOwner: true }, row("b@company.test")), true);
});

test("the single letter goes through the mailbox access and through the private-mail filter", () => {
  const route = readFileSync("app/api/v1/integrations/gmail/messages/route.ts", "utf8");
  assert.match(route, /allowed && \(!mailflare \|\| canViewMailRow\(mailflare, mailViewerOf\(auth\.session\), loaded\)\) \? loaded : null/);
  assert.match(route, /const allowed = loaded && \(isOwner \|\| !hiddenFromManagers\(loaded\.sender_email\)\)/, "the parcel service's letters are the owner's");
  assert.match(route, /messageId \? \(single \? \[single\] : \[\]\)/);
  const service = readFileSync("src/features/gmail/service.ts", "utf8");
  const load = service.slice(service.indexOf("export async function loadPrimaryGmailMessage"));
  assert.match(load.slice(0, 1200), /return await storeMessage\(/, "a letter fetched by id is stored, and storeMessage drops password-reset mail");
});
