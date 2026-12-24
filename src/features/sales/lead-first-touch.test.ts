import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  LEAD_AUTO_REPLY_DEFAULTS,
  buildLeadWelcomeSms,
  isLeadBusinessHours,
  leadContactWhen,
  buildCallbackConfirmSms,
  buildLeadCallTimeSms,
  buildMissedCallSms,
  isLeadContactHours,
  isLeadStopReply,
  leadCallTimeFromForm,
  leadCallTimeFromMessage,
  leadCallTimeOptions,
  leadTaskDueAt,
  leadWelcomeSmsBody,
  missedCallRetryAt,
  parseLeadCallbackTime,
  looksLikeEmail,
  normalizeLeadAutoReplySettings,
  renderLeadAutoReply,
  withHolidayLine,
} from "./lead-first-touch-core";
import { activeHoliday, holidayGreetingLine } from "@/features/holidays/holiday-calendar";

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

test("auto-reply email: holiday greeting goes above the Rolan PRO signature, and only in a holiday", () => {
  const body = renderLeadAutoReply(LEAD_AUTO_REPLY_DEFAULTS.emailBody, { name: "Anna", now: MONDAY_11PM_PT, companyPhone: "(424) 325-0512" });
  const december = holidayGreetingLine(activeHoliday(new Date("2026-12-08T07:00:00.000Z")), "en");
  assert.equal(december, "🎄 Happy Holidays from Rolan PRO!");
  const withLine = withHolidayLine(body, december).split("\n");
  const signature = withLine.indexOf("Rolan PRO Window Film");
  assert.equal(withLine[signature - 2], "🎄 Happy Holidays from Rolan PRO!");
  assert.equal(withLine[signature - 1], "");
  // No holiday (or the switch off): the email is unchanged.
  assert.equal(withHolidayLine(body, holidayGreetingLine(activeHoliday(new Date("2026-03-10T19:00:00.000Z")), "en")), body);
  assert.equal(withHolidayLine(body, holidayGreetingLine(activeHoliday(new Date("2026-12-08T07:00:00.000Z"), { enabled: false, disabled: [] }), "en")), body);
  // The owner's own text without a signature: the greeting goes at the end.
  assert.equal(withHolidayLine("Hi Anna,\n\nThanks!\n", december), "Hi Anna,\n\nThanks!\n\n🎄 Happy Holidays from Rolan PRO!");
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
  assert.match(service, /: leadWelcomeSmsBody\(settings, \{ name: input\.name, channel: input\.channel, now: ctx\.now \}\);/);
  assert.match(readFileSync("app/api/v1/settings/lead-auto-reply/route.ts", "utf8"), /sms: leadWelcomeSmsBody\(settings, \{ name: vars\.name, channel: "website", now \}\),/);
  const website = readFileSync("app/api/v1/integrations/website/leads/route.ts", "utf8");
  // The SMS to a site lead goes by the signed consent receipt of the request (PR #725).
  assert.match(website, /channel: "website", smsConsent: receipt !== null,/);
});

// Owner, 2026-12-10: «если клиент отвечает „позвоните мне завтра в 10“ — это значит консультация, и ставится
// задача менеджеру».
test("a client's reply with a time becomes the moment of the call", () => {
  const at = (body: string, now = MONDAY_11PM_PT) => { const time = parseLeadCallbackTime(body, now); return time ? `${time.at.toISOString()} ${time.dayLabel} ${time.timeLabel}` : null; };
  // Monday 23:00 in Los Angeles (PST, UTC-8).
  assert.equal(at("Call me tomorrow at 10"), "2026-11-10T18:00:00.000Z tomorrow 10:00 AM");
  assert.equal(at("tomorrow 10am please"), "2026-11-10T18:00:00.000Z tomorrow 10:00 AM");
  assert.equal(at("You can call me at 3 pm"), "2026-11-10T23:00:00.000Z tomorrow 3:00 PM");
  assert.equal(at("3:30"), "2026-11-10T23:30:00.000Z tomorrow 3:30 PM");
  assert.equal(at("after 5"), "2026-11-11T01:00:00.000Z tomorrow 5:00 PM");
  assert.equal(at("tomorrow morning"), "2026-11-10T17:00:00.000Z tomorrow 9:00 AM");
  assert.equal(at("Thursday at noon"), "2026-11-12T20:00:00.000Z on Thursday 12:00 PM");
  assert.equal(at("позвоните завтра в 10"), "2026-11-10T18:00:00.000Z tomorrow 10:00 AM");
  // Monday 10:00: a time still ahead is today, one already gone is tomorrow.
  assert.equal(at("call me at 2pm", MONDAY_10AM_PT), "2026-11-09T22:00:00.000Z today 2:00 PM");
  assert.equal(at("call me at 9am", MONDAY_10AM_PT), "2026-11-10T17:00:00.000Z tomorrow 9:00 AM");
  assert.equal(at("today at 4", MONDAY_10AM_PT), "2026-11-10T00:00:00.000Z today 4:00 PM");
  // No time named: nothing is guessed.
  assert.equal(at("tomorrow 10"), "2026-11-10T18:00:00.000Z tomorrow 10:00 AM");
  assert.equal(at("Call me in 2 hours"), null);
  for (const body of ["I have 12 windows", "Thanks!", "How much for 3 windows?", "STOP", "yes", "", "I need around 20 windows tinted", "call me about 3 windows", "5 windows tomorrow", "I need 5 done tomorrow", "my zip is 91361", "call me at 11pm", "12/15 works"]) assert.equal(at(body), null, body);
  assert.equal(at("today at 8am", MONDAY_10AM_PT), null, "a time already gone today");
});

