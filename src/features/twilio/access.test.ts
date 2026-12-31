import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { CLIENT_MESSAGE_READER_ROLES } from "@/features/twilio/access";

// Owner, 2026-12-11: installers no longer read the history of client SMS and WhatsApp.
test("only the owner, managers and measurers read client messages", () => {
  assert.deepEqual([...CLIENT_MESSAGE_READER_ROLES].sort(), ["CONSULTANT", "MANAGER", "OWNER"]);
});

test("message history and files are role-checked, sending stays open to staff", () => {
  const messages = readFileSync("app/api/v1/integrations/twilio/messages/route.ts", "utf8");
  const get = messages.slice(messages.indexOf("export async function GET"), messages.indexOf("export async function POST"));
  assert.match(get, /requireRequestSession\(request, CLIENT_MESSAGE_READER_ROLES\)/);
  const post = messages.slice(messages.indexOf("export async function POST"));
  assert.doesNotMatch(post, /CLIENT_MESSAGE_READER_ROLES/, "installers still send staff status SMS");
  const media = readFileSync("app/api/v1/integrations/twilio/media/route.ts", "utf8");
  assert.match(media, /requireRequestSession\(request, CLIENT_MESSAGE_READER_ROLES\)/);
});
