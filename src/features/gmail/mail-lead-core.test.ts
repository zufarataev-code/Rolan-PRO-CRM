import assert from "node:assert/strict";
import test from "node:test";

import {
  closeMailTasksOf, mailClient, mailLeadNotes, mailPhone, mailSenderName, mailSkipReason, mailTaskTitle, mailThreadState,
  newMailText, putMailTask, type MailContext, type MailLetter, type MailTaskInput,
} from "./mail-lead-core";

const context: MailContext = { mailbox: "info@company.test", staffEmails: ["manager@gmail.com"], supplierEmails: ["sales@filmfactory.test"], weWroteInThread: false, known: false };
const letter = (extra: Partial<MailLetter> = {}): MailLetter => ({
  id: "m1", threadId: "t1", direction: "inbound", senderEmail: "anna.lee@residence.test", senderName: "Anna Lee",
  subject: "Available units", body: "Hello, two apartments are ready for your visit.", snippet: "Hello", labels: ["INBOX", "CATEGORY_PERSONAL", "UNREAD"],
  headers: {}, sentAt: new Date("2026-12-28T00:53:00Z"), ...extra,
});
const reason = (extra: Partial<MailLetter>, more: Partial<MailContext> = {}) => mailSkipReason(letter(extra), { ...context, ...more });

test("a person's letter goes to the CRM, also inside an old conversation", () => {
  assert.equal(reason({}), null);
  assert.equal(reason({ subject: "Re: Window film" }, { weWroteInThread: true }), null);
  assert.equal(reason({ labels: ["INBOX", "CATEGORY_UPDATES"] }, { weWroteInThread: true }), null);
});

test("newsletters, robots, colleagues and suppliers do not become leads", () => {
  assert.equal(reason({ headers: { "List-Unsubscribe": "<mailto:x@y.test>" } }), "bulk");
  assert.equal(reason({ headers: { precedence: "bulk" } }), "bulk");
  assert.equal(reason({ labels: ["INBOX", "CATEGORY_PROMOTIONS"] }), "promotion");
  assert.equal(reason({ labels: ["INBOX", "CATEGORY_UPDATES"] }), "updates");
  assert.equal(reason({ senderEmail: "no-reply@bank.test" }), "automated");
  assert.equal(reason({ senderEmail: "store-news@shop.test" }), "automated");
  assert.equal(reason({ senderEmail: "no_reply@exam.test" }), "automated");
  assert.equal(reason({ senderEmail: "donotreply@bank.test" }), "automated");
  assert.equal(reason({ headers: { "Auto-Submitted": "auto-replied" } }), "automated");
  assert.equal(reason({ senderEmail: "info@company.test" }), "own");
  assert.equal(reason({ senderEmail: "boss@company.test" }), "own");
  assert.equal(reason({ senderEmail: "Manager@gmail.com" }), "staff");
  assert.equal(reason({ senderEmail: "sales@filmfactory.test" }), "supplier");
  assert.equal(reason({ labels: ["SPAM"] }), "not_inbox");
  assert.equal(reason({ direction: "outbound" }), "not_inbox");
});

test("a name that only looks like a robot stays a person", () => {
  assert.equal(reason({ senderEmail: "newsom@residence.test" }), null);
  assert.equal(reason({ senderEmail: "alertson.k@residence.test" }), null);
});

test("a public mailbox does not make everyone on the service a colleague", () => {
  assert.equal(reason({ senderEmail: "anna@gmail.com" }, { mailbox: "film@gmail.com" }), null);
});

test("cold offers are left out, a client who asks about film is not", () => {
  assert.equal(reason({ subject: "SEO for your site", body: "We can get you on the first page of Google." }), "pitch");
  assert.equal(reason({ subject: "Window film companies", body: "We help film installers get more installation jobs every month." }), "pitch");
  assert.equal(reason({ subject: "Solar installation leads in your area", body: "Exclusive list." }), "pitch");
  assert.equal(reason({ subject: "Solar film", body: "We get more sun than we want; how much is an installation?" }), null);
  assert.equal(reason({ subject: "Storefront", body: "We do SEO ourselves; we need a quote for window film." }), null);
});

test("a known client's letter passes even when his mail service marks it as bulk", () => {
  assert.equal(reason({ headers: { "List-Id": "x" } }, { known: true }), null);
  assert.equal(reason({ labels: ["TRASH"] }, { known: true }), "not_inbox");
});

test("only the new text is kept", () => {
  assert.equal(newMailText("Two units are open.\n\nOn Mon, Oct 5, 2026 at 9:00 AM Company <info@company.test> wrote:\n> Old text"), "Two units are open.");
  assert.equal(newMailText("New\n\nOn Mon, Oct 5, 2026 at 9:00 AM Company Long Name\n<info@company.test> wrote:\nOld"), "New");
  assert.equal(newMailText("New\r\n\r\nFrom: A\r\nSent: Monday\r\nOld"), "New");
  assert.equal(newMailText("Новое\n\n5 окт. 2026 г. в 09:00 Компания пишет:\n> Старое"), "Новое");
  assert.equal(newMailText("On Tuesday we are home.\nFrom: the lobby go left"), "On Tuesday we are home.\nFrom: the lobby go left");
});