test("the client gets the time back, and a missed call is followed by a human question", () => {
  const time = parseLeadCallbackTime("tomorrow at 10", MONDAY_11PM_PT);
  assert.ok(time);
  assert.equal(buildCallbackConfirmSms({ name: "Andrii Kaprii", time }), "Great, Andrii! We'll call you tomorrow at 10:00 AM. Talk soon. - Rolan PRO");
  const missed = buildMissedCallSms({ name: "Andrii Kaprii" });
  assert.match(missed, /^Hi Andrii, this is Rolan PRO\. We just tried to reach you about your window film request\. No worries if you were busy\. What time works best for a quick call\? Just reply here\./);
  assert.match(missed, /Reply STOP to opt out\.$/);
  assert.ok(missed.length <= 320);
});

test("texts go out 8:00–20:00, and the next call after a missed one is in two hours or the next working morning", () => {
  assert.equal(isLeadContactHours(MONDAY_10AM_PT), true);
  assert.equal(isLeadContactHours(MONDAY_11PM_PT), false);
  assert.equal(isLeadContactHours(TUESDAY_6AM_PT), false);
  assert.equal(isLeadContactHours(new Date("2026-11-10T03:30:00.000Z")), true, "Monday 19:30");
  assert.equal(missedCallRetryAt(MONDAY_10AM_PT).toISOString(), "2026-11-09T20:00:00.000Z");
  // Monday 17:00 + 2 h is after the office closes: Tuesday 8:00.
  assert.equal(missedCallRetryAt(new Date("2026-11-10T01:00:00.000Z")).toISOString(), "2026-11-10T16:00:00.000Z");
});

test("STOP from a client is not a time and stops the automatic texts", () => {
  for (const body of ["STOP", "stop", " Stop. ", "UNSUBSCRIBE", "cancel", "стоп"]) assert.equal(isLeadStopReply(body), true, body);
  for (const body of ["don't stop by before 10", "call me at 10", "stop calling me at 9am", ""]) assert.equal(isLeadStopReply(body), false, body);
});

// The wiring is on the server (needs the database), so the rule is pinned in the source.
test("a reply with a time puts a consultation task and confirms; «Не дозвонились» texts the client and sets a call-back", async () => {
  const { readFile } = await import("node:fs/promises");
  const server = await readFile(new URL("./lead-first-touch.ts", import.meta.url), "utf8");
  const reply = server.slice(server.indexOf("export async function handleLeadSmsReply"), server.indexOf("export async function handleLeadMissedCall"));
  assert.match(reply, /isLeadStopReply\(body\) \? null : parseLeadCallbackTime\(body, now\)/);
  assert.match(reply, /source: "lead_callback_task"/);
  assert.match(reply, /dueAt: time\.at, responsibleId: settings\.taskResponsibleId/);
  assert.match(reply, /buildCallbackConfirmSms\(\{ name: lead\.name, time \}\)/);
  const missed = server.slice(server.indexOf("export async function handleLeadMissedCall"));
  assert.match(missed, /!isLeadContactHours\(now\)\) sms = "quiet_hours"/);
  assert.match(missed, /else if \(await websiteServiceSmsBlocked\(lead\.phone\)\) sms = "stopped";/);
  assert.match(missed, /if \(stopped\) sms = "stopped";\s+else if \(!texted\) sms = "no_consent";/);
  assert.match(missed, /sent\.length >= LEAD_MISSED_CALL_SMS_LIMIT\) sms = "limit"/);
  assert.match(missed, /source: "lead_missed_call_task"/);
  assert.match(missed, /dueAt: retryAt/);
  const route = await readFile(new URL("../../../app/api/v1/leads/[leadId]/route.ts", import.meta.url), "utf8");
  assert.match(route, /missedCall: tagChanged && body\.contact_tag === "NOT_REACHED"/);
  assert.match(route, /if \(lead\.missedCall\) await handleLeadMissedCall\(/);
  // The Messenger bot's «call me tomorrow at 10» is a consultation task too.
  const callback = server.slice(server.indexOf("export async function notifyLeadCallbackRequest"));
  assert.match(callback, /const time = parseLeadCallbackTime\(said, now\);/);
  assert.match(callback, /dueAt: time \? time\.at : leadTaskDueAt\(now\), responsibleId: settings\.taskResponsibleId/);
});

