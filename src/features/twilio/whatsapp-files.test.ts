import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { prisma } from "@/lib/db";

import { sentWithClientRef, twilioInboundMedia, twilioMessageMediaList } from "./service";

test("inbound WhatsApp media keeps only Twilio URLs and their types", () => {
  const media = twilioInboundMedia({
    NumMedia: "3",
    MediaUrl0: "https://api.twilio.com/2010-04-01/Accounts/AC1/Messages/MM1/Media/ME1",
    MediaContentType0: "image/jpeg",
    MediaUrl1: "https://evil.example.com/x.jpg",
    MediaContentType1: "image/jpeg",
    MediaUrl2: "https://api.twilio.com/2010-04-01/Accounts/AC1/Messages/MM1/Media/ME3",
    MediaContentType2: "application/pdf",
  });
  assert.deepEqual(media.map((item) => item.contentType), ["image/jpeg", "application/pdf"]);
  assert.equal(twilioInboundMedia({ NumMedia: "0" }).length, 0);
});

test("stored media is exposed without Twilio URLs: inbound via the proxy index, outbound via the storage key", () => {
  const list = twilioMessageMediaList({ media: [{ url: "https://api.twilio.com/x", contentType: "image/png" }, { key: "whatsapp/2026/a.pdf", contentType: "application/pdf" }] });
  assert.deepEqual(list, [{ index: 0, contentType: "image/png" }, { index: 1, contentType: "application/pdf", key: "whatsapp/2026/a.pdf" }]);
  const service = readFileSync("src/features/twilio/service.ts", "utf8");
  assert.match(service, /\/api\/v1\/integrations\/twilio\/media\?sid=/);
  assert.match(service, /form\.append\("MediaUrl", spaces\s*\? presignUrl\(/);
  const route = readFileSync("app/api/v1/integrations/twilio/media/route.ts", "utf8");
  assert.match(route, /requireRequestSession/);
  assert.match(route, /fetchTwilioMessageMedia\(sid, index\)/);
});

test("the CRM shows photos inline and sends files from both WhatsApp windows", () => {
  const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(legacy, /function messageMediaHtml\(message, light = false\)/);
  assert.match(legacy, /\$\{messageMediaHtml\(x, !incoming\)\}/);
  assert.match(legacy, /\$\{messageMediaHtml\(x, mine\)\}/);
  for (const prefix of ["client-conversation", "whatsapp-phone-thread"]) assert.ok(legacy.includes(`<div id="${prefix}-files" class="chat-files hidden"></div>`), prefix);
  assert.equal(legacy.match(/\$\{[^{}]*\? chatFilesButtonsHtml\(\) : ''\}/g)?.length, 2);
  // Both send functions hand over to the tray when files wait in it.
  assert.equal(legacy.match(/if \(chatTray\?\.items\.length\) return chatFilesSend\(\);/g)?.length, 2);
  assert.match(legacy, /crmUploadMedia\(item\.file, 'whatsapp'\)/);
  assert.match(legacy, /channel: 'whatsapp', orderId: place\.orderId, clientId: place\.clientId, media, clientRef \}/);
});

// Owner, 2026-12-28: from the computer a photo could not be picked. Files are also dragged in and pasted.
test("files are dragged into the dialog, pasted or picked, and wait there until «Отправить»", () => {
  const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  for (const event of ["dragenter", "dragover", "drop", "paste"]) assert.match(legacy, new RegExp(`document\\.addEventListener\\('${event}', chat`), event);
  // The photo button asks for photos and videos only: with a PDF in the same filter a Mac can grey out its photo library.
  assert.match(legacy, /accept="image\/\*,video\/\*" multiple class="hidden" data-chat-pick="photo" onchange="chatFilesPick\(this\)"/);
  assert.match(legacy, /<input type="file" multiple class="hidden" data-chat-pick="file" onchange="chatFilesPick\(this\)">/);
  assert.match(legacy, /root\.innerHTML = html;\s*chatFilesDraw\(\);/);
  // Twilio's WhatsApp limits: 5 MB for a photo, 16 MB for a video or a PDF.
  assert.match(legacy, /const CHAT_PHOTO_MAX = 5 \* 1024 \* 1024;/);
  assert.match(legacy, /const CHAT_FILE_MAX = 16 \* 1024 \* 1024;/);
});

// The server sent the file, but its answer was lost: «Отправить» again must not send it to the client twice.
test("a second try with the same client_ref finds the message that already went", async () => {
  let where: any = null;
  const messages = prisma.twilioMessage as any;
  const original = messages.findFirst;
  try {
    messages.findFirst = async (args: any) => {
      where = args.where;
      return args.where.raw_payload.equals === "crm/whatsapp/2026-12/a.pdf" ? { message_sid: "SM1", status: "delivered", body: "", to_number: args.where.to_number } : null;
    };
    const now = new Date("2026-12-28T20:00:00Z");
    assert.deepEqual(await sentWithClientRef("(310) 555-0142", "crm/whatsapp/2026-12/a.pdf", now), { sid: "SM1", status: "delivered", to: "+13105550142", body: "", already_sent: true });
    assert.equal(where.direction, "out");
    assert.equal(where.to_number, "+13105550142");
    assert.deepEqual(where.raw_payload, { path: ["client_ref"], equals: "crm/whatsapp/2026-12/a.pdf" });
    assert.deepEqual([...where.status.notIn].sort(), ["failed", "undelivered"], "a message Twilio did not deliver may go again");
    assert.equal(await sentWithClientRef("(310) 555-0142", "another", now), null);
  } finally {
    messages.findFirst = original;
  }
  const route = readFileSync("app/api/v1/integrations/twilio/messages/route.ts", "utf8");
  assert.ok(route.indexOf("await sentWithClientRef(") < route.indexOf("await holdForClientHours("), "checked before the client-hours queue");
  assert.match(route, /rawPayload: \{ client_ref: clientRef \}/);
});
