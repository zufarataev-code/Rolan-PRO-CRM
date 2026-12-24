import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

// Owner, 2026-12-23: an SMS from a lead with no project could be read in the CRM but not answered.
const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const route = readFileSync("app/api/v1/integrations/twilio/messages/route.ts", "utf8");

function cut(from: string, to: string) {
  const start = legacy.indexOf(from);
  const end = legacy.indexOf(to, start);
  assert.ok(start > 0 && end > start, `${from} … ${to}`);
  return legacy.slice(start, end);
}

type Message = { id: string; at: string; channel: string; direction: string; status?: string; orderId?: string | null; meta: { from?: string; to?: string }; detail?: string; sendAtLabel?: string | null };
const inbound = (id: string, from: string, extra: Partial<Message> = {}): Message => ({ id, at: `2026-12-23T1${id.length}:00:00Z`, channel: "sms", direction: "in", orderId: null, meta: { from, to: "+15555550100" }, ...extra });
const outbound = (id: string, to: string, extra: Partial<Message> = {}): Message => ({ id, at: `2026-12-23T2${id.length}:00:00Z`, channel: "sms", direction: "out", status: "delivered", orderId: null, meta: { from: "+15555550100", to }, ...extra });

function crm(data: { clients?: unknown[]; orders?: unknown[]; hiddenOrders?: unknown[]; leads?: unknown[]; remote?: Message[]; scheduled?: Message[] }) {
  const context: Record<string, any> = {
    clients: data.clients ?? [], orders: data.orders ?? [], hiddenOrders: data.hiddenOrders ?? [],
    canonicalLeads: data.leads ?? [], twilioRemoteMessages: data.remote ?? [], twilioScheduledMessages: data.scheduled ?? [],
    canonicalLeadsRefreshedAt: Date.now(), state: {}, communicationStatusLabel: (status: string) => status,
  };
  runInNewContext(`
    function visibleClientsForUser() { return clients; }
    function visibleOrdersForUser() { return orders; }
    function getClient(id) { return clients.find(c => c.id === id); }
    function getOrder(id) { return [...orders, ...hiddenOrders].find(o => o.id === id); }
    function orderUserCanAccess(order) { return orders.includes(order); }
    ${cut("function zadarmaPhoneKey(phone)", "\n")}
    ${cut("function clientChannelPhone(", "function renderWhatsAppPhoneThread(")}
    ${cut("function phoneThreadOrder(", "function phoneThreadHeaderHtml(")}
    ${cut("function clientConversationMessages(", "function renderClientConversationMessages(")}
  `, context);
  return context;
}
const ids = (list: Message[]) => Array.from(list, (item) => item.id);

test("an SMS from a lead with no project opens the thread of its number, with the lead's name", () => {
  const app = crm({ leads: [{ lead_id: "lead-1", name: "Test Lead", phone: "(213) 555-0111" }] });
  const contact = app.phoneContact("+12135550111", "sms");
  assert.equal(contact.name, "Test Lead");
  assert.equal(contact.lead.lead_id, "lead-1");
  assert.equal(contact.order, null);
  assert.equal(app.inboundMessageOrder(inbound("a", "+12135550111")), null);
});

test("a client with a project is found by the number even when the message has no project", () => {
  const app = crm({
    clients: [{ id: "c1", name: "Test Client", phone: "213-555-0112" }],
    orders: [{ id: "old", clientId: "c1", createdAt: "2026-01-01" }, { id: "new", clientId: "c1", createdAt: "2026-12-01" }],
  });
  assert.equal(app.inboundMessageOrder(inbound("a", "+12135550112")).id, "new");
  assert.equal(app.inboundMessageOrder(inbound("a", "+12135550112", { orderId: "old" })).id, "old");
});

test("a message linked to a project of another number is answered to its sender, not to that project's client", () => {
  const app = crm({ clients: [{ id: "c1", name: "Test Client", phone: "213-555-0112" }], orders: [{ id: "o1", clientId: "c1" }] });
  assert.equal(app.inboundMessageOrder(inbound("a", "+12135550999", { orderId: "o1" })), null);
  // The answer is not saved under that project either, or the wrong link would stay for the next messages.
  app.twilioRemoteMessages = [inbound("a", "+12135550999", { orderId: "o1" })];
  assert.equal(app.phoneThreadOrder("+12135550999", "sms"), null);
  assert.equal(app.phoneThreadOrder("+12135550112", "sms").id, "o1");
});

