import assert from "node:assert/strict";
import test from "node:test";

// Dec 24, Jan's КП: Twilio accepted the WhatsApp and reported it undelivered (63016). A WhatsApp sent with an SMS
// fallback goes again by SMS, once, through the same sendSms as the CRM's «SMS клиенту» window.
// In-memory stand-ins for Prisma and Twilio: no database and no network.

type Row = { message_sid: string; direction: string; status: string; error_code: string | null; to_number: string; body: string; raw_payload: any; legacy_order_id: string | null; legacy_client_id: string | null; actor_user_id: string | null; sent_at: Date };

const rows = new Map<string, Row>();
const twilioRequests: URLSearchParams[] = [];
let inboundWhatsApp: Row | null = null;

const twilioMessage = {
  async findUnique(args: any) { const row = rows.get(args.where.message_sid); return row ? { ...row } : null; },
  async findFirst(args: any) {
    assert.equal(args.where.direction, "in");
    assert.deepEqual(args.where.raw_payload, { path: ["channel"], equals: "whatsapp" });
    return inboundWhatsApp && inboundWhatsApp.sent_at >= args.where.sent_at.gte ? { message_sid: inboundWhatsApp.message_sid } : null;
  },
  async update(args: any) { const row = rows.get(args.where.message_sid)!; Object.assign(row, args.data); return { ...row }; },
  async updateMany(args: any) {
    const row = rows.get(args.where.message_sid);
    const [key] = args.where.raw_payload.path;
    if (!row || row.raw_payload?.[key] !== args.where.raw_payload.equals) return { count: 0 };
    Object.assign(row, args.data);
    return { count: 1 };
  },
  async upsert(args: any) { rows.set(args.create.message_sid, { error_code: null, ...args.create }); return args.create; },
};
(globalThis as any).prisma = { twilioMessage };

process.env.TWILIO_ACCOUNT_SID = "ACtest";
process.env.TWILIO_AUTH_TOKEN = "token";
process.env.TWILIO_FROM_NUMBER = "+14243250512";
process.env.TWILIO_WHATSAPP_FROM = "+14243250512";
globalThis.fetch = (async (_url: string, init: any) => {
  twilioRequests.push(new URLSearchParams(String(init.body)));
  return new Response(JSON.stringify({ sid: `SM${twilioRequests.length}`, status: "queued", from: "+14243250512" }), { status: 201 });
}) as typeof fetch;

function whatsappRow(sid: string, payload: Record<string, unknown>): Row {
  return {
    message_sid: sid, direction: "out", status: "queued", error_code: null, to_number: "+18185550100",
    body: "Hi Jan, your ROLANPRO proposal: https://example.test/proposal/tok", raw_payload: { channel: "whatsapp", ...payload },
    legacy_order_id: null, legacy_client_id: null, actor_user_id: "u1", sent_at: new Date(),
  };
}

test("an undelivered КП WhatsApp goes again by SMS once, from the CRM's SMS number", async () => {
  const service = await import("./service");
  rows.set("WA1", whatsappRow("WA1", { sms_fallback: true, proposal_id: "p1" }));
  await service.updateMessageStatus({ MessageSid: "WA1", MessageStatus: "undelivered", ErrorCode: "63016" });
  await service.updateMessageStatus({ MessageSid: "WA1", MessageStatus: "undelivered", ErrorCode: "63016" });
  assert.equal(twilioRequests.length, 1, "one SMS for a repeated callback");
  const sms = twilioRequests[0];
  assert.equal(sms.get("To"), "+18185550100");
  assert.equal(sms.get("From"), "+14243250512");
  assert.match(String(sms.get("Body")), /your ROLANPRO proposal/);
  const wa = rows.get("WA1")!;
  assert.equal(wa.status, "undelivered");
  assert.equal(wa.error_code, "63016");
  assert.equal(wa.raw_payload.sms_fallback, "sent");
  assert.equal(wa.raw_payload.sms_fallback_sid, "SM1");
  assert.deepEqual(rows.get("SM1")!.raw_payload, { channel: "sms", fallback_of: "WA1", proposal_id: "p1" });
  assert.equal(service.twilioErrorDetail("undelivered", "63016"), "Не доставлено: клиент не писал нам в WhatsApp последние 24 часа (Twilio 63016)");
});

test("a WhatsApp without an SMS fallback, or a delivered one, sends no SMS", async () => {
  const service = await import("./service");
  const before = twilioRequests.length;
  rows.set("WA2", whatsappRow("WA2", {}));
  await service.updateMessageStatus({ MessageSid: "WA2", MessageStatus: "undelivered", ErrorCode: "63016" });
  rows.set("WA3", whatsappRow("WA3", { sms_fallback: true }));
  await service.updateMessageStatus({ MessageSid: "WA3", MessageStatus: "delivered" });
  assert.equal(twilioRequests.length, before);
  assert.equal(rows.get("WA3")!.raw_payload.sms_fallback, true);
});

test("the 24-hour WhatsApp window opens only with the client's own WhatsApp message in the last day", async () => {
  const service = await import("./service");
  const now = new Date("2026-12-24T21:00:00Z");
  inboundWhatsApp = null;
  assert.equal(await service.whatsappSessionOpen("+1 818 555 0100", now), false);
  inboundWhatsApp = { ...whatsappRow("IN1", {}), direction: "in", sent_at: new Date("2026-12-24T10:00:00Z") };
  assert.equal(await service.whatsappSessionOpen("+1 818 555 0100", now), true);
  inboundWhatsApp = { ...inboundWhatsApp, sent_at: new Date("2026-12-23T20:00:00Z") };
  assert.equal(await service.whatsappSessionOpen("+1 818 555 0100", now), false);
});