// Owner, 2026-12-10: «сгенерируй форму из CRM, чтобы внедрить её на сайт: клиент написал время для звонка, а CRM
// не передала это, а заявка пришла».
test("the site form offers working half-hour slots in Los Angeles and its choice comes back as a time", () => {
  // Monday 10:00: today from 10:30, a week ahead without Sunday.
  const days = leadCallTimeOptions(MONDAY_10AM_PT);
  assert.equal(days.map((day) => day.label).join(" | "), "Today, Nov 9 | Tomorrow, Nov 10 | Wednesday, Nov 11 | Thursday, Nov 12 | Friday, Nov 13 | Saturday, Nov 14");
  assert.equal(days[0].times[0].label, "10:30 AM");
  assert.equal(days[0].times.at(-1)?.label, "5:30 PM");
  assert.equal(days[1].value, "2026-11-10");
  assert.equal(days[1].times[0].value, "08:00");
  assert.equal(days[1].times.length, 20);
  // Monday 23:00: today has no slots left, so the list starts with tomorrow.
  assert.equal(leadCallTimeOptions(MONDAY_11PM_PT)[0].label, "Tomorrow, Nov 10");

  const chosen = leadCallTimeFromForm("2026-11-10T10:00", MONDAY_11PM_PT);
  assert.equal(chosen?.at.toISOString(), "2026-11-10T18:00:00.000Z");
  assert.equal(`${chosen?.dayLabel} at ${chosen?.timeLabel}`, "tomorrow at 10:00 AM");
  assert.equal(leadCallTimeFromForm("2026-11-12T15:30", MONDAY_10AM_PT)?.dayLabel, "on Thursday");
  assert.equal(leadCallTimeFromForm("2026-11-09T14:00", MONDAY_10AM_PT)?.dayLabel, "today");
  // Every slot the form offers is accepted back.
  for (const day of days) for (const slot of day.times) assert.ok(leadCallTimeFromForm(`${day.value}T${slot.value}`, MONDAY_10AM_PT), `${day.value}T${slot.value}`);
  // Not a slot of the form: the past, a Sunday, night, a quarter hour, far ahead, rubbish.
  for (const value of ["2026-11-09T09:00", "2026-11-15T10:00", "2026-11-10T07:30", "2026-11-10T18:00", "2026-11-10T10:15", "2026-12-25T10:00", "2026-02-31T10:00", "tomorrow", "", null, 10]) {
    assert.equal(leadCallTimeFromForm(value, MONDAY_10AM_PT), null, String(value));
  }
});

test("a time in the text of a request counts only when the text asks for a call", () => {
  assert.equal(leadCallTimeFromMessage("Please call me tomorrow at 10", MONDAY_11PM_PT)?.at.toISOString(), "2026-11-10T18:00:00.000Z");
  assert.equal(leadCallTimeFromMessage("Позвоните мне завтра в 10", MONDAY_11PM_PT)?.at.toISOString(), "2026-11-10T18:00:00.000Z");
  for (const text of ["The sun hits the living room at 3 pm", "12 windows, need it done before 5pm friday", "", null, "call me"]) assert.equal(leadCallTimeFromMessage(text, MONDAY_11PM_PT), null, String(text));
  assert.equal(
    buildLeadCallTimeSms({ name: "Andrii Kaprii", time: { dayLabel: "tomorrow", timeLabel: "10:00 AM" } }),
    "Hi Andrii, thank you for your interest in Rolan PRO window film! We got your request and will call you tomorrow at 10:00 AM. If another time is better, just reply here. Reply STOP to opt out.",
  );
});

test("the form's time reaches the first touch from both site routes", async () => {
  const { readFile } = await import("node:fs/promises");
  const read = (path: string) => readFile(new URL(path, import.meta.url), "utf8");
  const server = await read("./lead-first-touch.ts");
  assert.match(server, /input\.callTime\s+\? buildLeadCallTimeSms\(\{ name: input\.name, time: input\.callTime \}\)/);
  assert.match(server, /task = callTime\s+\? await addLeadFollowUpTask\(\{\s+leadId: input\.leadId, source: "lead_callback_task"/);
  assert.match(server, /dueAt: callTime\.at, responsibleId: settings\.taskResponsibleId/);
  const form = await read("../../../app/api/public/site-leads/route.ts");
  assert.match(form, /leadCallTimeFromForm\(body\?\.callTime, requestedAt\) \?\? leadCallTimeFromMessage\(message, requestedAt\)/);
  assert.match(form, /channel: "website", smsConsent, clientReply, callTime \}/);
  assert.match(form, /if \(body\?\.company\?\.trim\(\)\) return apiSuccess\(\{ lead_id: null/);
  const site = await read("../../../app/api/v1/integrations/website/leads/route.ts");
  assert.match(site, /callTime: leadCallTimeFromForm\(body\.preferred_call_time\) \?\? leadCallTimeFromMessage\(body\.notes\)/);
  const page = await read("../../../app/lead-form/lead-form.tsx");
  assert.match(page, /callTime: day && chosenTime \? `\$\{day\}T\$\{chosenTime\}` : ""/);
  assert.match(page, /consentSource: "website_form"/);
});