test("the thread keeps one number and one channel, adds texts that wait, and hides a project the person may not open", () => {
  const app = crm({
    hiddenOrders: [{ id: "secret", clientId: "x" }],
    remote: [
      inbound("in", "+12135550111"), outbound("out", "+12135550111"), inbound("other", "+12135550222"),
      inbound("wa", "+12135550111", { channel: "whatsapp" }), inbound("hidden", "+12135550111", { orderId: "secret" }),
    ],
    scheduled: [outbound("later", "(213) 555-0111", { status: "scheduled" })],
  });
  assert.deepEqual(ids(app.whatsappPhoneThreadMessages("+12135550111", "sms")), ["in", "out", "later"]);
  assert.deepEqual(ids(app.whatsappPhoneThreadMessages("+12135550111", "whatsapp")), ["wa"]);
  assert.deepEqual(ids(app.whatsappPhoneThreadMessages("22395", "sms")), []);
});

test("the project's dialog keeps what the client wrote before the project was made", () => {
  const app = crm({
    clients: [{ id: "c1", phone: "213-555-0112" }], orders: [{ id: "o1", clientId: "c1" }, { id: "o2", clientId: "c1" }],
    remote: [inbound("lead", "+12135550112"), inbound("mine", "+12135550112", { orderId: "o1" }), inbound("second", "+12135550112", { orderId: "o2" }), inbound("alien", "+12135550333")],
    scheduled: [outbound("wait-1", "+12135550112", { orderId: "o1", status: "scheduled" })],
  });
  assert.deepEqual(ids(app.clientConversationMessages("o1")).sort(), ["lead", "mine", "wait-1"]);
});

test("a text that waits for client hours is never called sent", () => {
  const app = crm({});
  assert.equal(app.clientMessageStateLabel({ status: "scheduled", sendAtLabel: "завтра в 8:00" }), "ещё не отправлено, уйдёт завтра в 8:00");
  assert.equal(app.clientMessageStateLabel({ status: "failed", detail: "причина" }), "не отправлено: причина");
  assert.equal(app.clientMessageStateLabel({ status: "delivered" }), "delivered");
});

test("the reply window says what happened and does not send twice", () => {
  const send = cut("async function sendWhatsAppPhoneThreadMessage()", "\nfunction visibleInboundClientMessages");
  assert.match(send, /button\?\.disabled\) return;/);
  assert.match(send, /const order = phoneThreadOrder\(phone, 'sms'\);/);
  assert.match(send, /await sendSmsViaTwilio\(phone, body/);
  assert.match(send, /Пока не отправлено\. Сейчас нерабочее время: сообщение уйдёт клиенту \$\{later\}/);
  assert.match(send, /'Отправлено'/);
  assert.match(send, /'Не отправлено: '/);
  const inbox = cut("function openInboundMessagesInbox()", "\n// Owner, 2026-11-22");
  assert.match(inbox, /openPhoneThread\('\$\{academyEsc\(jsQuote\(phone\)\)\}','\$\{channelKey\}'\)/);
  assert.doesNotMatch(inbox, /message\.channel === 'whatsapp' && whatsappThreadPhone/);
});

test("the server refuses an SMS to a client who answered STOP before it is sent or queued", () => {
  const post = route.slice(route.indexOf("export async function POST"));
  const blocked = post.indexOf("websiteServiceSmsBlocked(body.to)");
  assert.ok(blocked > 0 && blocked < post.indexOf("holdForClientHours(") && blocked < post.indexOf("await send({"));
  assert.match(post, /apiError\(409, "opted_out"/);
});

test("only the office gets the texts that wait in the queue", () => {
  assert.match(route, /const office = hasAnyRole\(auth\.session\.roles, MANAGER_ROLES\);/);
  assert.match(route, /office \? listScheduledChatMessages\(\) : \[\]/);
});
