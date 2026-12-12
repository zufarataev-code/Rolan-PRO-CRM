import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Prisma } from "@prisma/client";
import { encryptGmailToken } from "../src/features/gmail/crypto";
import { importMetaLead } from "../src/features/integrations/meta-lead-ads";
import { META_SERVICE_SMS_TEXT, META_SERVICE_SMS_VERSION } from "../src/features/integrations/meta-service-sms";
import { handleLeadSmsReply, handleLeadMissedCall, sendLeadFirstTouch } from "../src/features/sales/lead-first-touch";
import { prisma as db } from "../src/lib/db";
import { assertServerUsesTestDatabase } from "./guard";

test("Meta disclaimer gates only SMS across import, retry, STOP and callback requests", async t => {
  await assertServerUsesTestDatabase(process.env.E2E_BASE_URL || "http://127.0.0.1:3000", db);
  const sender = "+12025550180", key = META_SERVICE_SMS_TEXT.toLowerCase().replaceAll(" ", "_"), now = new Date();
  const fixtureForms = { "200": { key, checked: "1", version: META_SERVICE_SMS_VERSION } } as const;
  const config = {
    TWILIO_ACCOUNT_SID: "ACfixture", TWILIO_AUTH_TOKEN: "fixture", TWILIO_MESSAGING_SERVICE_SID: "",
    TWILIO_FROM_NUMBER: sender, LEAD_WELCOME_SMS_ENABLED: "true", GMAIL_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
  };
  const before = Object.fromEntries(Object.keys(config).map(k => [k, process.env[k]]));
  const workspace = await db.legacyWorkspace.findUnique({ where: { workspace_id: "primary" } });
  const manager = await db.user.findFirstOrThrow({ where: { is_active: true } });
  const payload = { users: [{ id: manager.user_id, name: "Fixture manager", role: "manager" }], tasks: [],
    settings: { leadAutoReply: { enabled: true, smsEnabled: true, emailEnabled: true, taskEnabled: true } } };
  assert.equal(await db.gmailConnection.count({ where: { connection_key: "primary" } }), 0, "fixture needs an unconnected disposable mailbox");
  const imported: string[] = [], twilioSids: string[] = [];
  let gmailId: string | undefined;
  t.after(async () => {
    for (const [key, value] of Object.entries(before)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    await db.twilioMessage.deleteMany({ where: { message_sid: { in: twilioSids } } });
    if (gmailId) await db.gmailConnection.delete({ where: { gmail_connection_id: gmailId } });
    await db.notification.deleteMany({ where: { entity_type: "lead", entity_id: { in: imported } } });
    await db.activityLog.deleteMany({ where: { entity_type: "lead", entity_id: { in: imported } } });
    await db.lead.deleteMany({ where: { lead_id: { in: imported } } });
    if (workspace) await db.legacyWorkspace.update({ where: { workspace_id: "primary" }, data: { payload: workspace.payload as Prisma.InputJsonValue, revision: workspace.revision, updated_by: workspace.updated_by } });
    else await db.legacyWorkspace.deleteMany({ where: { workspace_id: "primary" } });
    await db.$disconnect();
  });
  Object.assign(process.env, config);
  await db.legacyWorkspace.upsert({ where: { workspace_id: "primary" }, create: { workspace_id: "primary", payload }, update: { payload } });
  const encrypted = encryptGmailToken("offline-fixture");
  gmailId = (await db.gmailConnection.create({ data: { email_address: "office@example.test", access_token_encrypted: encrypted,
    refresh_token_encrypted: encrypted, token_expires_at: new Date(now.getTime() + 86400000), connected_by: manager.user_id } })).gmail_connection_id;
  let formId = "200", phone = "", grant: unknown, graphReads = 0, rejectOptional = false;
  const emailIds: string[] = [], outgoing: string[] = [], unexpected: string[] = [];
  t.mock.method(globalThis, "fetch", async (raw: string | URL, init?: RequestInit) => {
    const url = new URL(raw);
    if (url.origin === "https://graph.facebook.com" && /^\/v26\.0\/\d+$/.test(url.pathname) && (!init?.method || init.method === "GET")) {
      graphReads++;
      const requested = url.searchParams.get("fields")!.includes("custom_disclaimer_responses");
      if (rejectOptional && requested) return Response.json({ error: { code: 100 } }, { status: 400 });
      return Response.json({ id: url.pathname.split("/").pop(), form_id: formId, created_time: now.toISOString(),
        field_data: [{ name: "full_name", values: ["Fixture Contact"] }, { name: "phone_number", values: [phone] },
          { name: "email", values: ["fixture@example.test"] }], ...(requested ? { custom_disclaimer_responses: grant } : {}) });
    }
    if (url.href === "https://api.twilio.com/2010-04-01/Accounts/ACfixture/Messages.json") {
      const to = new URLSearchParams(String(init?.body)).get("To")!;
      const sid = randomUUID();
      outgoing.push(to); twilioSids.push(sid);
      return Response.json({ sid, from: sender, to, status: "queued" });
    }
    if (url.href === "https://gmail.googleapis.com/gmail/v1/users/me/messages/send") {
      const id = randomUUID(); emailIds.push(id); return Response.json({ id });
    }
    if (url.origin === "https://gmail.googleapis.com" && emailIds.includes(url.pathname.split("/").pop()!)) {
      const id = url.pathname.split("/").pop(); return Response.json({ id, threadId: id, labelIds: ["SENT"] });
    }
    unexpected.push(url.origin + url.pathname);
    throw new Error("Unexpected external request in offline fixture");
  });
  const checked = { checkbox_key: key, is_checked: "1" }, blank = { checkbox_key: key, is_checked: "" };
  const otherBlank = { checkbox_key: "different_optional_checkbox", is_checked: "" };
  const cases = [
    { status: "accepted", rows: [otherBlank, checked] },
    { status: "unchecked", rows: [{ ...checked, is_checked: "0" }] },
    { status: "missing", rows: undefined },
    { status: "wrong key", rows: [{ ...checked, checkbox_key: "unrelated" }] },
    { status: "wrong type", rows: [{ ...checked, is_checked: true }] },
    { status: "old form", rows: [checked] },
    { status: "field denied", rows: [checked] },
    { status: "prior STOP", rows: [checked] },
    { status: "blank approved", rows: [blank, otherBlank] },
    { status: "duplicate approved", rows: [checked, blank] },
    { status: "malformed approved", rows: [{ checkbox_key: key, is_checked: {} }] },
  ];
  let acceptedLead = "", acceptedPhone = "";
  async function stop(number: string) {
    const sid = randomUUID(); twilioSids.push(sid);
    await db.twilioMessage.create({ data: { message_sid: sid, direction: "in", status: "received", from_number: number,
      to_number: sender, body: "STOP", raw_payload: { channel: "sms", optOutType: "STOP" } } });
  }
  for (const [i, { status, rows }] of cases.entries()) {
    formId = status === "old form" ? "201" : "200";
    phone = "+1202555" + String(100 + i).padStart(4, "0");
    grant = rows;
    rejectOptional = status === "field denied";
    if (status === "prior STOP") await stop(phone);
    const notification = { lead_id: String(now.getTime()) + String(i).padStart(3, "0"), page_id: "100", form_id: formId, ad_id: null };
    const [first, replay] = await Promise.all([importMetaLead(notification, "fixture", "fixture", fixtureForms), importMetaLead(notification, "fixture", "fixture", fixtureForms)]);
    assert.equal(first.lead_id, replay.lead_id);
    assert.notEqual(first.duplicate, replay.duplicate);
    imported.push(first.lead_id);
    const reads = graphReads;
    assert.equal((await importMetaLead(notification, "fixture", "fixture", fixtureForms)).duplicate, true);
    assert.equal(graphReads, reads);
    assert.equal(outgoing.filter(n => n === phone).length, status === "accepted" ? 1 : 0, status);
    assert.equal(emailIds.length, i + 1, status + " email");
    const history = await db.activityLog.findFirstOrThrow({ where: { entity_id: first.lead_id, action_key: "integration.meta_lead_ads.received" } });
    const receipt = JSON.parse(JSON.stringify(history.metadata));
    assert.equal(receipt.form_id, formId);
    assert.equal(receipt.leadgen_id, notification.lead_id);
    const parent = await db.lead.findUniqueOrThrow({ where: { lead_id: first.lead_id } });
    assert.equal(parent.external_submission_id, notification.lead_id);
    assert.equal(receipt.service_sms.granted, status === "accepted" || status === "prior STOP");
    if (receipt.service_sms.granted) assert.equal(receipt.service_sms.phone, phone);
    const saved = await db.legacyWorkspace.findUniqueOrThrow({ where: { workspace_id: "primary" } });
    assert.ok((saved.payload as { tasks: { leadId: string }[] }).tasks.some(x => x.leadId === first.lead_id), status + " manager task");
    const events = await db.metaCapiOutbox.findMany({ where: { lead_id: first.lead_id, event_name: "Lead" } });
    assert.equal(events.length, 1);
    assert.equal(events[0].processing_status, "queued");
    assert.deepEqual((events[0].payload_snapshot as { user_data: object }).user_data, { lead_id: notification.lead_id });
    if (status === "accepted") { acceptedLead = first.lead_id; acceptedPhone = phone; }
  }
  // A missing program grant can never fall through to the older send-by-default behavior.
  await sendLeadFirstTouch({ leadId: imported[1], name: "Fixture", channel: "meta_lead_ads", phone: "+12025550101" });
  assert.equal(outgoing.length, 1);
  await handleLeadSmsReply({ from: acceptedPhone, body: "Tomorrow at 10", messageSid: randomUUID() });
  assert.equal(outgoing.length, 2);
  await stop(acceptedPhone);
  await handleLeadSmsReply({ from: acceptedPhone, body: "Tomorrow at 11", messageSid: randomUUID() });
  assert.equal(outgoing.length, 2);
  assert.equal(await db.activityLog.count({ where: { entity_id: acceptedLead, action_key: "lead.callback_task" } }) >= 1, true);
  await handleLeadMissedCall({ leadId: acceptedLead, actorUserId: null, now: new Date("2026-12-11T19:00:00Z") });
  assert.equal(outgoing.length, 2);
  assert.deepEqual(unexpected, [], "No CAPI, real messaging, or other external transport is permitted");
});
