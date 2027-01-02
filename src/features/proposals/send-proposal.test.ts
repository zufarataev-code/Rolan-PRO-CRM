import assert from "node:assert/strict";
import test from "node:test";

import { describeProposalSendChannels, proposalSendMode } from "./send-outcome";

// UI stage 1 review r4: POST /send never takes a signed or approved KP back to «sent».
// The service runs against an in-memory stand-in for Prisma (set before the service loads)
// and stand-in delivery channels — no database, Gmail or Twilio.

type Call = { model: string; method: string; args: any };

function fakeWorld(initialStatus: string, opts: { signDuringSend?: boolean } = {}) {
  const row: any = {
    proposal_id: "p1",
    proposal_code: "KP-1",
    title: "Smart film",
    status: initialStatus,
    access_token: "proposal_tok",
    sent_at: initialStatus === "draft" ? null : new Date("2026-12-01T00:00:00Z"),
    deal_id: "d1",
    deal: { deal_id: "d1", title: "Deal", lead_id: null, assigned_manager_id: "u1" },
    client: { client_id: "c1", name: "Client", email: "client@example.com", phone: null },
    agreement: initialStatus === "agreement_signed" ? { agreement_id: "a1", status: "signed", signer_name: "Client", signed_at: new Date() } : null,
  };
  const calls: Call[] = [];
  const handler = (model: string): any => new Proxy({}, {
    get(_t, method: string) {
      return async (args: any) => {
        calls.push({ model, method, args });
        if (model === "proposal" && method === "findFirst") return { ...row };
        if (model === "proposal" && method === "findUnique") return { ...row };
        if (model === "proposal" && method === "updateMany") {
          const protectedStatuses: string[] = args?.where?.status?.notIn ?? [];
          if (protectedStatuses.includes(row.status)) return { count: 0 };
          Object.assign(row, args.data);
          return { count: 1 };
        }
        if (model === "proposal" && method === "update") {
          Object.assign(row, args.data);
          return { ...row };
        }
        if (method === "findMany") return [];
        if (method === "count") return 0;
        return null;
      };
    },
  });
  const client: any = new Proxy({}, {
    get(_t, key: string) {
      if (key === "$transaction") {
        return async (fn: any) => fn(client);
      }
      if (key === "then") return undefined;
      return handler(key);
    },
  });
  const delivery = {
    sendPrimaryGmail: async () => {
      if (opts.signDuringSend) {
        row.status = "agreement_signed";
      }
      return { id: "gmail-1" };
    },
    sendWhatsApp: async () => ({ sid: "wa-1" }),
    sendSms: async () => ({ sid: "sms-1" }),
    getTwilioConfig: () => ({ ready: false, whatsappReady: false }),
  };
  return { row, calls, client, delivery };
}

// The service keeps the Prisma client it found at load time; this forwarder lets each test swap the world.
let currentClient: any = null;
(globalThis as any).prisma = new Proxy({}, { get: (_t, key) => currentClient?.[key] });

async function loadService(client: unknown) {
  currentClient = client;
  return import("./service");
}

const owner = { user: { user_id: "u1" }, roles: ["owner"] };

test("send mode: approved and signed resend the link, others are sent", () => {
  assert.equal(proposalSendMode("approved"), "resend_link");
  assert.equal(proposalSendMode("agreement_signed"), "resend_link");
  for (const status of ["draft", "sent", "client_updated"]) assert.equal(proposalSendMode(status), "send");
});

test("/send on a signed KP resends the link and keeps agreement_signed, the signature and the pipeline", async () => {
  const world = fakeWorld("agreement_signed");
  const service = await loadService(world.client);
  const result: any = await service.sendProposal(owner, "p1", world.delivery as any);
  assert.equal(world.row.status, "agreement_signed");
  assert.equal(result.status, "agreement_signed");
  assert.equal(result.agreement.status, "signed");
  assert.ok(!world.calls.some((c) => c.model === "proposal" && (c.method === "update" || c.method === "updateMany")), "no status write");
  assert.ok(!world.calls.some((c) => c.model === "deal" || c.model === "followUp"), "no pipeline downgrade or follow-up");
  const event = world.calls.find((c) => c.model === "proposalEvent" && c.method === "create");
  assert.equal(event?.args.data.event_key, "proposal.link_resent");
  // /pay accepts a signed KP (isProposalPublicLocked) — the status it reads is unchanged.
  assert.ok(["agreement_signed", "approved"].includes(world.row.status));
});