test("Mailflare letters carry no headers: a mailing is known by its footer, a person is not mistaken for one", () => {
  const headers = { provider: "mailflare", mailbox: "info@company.test" };
  assert.equal(reason({ headers }), null);
  assert.equal(reason({ headers, body: "New window film rolls are in stock.\n\nUnsubscribe | View in browser" }), "bulk");
  assert.equal(reason({ headers, body: "Do you measure windows?\n\nOn Mon, Dec 21, 2026 at 9:00 AM Office <info@company.test> wrote:\n> Unsubscribe" }), null, "only the new text counts");
  assert.equal(reason({ headers, body: "Unsubscribe" }, { weWroteInThread: true }), null);
});

test("name, phone, notes and title", () => {
  assert.equal(mailSenderName("Lee, Anna", null), "Anna Lee");
  assert.equal(mailSenderName(null, "anna.lee+film@residence.test"), "Anna Lee");
  assert.equal(mailSenderName("anna@residence.test", "anna@residence.test"), "Anna");
  assert.equal(mailPhone("Call (424) 325-0512 or 626.555.0142", ["(424) 325-0512"]), "(626) 555-0142");
  assert.equal(mailPhone("Order 98455501421", []), null);
  assert.equal(mailLeadNotes(letter({ subject: "Re: Fwd: Units" })), "Письмо: Units\n\nHello, two apartments are ready for your visit.");
  assert.ok(mailLeadNotes(letter({ body: "a".repeat(5000) })).length < 1600);
  assert.equal(mailTaskTitle("Anna Lee", "RE: Units"), "Ответить на письмо: Anna Lee — Units");
  assert.equal(mailTaskTitle("Anna", "x".repeat(400)).length, 160);
});

test("the conversation says whether the letter still waits", () => {
  const at = letter().sentAt.getTime();
  const own = { id: "m0", labels: ["SENT"], from: "info@company.test", at: at - 1000 };
  const now = { id: "m1", labels: ["INBOX"], from: "anna.lee@residence.test", at };
  assert.deepEqual(mailThreadState([own, now], letter(), "info@company.test"), { gone: false, answered: false, weWrote: true });
  assert.equal(mailThreadState([now, { ...own, id: "m2", at: at + 1000 }], letter(), "info@company.test").answered, true);
  assert.equal(mailThreadState([now, { ...own, id: "m2", labels: ["DRAFT"], at: at + 1000 }], letter(), "info@company.test").answered, false);
  assert.equal(mailThreadState([{ ...now, labels: [] }], letter(), "info@company.test").gone, true);
});

const task = (extra: Partial<MailTaskInput> = {}): MailTaskInput => ({
  messageId: "m1", threadId: "t1", leadId: "l1", clientId: null, orderId: null, title: "Ответить", notes: "", phone: null,
  dueAt: "2026-12-28T09:00", responsibleId: "u1", teamIds: ["u1"], createdBy: "u0", now: new Date("2026-12-28T01:00:00Z"), taskId: "t_mail_1", ...extra,
});

test("one open task per client, and it always leads to the newest letter", () => {
  const payload: Record<string, unknown> = {};
  assert.equal(putMailTask(payload, task()), "added");
  assert.equal(putMailTask(payload, task()), "already");
  assert.equal(putMailTask(payload, task({ messageId: "m2", taskId: "t_mail_2" })), "moved");
  const tasks = payload.tasks as Record<string, unknown>[];
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].mailMessageId, "m2");
  assert.equal(putMailTask(payload, task({ messageId: "m3", leadId: null, clientId: "c1", taskId: "t_mail_3" })), "added");
  assert.equal(closeMailTasksOf(payload, "l1", new Date()), 1);
  assert.equal(putMailTask(payload, task({ messageId: "m2" })), "already");
  assert.equal(putMailTask(payload, task({ messageId: "m4", taskId: "t_mail_4" })), "added");
});

test("a client is recognised by the sender's address, with the newest project", () => {
  const payload = { clients: [{ id: "c1", name: "Anna", email: "Anna.Lee@residence.test" }], orders: [{ id: "o1", clientId: "c1", createdAt: "2026-01-01" }, { id: "o2", clientId: "c1", createdAt: "2026-05-01" }] };
  assert.deepEqual(mailClient(payload, "anna.lee@residence.test"), { clientId: "c1", orderId: "o2", name: "Anna", phone: null });
  assert.equal(mailClient(payload, "other@residence.test"), null);
  const gmail = { clients: [{ id: "c2", name: "Anna", email: "anna.lee+crm@gmail.com" }, { id: "c3", name: "No address" }] };
  assert.equal(mailClient(gmail, "annalee@gmail.com")?.clientId, "c2", "Gmail ignores dots and +alias");
  assert.equal(mailClient(gmail, ""), null);
});
