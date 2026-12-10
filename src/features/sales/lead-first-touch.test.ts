import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  LEAD_AUTO_REPLY_DEFAULTS,
  buildLeadWelcomeSms,
  isLeadBusinessHours,
  leadContactWhen,
  leadTaskDueAt,
  leadWelcomeSmsBody,
  looksLikeEmail,
  normalizeLeadAutoReplySettings,
  renderLeadAutoReply,
} from "./lead-first-touch-core";

const MONDAY_10AM_PT = new Date("2026-11-09T18:00:00.000Z");
const MONDAY_11PM_PT = new Date("2026-11-10T07:00:00.000Z");
const TUESDAY_6AM_PT = new Date("2026-11-10T14:00:00.000Z");
const SATURDAY_8PM_PT = new Date("2026-11-08T04:00:00.000Z");

test("office hours are Monday–Saturday 8:00–18:00 Los Angeles time", () => {
  assert.equal(isLeadBusinessHours(MONDAY_10AM_PT), true);
  assert.equal(isLeadBusinessHours(MONDAY_11PM_PT), false);
  assert.equal(isLeadBusinessHours(new Date("2026-11-08T19:00:00.000Z")), false);
});

test("daytime form lead is told the manager will call shortly", () => {
  const sms = buildLeadWelcomeSms({ name: "Wesley Elsea", channel: "meta_lead_ads", now: MONDAY_10AM_PT });
  assert.match(sms, /^Hi Wesley, thank you for your interest in Rolan PRO/);
  assert.match(sms, /call you shortly from \(424\) 325-0512/);
  assert.match(sms, /Reply STOP to opt out\.$/);
  assert.ok(sms.length <= 320);
});

test("after-hours lead is politely asked when the manager may call", () => {
  const night = buildLeadWelcomeSms({ name: "Wesley", channel: "meta_lead_ads", now: MONDAY_11PM_PT });
  assert.match(night, /office is closed right now/);
  assert.match(night, /What time tomorrow is best/);
  assert.match(buildLeadWelcomeSms({ name: "W", channel: "website", now: TUESDAY_6AM_PT }), /What time today/);
  assert.match(buildLeadWelcomeSms({ name: "W", channel: "website", now: SATURDAY_8PM_PT }), /What time Monday/);
});

test("Messenger lead SMS does not promise a call the bot is already arranging", () => {
  const sms = buildLeadWelcomeSms({ name: "Ann", channel: "facebook_messenger", now: MONDAY_11PM_PT });
  assert.doesNotMatch(sms, /closed|call you shortly/);
  assert.match(sms, /text your visit details/);
});