test("/send on an approved KP resends the link and keeps approved (owner, 2026-12-18)", async () => {
  const world = fakeWorld("approved");
  const service = await loadService(world.client);
  const result: any = await service.sendProposal(owner, "p1", world.delivery as any);
  assert.notEqual(result, "locked");
  assert.equal(world.row.status, "approved");
  assert.ok(!world.calls.some((c) => c.model === "proposal" && (c.method === "update" || c.method === "updateMany")), "no status write");
  assert.ok(!world.calls.some((c) => c.model === "deal" || c.model === "followUp"), "no pipeline downgrade or follow-up");
  const event = world.calls.find((c) => c.model === "proposalEvent" && c.method === "create");
  assert.equal(event?.args.data.event_key, "proposal.link_resent");
});

test("a client signing while the message goes out keeps agreement_signed (conditional update)", async () => {
  const world = fakeWorld("sent", { signDuringSend: true });
  const service = await loadService(world.client);
  const result: any = await service.sendProposal(owner, "p1", world.delivery as any);
  assert.equal(world.row.status, "agreement_signed");
  assert.equal(result.status, "agreement_signed");
  const event = world.calls.find((c) => c.model === "proposalEvent" && c.method === "create");
  assert.equal(event?.args.data.event_key, "proposal.link_resent");
});

test("the delivery report names only the channels that really went out", async () => {
  assert.deepEqual(
    describeProposalSendChannels([
      { channel: "email", to: "c@example.com", ok: false, error: "Gmail is not connected." },
      { channel: "whatsapp", to: "+18185550100", ok: false, error: "outside 24h" },
      { channel: "sms", to: "+18185550100", ok: true, id: "s1" },
    ]),
    { delivered: [{ channel: "sms", to: "+18185550100" }], failed: ["email", "whatsapp"], summary: "SMS (+18185550100) (не ушло: email, WhatsApp)" },
  );
  assert.equal(describeProposalSendChannels([{ channel: "email", to: "c@example.com", ok: true }]).summary, "email (c@example.com)");

  // The service answer carries the report: email failed, SMS delivered → no «email» in the delivered list.
  const world = fakeWorld("draft");
  world.row.client.phone = "+1 818 555 0100";
  world.delivery.sendPrimaryGmail = async () => { throw new Error("Gmail is not connected."); };
  world.delivery.getTwilioConfig = () => ({ ready: true, whatsappReady: false });
  const service = await loadService(world.client);
  const result: any = await service.sendProposal(owner, "p1", world.delivery as any);
  assert.deepEqual(result.delivery.delivered.map((d: any) => d.channel), ["sms"]);
  assert.deepEqual(result.delivery.failed, ["email"]);
  assert.match(result.delivery.summary, /^SMS \(\+18185550100\) \(не ушло: email\)$/);
  const event = world.calls.find((c) => c.model === "proposalEvent" && c.method === "create");
  assert.match(event?.args.data.message, /КП отправлено клиенту: SMS/);
});

test("/send on an unsigned KP still moves it to sent", async () => {
  const world = fakeWorld("draft");
  const service = await loadService(world.client);
  const result: any = await service.sendProposal(owner, "p1", world.delivery as any);
  assert.equal(world.row.status, "sent");
  assert.equal(result.status, "sent");
  const update = world.calls.find((c) => c.model === "proposal" && c.method === "updateMany");
  assert.deepEqual(update?.args.where.status.notIn, ["agreement_signed", "approved", "expired", "superseded"], "an option the client did not pick is not reopened");
  const event = world.calls.find((c) => c.model === "proposalEvent" && c.method === "create");
  assert.equal(event?.args.data.event_key, "proposal.sent");
});

// Owner, 2026-12-17: «клиентов должны уведомлять в рабочее время, условно с 8 утра до 6 вечера».
test("a КП sent at night waits for 8:00 on every channel and is not sent now", async () => {
  const world = fakeWorld("draft");
  world.row.client.phone = "+1 818 555 0100";
  world.delivery.getTwilioConfig = () => ({ ready: true, whatsappReady: true });
  const sentNow: string[] = [];
  world.delivery.sendPrimaryGmail = async () => { sentNow.push("email"); return { id: "g" }; };
  world.delivery.sendWhatsApp = async () => { sentNow.push("whatsapp"); return { sid: "w" }; };
  world.delivery.sendSms = async () => { sentNow.push("sms"); return { sid: "s" }; };
  const held: any[] = [];
  const sendAt = "2026-12-18T16:00:00.000Z";
  (world.delivery as any).holdForClientHours = async (draft: any) => { held.push(draft); return { send_at: sendAt }; };
  const service = await loadService(world.client);
  const result: any = await service.sendProposal(owner, "p1", world.delivery as any);
  assert.deepEqual(sentNow, []);
  assert.deepEqual(held.map((d) => [d.channel, d.fallbackChannel ?? null, d.kind]), [["email", null, "proposal"], ["whatsapp", "sms", "proposal"]]);
  assert.deepEqual(result.delivery.delivered, [
    { channel: "email", to: "client@example.com", scheduled_at: sendAt },
    { channel: "whatsapp", to: "+18185550100", scheduled_at: sendAt },
  ]);
  assert.match(result.delivery.summary, /email \(client@example\.com\) — уйдёт .* в 8:00/);
});