test("new leads and SMS replies are wired into the first-touch flow", () => {
  assert.match(readFileSync("src/features/integrations/meta-lead-ads.ts", "utf8"), /sendLeadFirstTouch\(/);
  assert.match(readFileSync("src/features/integrations/facebook-messenger.ts", "utf8"), /sendLeadFirstTouch\(/);
  assert.match(readFileSync("app/api/webhooks/twilio/inbound/route.ts", "utf8"), /handleLeadSmsReply\(/);
  assert.match(readFileSync("app/api/v1/integrations/website/leads/route.ts", "utf8"), /sendLeadFirstTouch\(/);
  const publicForm = readFileSync("app/api/public/site-leads/route.ts", "utf8");
  assert.match(publicForm, /sendLeadFirstTouch\(/);
  // The public form may not be used to send company SMS or email to anyone, over and over.
  assert.match(publicForm, /clientReply = await publicFormMayReply\(/);
  assert.match(publicForm, /PUBLIC_FORM_FLOOD_LIMIT/);
  assert.match(readFileSync("src/features/sales/lead-first-touch.ts", "utf8"), /input\.clientReply !== false/);
});

test("auto-reply says when the manager will call: shortly, this morning, tomorrow or on Monday", () => {
  assert.equal(leadContactWhen(MONDAY_10AM_PT), "shortly");
  assert.equal(leadContactWhen(MONDAY_11PM_PT), "tomorrow");
  assert.equal(leadContactWhen(TUESDAY_6AM_PT), "this morning");
  assert.equal(leadContactWhen(SATURDAY_8PM_PT), "on Monday");
  assert.equal(leadContactWhen(new Date("2026-11-08T19:00:00.000Z")), "on Monday");
});

test("auto-reply fills the first name, the time and the company phone", () => {
  const vars = { name: "Wesley Elsea", now: MONDAY_11PM_PT, companyPhone: "(424) 325-0512" };
  const sms = renderLeadAutoReply(LEAD_AUTO_REPLY_DEFAULTS.smsText, vars);
  assert.equal(
    sms,
    "Hi Wesley, thank you for reaching out to Rolan PRO! We received your request and our manager will contact you tomorrow. Questions? Call (424) 325-0512. Reply STOP to opt out.",
  );
  assert.match(renderLeadAutoReply(LEAD_AUTO_REPLY_DEFAULTS.emailBody, { ...vars, name: "" }), /^Hi there,/);
  assert.doesNotMatch(renderLeadAutoReply(LEAD_AUTO_REPLY_DEFAULTS.emailBody, vars), /\{(name|when|phone)\}/);
});

test("empty or broken settings fall back to the default texts", () => {
  const settings = normalizeLeadAutoReplySettings({ smsText: "  ", emailEnabled: false, emailSubject: 42, taskResponsibleId: "u1" });
  assert.equal(settings.smsText, LEAD_AUTO_REPLY_DEFAULTS.smsText);
  assert.equal(settings.emailSubject, LEAD_AUTO_REPLY_DEFAULTS.emailSubject);
  assert.equal(settings.emailEnabled, false);
  assert.equal(settings.enabled, true);
  assert.equal(settings.taskResponsibleId, "u1");
  assert.deepEqual(normalizeLeadAutoReplySettings(null), LEAD_AUTO_REPLY_DEFAULTS);
});

test("manager task is due in 15 minutes during office hours, else at 8:00 the next working morning", () => {
  assert.equal(leadTaskDueAt(MONDAY_10AM_PT).toISOString(), "2026-11-09T18:15:00.000Z");
  assert.equal(leadTaskDueAt(MONDAY_11PM_PT).toISOString(), "2026-11-10T16:00:00.000Z");
  assert.equal(leadTaskDueAt(TUESDAY_6AM_PT).toISOString(), "2026-11-10T16:00:00.000Z");
  assert.equal(leadTaskDueAt(SATURDAY_8PM_PT).toISOString(), "2026-11-09T16:00:00.000Z");
});

test("only real addresses get the email reply", () => {
  assert.equal(looksLikeEmail("anna@example.com"), true);
  assert.equal(looksLikeEmail("anna"), false);
  assert.equal(looksLikeEmail(null), false);
});

test("CRM settings show the new-lead auto-reply card", () => {
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(html, /\$\{leadAutoReplyCardHtml\(\)\}/);
  assert.match(html, /function leadAutoReplyCardHtml\(\)/);
  assert.match(html, /\/api\/v1\/settings\/lead-auto-reply/);
});

test("the night task goes to every active manager, with one responsible", async () => {
  const { pickTaskTeam } = await import("./lead-first-touch");
  const payload = {
    users: [
      { id: "u_owner", name: "Зуфар", role: "owner" },
      { id: "u_misha", name: "Миша", role: "manager" },
      { id: "u_danil", name: "Данил", role: "manager" },
      { id: "u_old", name: "Бывший", role: "manager", active: false },
      { id: "u_inst", name: "Монтажник", role: "installer" },
    ],
  };
  const auto = pickTaskTeam(payload, "");
  assert.equal(auto.responsible?.id, "u_misha");
  assert.deepEqual(auto.team.map((user) => user.id), ["u_misha", "u_danil"]);
  const chosen = pickTaskTeam(payload, "u_danil");
  assert.equal(chosen.responsible?.id, "u_danil");
  assert.deepEqual(chosen.team.map((user) => user.id), ["u_danil", "u_misha"]);
  const owner = pickTaskTeam(payload, "u_owner");
  assert.deepEqual(owner.team.map((user) => user.id), ["u_owner", "u_misha", "u_danil"]);
});

// Owner, 2026-12-10: «первое касание — автоматическое SMS с приветствием, если есть номер телефона в заявке;
// если почта — то на почту; и спрашивать в SMS, в какое время вам можно позвонить завтра, если заявка
// пришла в нерабочее время».
test("the first SMS asks for a call time when the request came outside office hours", () => {
  const settings = normalizeLeadAutoReplySettings({});
  const day = leadWelcomeSmsBody(settings, { name: "Andrii Kaprii", channel: "website", now: MONDAY_10AM_PT });
  assert.match(day, /^Hi Andrii, thank you for your interest in Rolan PRO window film!/);
  assert.match(day, /Our manager will call you shortly from \(424\) 325-0512\. Prefer a specific time\? Just reply here\./);
  const night = leadWelcomeSmsBody(settings, { name: "Andrii Kaprii", channel: "website", now: MONDAY_11PM_PT });
  assert.match(night, /Our office is closed right now, but your request is saved\. What time tomorrow is best for our manager to give you a quick call\?/);
  assert.match(leadWelcomeSmsBody(settings, { name: "A", channel: "meta_lead_ads", now: SATURDAY_8PM_PT }), /What time Monday is best/);
  for (const text of [day, night]) {
    assert.match(text, /Reply STOP to opt out\.$/);
    assert.ok(text.length <= 320);
  }
  // The company phone from Настройки is the one written into the text.
  assert.match(leadWelcomeSmsBody({ ...settings, companyPhone: "(805) 555-0100" }, { name: "A", channel: "website", now: MONDAY_10AM_PT }), /from \(805\) 555-0100/);
  // A text the owner wrote in Настройки replaces the standard one as it is.
  const own = normalizeLeadAutoReplySettings({ smsText: "Hi {name}, we will call you {when}. Reply STOP to opt out." });
  assert.equal(leadWelcomeSmsBody(own, { name: "Ann Lee", channel: "website", now: MONDAY_11PM_PT }), "Hi Ann, we will call you tomorrow. Reply STOP to opt out.");
  // Messenger keeps its own wording.
  assert.match(leadWelcomeSmsBody(own, { name: "Ann", channel: "facebook_messenger", now: MONDAY_11PM_PT }), /text your visit details/);
});

test("the first SMS is what is sent and what Настройки shows; the website form passes SMS consent", () => {
  const service = readFileSync("src/features/sales/lead-first-touch.ts", "utf8");
  assert.match(service, /const body = leadWelcomeSmsBody\(settings, \{ name: input\.name, channel: input\.channel, now: ctx\.now \}\);/);
  assert.match(readFileSync("app/api/v1/settings/lead-auto-reply/route.ts", "utf8"), /sms: leadWelcomeSmsBody\(settings, \{ name: vars\.name, channel: "website", now \}\),/);
  const website = readFileSync("app/api/v1/integrations/website/leads/route.ts", "utf8");
  assert.match(website, /sms_consent\?: boolean \| null;/);
  assert.match(website, /channel: "website", smsConsent: body\.sms_consent === true,/);
});