// Dec 24, Jan's КП: Twilio accepted the WhatsApp and reported it undelivered minutes later (63016, the client had
// not written to us in WhatsApp within 24 hours), while the window said «email + WhatsApp».
test("outside the client's 24-hour WhatsApp window the КП link goes by SMS and WhatsApp is not tried", async () => {
  const world = fakeWorld("draft");
  world.row.client.phone = "+1 818 555 0100";
  let whatsappCalls = 0;
  const smsPayloads: any[] = [];
  const delivery: any = {
    ...world.delivery,
    getTwilioConfig: () => ({ ready: true, whatsappReady: true }),
    whatsappSessionOpen: async () => false,
    sendWhatsApp: async () => { whatsappCalls += 1; return { sid: "wa-1" }; },
    sendSms: async (input: any) => { smsPayloads.push(input.rawPayload); return { sid: "sms-1" }; },
  };
  const service = await loadService(world.client);
  const result: any = await service.sendProposal(owner, "p1", delivery);
  assert.equal(whatsappCalls, 0);
  assert.deepEqual(result.delivery.delivered.map((d: any) => d.channel), ["email", "sms"]);
  assert.deepEqual(smsPayloads, [{ proposal_id: "p1" }]);
});

test("inside the window WhatsApp goes first and carries its SMS fallback for an «undelivered» report", async () => {
  const world = fakeWorld("draft");
  world.row.client.phone = "+1 818 555 0100";
  const whatsappPayloads: any[] = [];
  let smsCalls = 0;
  const delivery: any = {
    ...world.delivery,
    getTwilioConfig: () => ({ ready: true, whatsappReady: true }),
    whatsappSessionOpen: async () => true,
    sendWhatsApp: async (input: any) => { whatsappPayloads.push(input.rawPayload); return { sid: "wa-1" }; },
    sendSms: async () => { smsCalls += 1; return { sid: "sms-1" }; },
  };
  const service = await loadService(world.client);
  const result: any = await service.sendProposal(owner, "p1", delivery);
  assert.deepEqual(whatsappPayloads, [{ proposal_id: "p1", sms_fallback: true }]);
  assert.equal(smsCalls, 0);
  assert.deepEqual(result.delivery.delivered.map((d: any) => d.channel), ["email", "whatsapp"]);
});

test("with no SMS number and the window closed, WhatsApp is reported as not sent instead of «sent»", async () => {
  const world = fakeWorld("draft");
  world.row.client.phone = "+1 818 555 0100";
  let whatsappCalls = 0;
  const delivery: any = {
    ...world.delivery,
    getTwilioConfig: () => ({ ready: false, whatsappReady: true }),
    whatsappSessionOpen: async () => false,
    sendWhatsApp: async () => { whatsappCalls += 1; return { sid: "wa-1" }; },
  };
  const service = await loadService(world.client);
  const result: any = await service.sendProposal(owner, "p1", delivery);
  assert.equal(whatsappCalls, 0);
  assert.deepEqual(result.delivery.failed, ["whatsapp"]);
  assert.match(result.delivery.summary, /^email \(client@example\.com\) \(не ушло: WhatsApp\)$/);
});

test("PDF is saved on delivery only, and a resend keeps the original bytes", async () => {
  const world = fakeWorld("draft");
  const service = await loadService(world.client);
  const failed = { ...world.delivery, sendPrimaryGmail: async () => { throw new Error("offline"); } };
  await assert.rejects(service.sendProposal(owner, "p1", failed as any));
  const writes = () => world.calls.filter(c => c.model === "proposalPdf" && c.method === "createMany");
  assert.equal(writes().length, 0);
  await service.sendProposal(owner,"p1",world.delivery as any);
  const bytes = writes()[0].args.data[0].content;
  assert.equal(Buffer.from(bytes).subarray(0,5).toString(), "%PDF-");
  world.row.sent_pdf = { proposal_id:"p1" };
  await service.sendProposal(owner,"p1",world.delivery as any);
  assert.equal(writes().length, 1);
});
