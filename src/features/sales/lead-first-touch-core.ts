export const LEAD_WELCOME_SMS_ACTION = "lead.welcome_sms";
export const LEAD_SMS_REPLY_ACTION = "lead.sms_reply";
export const COMPANY_PHONE_DISPLAY = "(424) 325-0512";
const TIME_ZONE = "America/Los_Angeles";

export type LeadFirstTouchChannel = "meta_lead_ads" | "facebook_messenger" | "website";

/** Office hours in Los Angeles: Monday–Saturday, 08:00–18:00. */
export function isLeadBusinessHours(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: TIME_ZONE,
      weekday: "short",
      hour: "numeric",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  return parts.weekday !== "Sun" && Number(parts.hour) >= 8 && Number(parts.hour) < 18;
}

function nextBusinessDayLabel(now: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: TIME_ZONE, weekday: "short", hour: "numeric", hourCycle: "h23" })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  const hour = Number(parts.hour);
  if (parts.weekday === "Sat" && hour >= 18) return "Monday";
  if (parts.weekday === "Sun") return "Monday";
  return hour < 8 ? "today" : "tomorrow";
}

export function buildLeadWelcomeSms(input: {
  name: string;
  channel: LeadFirstTouchChannel;
  now?: Date;
  companyPhone?: string;
}) {
  const now = input.now ?? new Date();
  const phone = input.companyPhone || COMPANY_PHONE_DISPLAY;
  const first = input.name.trim().split(/\s+/)[0] || "there";
  const greeting = `Hi ${first}, thank you for your interest in Rolan PRO window film!`;
  const optOut = "Reply STOP to opt out.";

  if (input.channel === "facebook_messenger") {
    return `${greeting} We received your request and will text your visit details from this number. Questions? Call ${phone}. ${optOut}`;
  }
  if (isLeadBusinessHours(now)) {
    return `${greeting} Our manager will call you shortly from ${phone}. Prefer a specific time? Just reply here. ${optOut}`;
  }
  const day = nextBusinessDayLabel(now);
  return `${greeting} Our office is closed right now, but your request is saved. What time ${day} is best for our manager to give you a quick call? Just reply with a time. ${optOut}`;
}

// ---------------------------------------------------------------------------
// Auto-reply to a new lead + a task for the manager.
// Owner, 2026-12-08: «Лид прошёл — клиенту сразу ответ "спасибо, что написали, мы завтра с вами свяжемся",
// и менеджеру задача — это автоматически должно быть». The texts and the switches live in CRM settings
// (Настройки → Автосвязь с клиентами → «Ответ новому лиду»), stored as `settings.leadAutoReply` of the
// working CRM. An empty text means the default below.
// ---------------------------------------------------------------------------

export const LEAD_AUTO_EMAIL_ACTION = "lead.auto_reply_email";
export const LEAD_AUTO_TASK_ACTION = "lead.auto_task";

export type LeadAutoReplySettings = {
  /** Master switch: off = nothing goes to the client and no task is made (the bell notice stays). */
  enabled: boolean;
  smsEnabled: boolean;
  smsText: string;
  emailEnabled: boolean;
  emailSubject: string;
  emailBody: string;
  taskEnabled: boolean;
  /** Working-CRM user id of the person who gets the task; empty = the first active manager, else the owner. */
  taskResponsibleId: string;
  /** The phone number written into the texts as {phone}. */
  companyPhone: string;
};

export const LEAD_AUTO_REPLY_DEFAULTS: LeadAutoReplySettings = {
  enabled: true,
  smsEnabled: true,
  smsText:
    "Hi {name}, thank you for reaching out to Rolan PRO! We received your request and our manager will contact you {when}. Questions? Call {phone}. Reply STOP to opt out.",
  emailEnabled: true,
  emailSubject: "Thank you for contacting Rolan PRO",
  emailBody: [
    "Hi {name},",
    "",
    "Thank you for reaching out to Rolan PRO! We received your request, and our manager will contact you {when}.",
    "",
    "If you have any questions in the meantime, just reply to this email or call us at {phone}.",
    "",
    "Rolan PRO Window Film",
    "{phone} · info@rolan-pro.com",
  ].join("\n"),
  taskEnabled: true,
  taskResponsibleId: "",
  companyPhone: COMPANY_PHONE_DISPLAY,
};

const str = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const flag = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);

/** Saved settings over the defaults; anything missing or empty falls back to the default. */
export function normalizeLeadAutoReplySettings(raw: unknown): LeadAutoReplySettings {
  const value = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const d = LEAD_AUTO_REPLY_DEFAULTS;
  return {
    enabled: flag(value.enabled, d.enabled),
    smsEnabled: flag(value.smsEnabled, d.smsEnabled),
    smsText: str(value.smsText, 640) || d.smsText,
    emailEnabled: flag(value.emailEnabled, d.emailEnabled),
    emailSubject: str(value.emailSubject, 200) || d.emailSubject,
    emailBody: str(value.emailBody, 4000) || d.emailBody,
    taskEnabled: flag(value.taskEnabled, d.taskEnabled),
    taskResponsibleId: str(value.taskResponsibleId, 80),
    companyPhone: str(value.companyPhone, 40) || d.companyPhone,
  };
}

function laParts(now: Date) {
  return Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: TIME_ZONE, weekday: "short", hour: "numeric", hourCycle: "h23" })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
}

/**
 * {when} in the texts: «shortly» in office hours; outside them the next working morning —
 * «this morning» before 8:00, «on Monday» on Saturday evening and Sunday, otherwise «tomorrow».
 */
export function leadContactWhen(now = new Date()) {
  if (isLeadBusinessHours(now)) return "shortly";
  const parts = laParts(now);
  const hour = Number(parts.hour);
  if (parts.weekday === "Sun" || (parts.weekday === "Sat" && hour >= 18)) return "on Monday";
  return hour < 8 ? "this morning" : "tomorrow";
}

/**
 * The first SMS to a new lead. Owner, 2026-12-10: «первое касание — автоматическое SMS с приветствием… и там
 * спрашивать, в какое время вам можно позвонить завтра, если заявка пришла в нерабочее время». The standard
 * text does exactly that (buildLeadWelcomeSms): in office hours the manager calls shortly, outside them the
 * client is asked for a time. A text the owner wrote in Настройки replaces the standard one as it is.
 */
export function leadWelcomeSmsBody(
  settings: Pick<LeadAutoReplySettings, "smsText" | "companyPhone">,
  input: { name: string; channel: LeadFirstTouchChannel; now?: Date },
) {
  const own = settings.smsText.trim() && settings.smsText.trim() !== LEAD_AUTO_REPLY_DEFAULTS.smsText;
  if (input.channel === "facebook_messenger" || !own) {
    return buildLeadWelcomeSms({ name: input.name, channel: input.channel, now: input.now, companyPhone: settings.companyPhone });
  }
  return renderLeadAutoReply(settings.smsText, { name: input.name, now: input.now, companyPhone: settings.companyPhone });
}
export function renderLeadAutoReply(template: string, input: { name: string; now?: Date; companyPhone: string }) {
  const first = input.name.trim().split(/\s+/)[0] || "there";
  const when = leadContactWhen(input.now ?? new Date());
  return template
    .replace(/\{name\}/g, first)
    .replace(/\{when\}/g, when)
    .replace(/\{phone\}/g, input.companyPhone);
}

/** Wall-clock parts of an instant in Los Angeles. */
function laWall(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short" }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return { y: Number(get("year")), m: Number(get("month")), d: Number(get("day")), hour: Number(get("hour")), minute: Number(get("minute")), weekday: get("weekday") };
}

/** The instant of a Los Angeles wall-clock time (handles daylight saving). */
function laInstant(y: number, m: number, d: number, hour: number, minute = 0) {
  const asUtc = Date.UTC(y, m - 1, d, hour, minute);
  let guess = asUtc;
  for (let pass = 0; pass < 2; pass++) {
    const wall = laWall(new Date(guess));
    const shownAsUtc = Date.UTC(wall.y, wall.m - 1, wall.d, wall.hour, new Date(guess).getUTCMinutes());
    guess = asUtc - (shownAsUtc - guess);
  }
  return new Date(guess);
}

/**
 * When the manager's task is due: 15 minutes from now in office hours (first answer within minutes),
 * otherwise 8:00 of the next working morning (Mon–Sat), when the managers come in.
 */
export function leadTaskDueAt(now = new Date()) {
  if (isLeadBusinessHours(now)) return new Date(now.getTime() + 15 * 60 * 1000);
  const wall = laWall(now);
  let day = Date.UTC(wall.y, wall.m - 1, wall.d);
  if (wall.hour >= 8) day += 24 * 3600 * 1000;
  // Skip Sunday.
  if (new Date(day).getUTCDay() === 0) day += 24 * 3600 * 1000;
  const date = new Date(day);
  return laInstant(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), 8, 0);
}

// ---------------------------------------------------------------------------
// The line of contacts after the first SMS. Owner, 2026-12-10: «если клиент отвечает „позвоните мне завтра
// в 10“ — это значит консультация, и ставится задача менеджеру, кто на первичке. Если клиент не ответил на
// звонок, система пишет как человек: „понимаем, что вы могли быть заняты, мы готовы перезвонить в любое
// другое удобное для вас время“. Мы не должны клиента отпускать».
// ---------------------------------------------------------------------------

export const LEAD_CALLBACK_TASK_ACTION = "lead.callback_task";
export const LEAD_CALLBACK_CONFIRM_ACTION = "lead.callback_confirm_sms";
export const LEAD_MISSED_CALL_SMS_ACTION = "lead.missed_call_sms";
/** A client is texted about a missed call at most this many times; after that only a person writes. */
export const LEAD_MISSED_CALL_SMS_LIMIT = 3;

/** «STOP», «unsubscribe», «cancel» — the client asked not to be texted. */
export function isLeadStopReply(body: string) {
  return /^\s*(stop|stopall|unsubscribe|cancel|end|quit|стоп)\s*[.!]*\s*$/i.test(String(body || ""));
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

export type LeadCallbackTime = {
  at: Date;
  /** «today», «tomorrow» or «on Monday» — for the confirmation to the client. */
  dayLabel: string;
  /** «10:00 AM» in Los Angeles. */
  timeLabel: string;
};

/**
 * The time a client names in a reply to our SMS — «call me tomorrow at 10», «3pm works», «monday morning» —
 * as an instant in Los Angeles. Null when the message names no time: a bare number («12 windows») is not one,
 * so a time needs am/pm, minutes, a word like «at» / «after», or a day next to it. Without am/pm the hour is
 * read as a working one: 8–11 in the morning, 12–7 in the afternoon.
 */
export function parseLeadCallbackTime(body: string, now = new Date()): LeadCallbackTime | null {
  // Words are matched between spaces, not with \b: \b does not see Cyrillic letters.
  const text = ` ${String(body || "").toLowerCase().replace(/[,.!?;()]/g, " ").replace(/\s+/g, " ").trim()} `;
  if (text.length > 400) return null;
  const has = (words: string) => new RegExp(`(?<=\\s)(?:${words})(?=\\s)`).test(text);
  const wall = laWall(now);
  const today = Date.UTC(wall.y, wall.m - 1, wall.d);
  const nowMinutes = wall.hour * 60 + now.getUTCMinutes();

  let dayOffset: number | null = null;
  if (has("tomorrow|tmrw|tmr|завтра")) dayOffset = 1;
  else if (has("today|tonight|сегодня")) dayOffset = 0;
  else {
    const named = WEEKDAYS.findIndex((day) => has(`${day}|${day.slice(0, 3)}`));
    if (named >= 0) {
      const current = new Date(today).getUTCDay();
      dayOffset = (named - current + 7) % 7 || 7;
    }
  }

  const asksForCall = /(?<=\s)(call|phone|ring|позвон|звон|набер)/.test(text);
  const shortMessage = text.trim().split(" ").length <= 3;
  let hour: number | null = null;
  let minute = 0;
  const clock = /(?:(?<=\s)(at|@|around|after|before|в|после|до)\s+)?(?<=\s)(\d{1,2})(?::([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)?(?=\s)/g;
  let match: RegExpExecArray | null;
  while ((match = clock.exec(text))) {
    const lead = match[1];
    const value = Number(match[2]);
    const meridiem = (match[4] || "").replace(/\./g, "");
    const hasMinutes = match[3] !== undefined;
    // «12 windows», «3 rooms», «5 sq ft» are a count, not a time.
    if (!meridiem && !hasMinutes && COUNTED_THINGS.test(text.slice(clock.lastIndex))) continue;
    // A bare number is a time only next to «at» / «after», or next to a day in a message about a call.
    if (!meridiem && !hasMinutes && !lead && (dayOffset === null || !(asksForCall || shortMessage))) continue;
    if (value > 23 || (meridiem && (value < 1 || value > 12))) continue;
    let h = value;
    if (meridiem === "pm" && h < 12) h += 12;
    else if (meridiem === "am" && h === 12) h = 0;
    else if (!meridiem && h >= 1 && h <= 7) h += 12;
    hour = h;
    minute = hasMinutes ? Number(match[3]) : 0;
    break;
  }
  if (hour === null) {
    if (has("noon")) hour = 12;
    else if (has("morning|утром")) hour = 9;
    else if (has("afternoon|днём|днем")) hour = 14;
    else if (has("evening|вечером")) hour = 17;
  }
  // A call is promised only for a time a manager can keep: 7:00–21:00. Anything else is left to a person.
  if (hour === null || hour < 7 || hour > 21 || (hour === 21 && minute > 0)) return null;

  if (dayOffset === null) dayOffset = hour * 60 + minute > nowMinutes + 5 ? 0 : 1;
  const day = new Date(today + dayOffset * 24 * 3600 * 1000);
  const at = laInstant(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), hour, minute);
  if (at.getTime() <= now.getTime()) return null;
  const weekday = WEEKDAYS[day.getUTCDay()];
  const dayLabel = dayOffset === 0 ? "today" : dayOffset === 1 ? "tomorrow" : `on ${weekday[0].toUpperCase()}${weekday.slice(1)}`;
  const shown = hour % 12 === 0 ? 12 : hour % 12;
  const timeLabel = `${shown}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
  return { at, dayLabel, timeLabel };
}

const COUNTED_THINGS = /^\s*(-\s*)?(windows?|doors?|rooms?|panels?|panes?|glass|pieces?|pcs|sq|sqft|ft|feet|foot|inch|inches|in|x|by|units?|offices?|floors?|stories|story|bedrooms?|cars?|%|k|years?|months?|weeks?|days?|hours?|minutes?|mins?|окон|окна|стекол|стёкол|комнат)(?=\s)/;

// ---------------------------------------------------------------------------
// The site form's own field «When should we call you?». Owner, 2026-12-10: «клиент написал время для звонка,
// а CRM не передала это, а заявка пришла» — the time must arrive as a time, not as words in a comment.
// ---------------------------------------------------------------------------

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** The form offers calls Mon–Sat, 8:00 AM – 5:30 PM Los Angeles, every half hour. */
const FORM_FIRST_HOUR = 8;
const FORM_LAST_HOUR = 17;
const FORM_DAYS_AHEAD = 7;

function describeCallTime(at: Date, now: Date): LeadCallbackTime {
  const wall = laWall(at);
  const today = laWall(now);
  const dayOffset = Math.round((Date.UTC(wall.y, wall.m - 1, wall.d) - Date.UTC(today.y, today.m - 1, today.d)) / (24 * 3600 * 1000));
  const weekday = WEEKDAYS[new Date(Date.UTC(wall.y, wall.m - 1, wall.d)).getUTCDay()];
  const dayLabel = dayOffset === 0 ? "today" : dayOffset === 1 ? "tomorrow" : `on ${weekday[0].toUpperCase()}${weekday.slice(1)}`;
  const shown = wall.hour % 12 === 0 ? 12 : wall.hour % 12;
  return { at, dayLabel, timeLabel: `${shown}:${String(wall.minute).padStart(2, "0")} ${wall.hour < 12 ? "AM" : "PM"}` };
}

/**
 * The days and half-hour slots the form shows, on the Los Angeles clock: from today (slots at least half an
 * hour ahead) for a week, without Sundays. `value` of a day + «T» + `value` of a slot is what the form sends.
 */
export function leadCallTimeOptions(now = new Date()) {
  const wall = laWall(now);
  const start = Date.UTC(wall.y, wall.m - 1, wall.d);
  const days: { value: string; label: string; times: { value: string; label: string }[] }[] = [];
  for (let offset = 0; offset < FORM_DAYS_AHEAD; offset++) {
    const day = new Date(start + offset * 24 * 3600 * 1000);
    if (day.getUTCDay() === 0) continue;
    const times: { value: string; label: string }[] = [];
    for (let hour = FORM_FIRST_HOUR; hour <= FORM_LAST_HOUR; hour++) {
      for (const minute of [0, 30]) {
        if (offset === 0 && hour * 60 + minute < wall.hour * 60 + wall.minute + 30) continue;
        const shown = hour % 12 === 0 ? 12 : hour % 12;
        times.push({ value: `${String(hour).padStart(2, "0")}:${minute ? "30" : "00"}`, label: `${shown}:${minute ? "30" : "00"} ${hour < 12 ? "AM" : "PM"}` });
      }
    }
    if (!times.length) continue;
    const weekday = WEEKDAYS[day.getUTCDay()];
    const date = `${MONTHS[day.getUTCMonth()]} ${day.getUTCDate()}`;
    const label = offset === 0 ? `Today, ${date}` : offset === 1 ? `Tomorrow, ${date}` : `${weekday[0].toUpperCase()}${weekday.slice(1)}, ${date}`;
    days.push({ value: `${day.getUTCFullYear()}-${String(day.getUTCMonth() + 1).padStart(2, "0")}-${String(day.getUTCDate()).padStart(2, "0")}`, label, times });
  }
  return days;
}

/**
 * The time the site form sent — «2026-12-11T10:00» on the Los Angeles clock. Only what the form itself can
 * offer is accepted (a working day, 8:00–17:30, on the half hour, ahead of now, within two weeks); anything
 * else is no time, and the lead goes the usual way.
 */
export function leadCallTimeFromForm(value: unknown, now = new Date()): LeadCallbackTime | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(typeof value === "string" ? value.trim() : "");
  if (!match) return null;
  const [y, m, d, hour, minute] = match.slice(1).map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31 || hour < FORM_FIRST_HOUR || hour > FORM_LAST_HOUR || (minute !== 0 && minute !== 30)) return null;
  const day = new Date(Date.UTC(y, m - 1, d));
  if (day.getUTCMonth() !== m - 1 || day.getUTCDay() === 0) return null;
  const at = laInstant(y, m, d, hour, minute);
  if (at.getTime() <= now.getTime() || at.getTime() - now.getTime() > 14 * 24 * 3600 * 1000) return null;
  return describeCallTime(at, now);
}

/**
 * A time written in the free text of a request («please call me tomorrow at 10»). The text is about the
 * windows, not about the call, so a time is taken only from a text that asks for a call.
 */
export function leadCallTimeFromMessage(message: unknown, now = new Date()): LeadCallbackTime | null {
  const text = typeof message === "string" ? message : "";
  if (!/(^|[^a-zа-яё])(call|phone|ring|позвон|перезвон|звон|набер)/i.test(text)) return null;
  return parseLeadCallbackTime(text, now);
}

/** The first SMS to a lead who chose a time in the form: the time comes back, so he knows it was read. */
export function buildLeadCallTimeSms(input: { name: string; time: Pick<LeadCallbackTime, "dayLabel" | "timeLabel"> }) {
  const first = input.name.trim().split(/\s+/)[0] || "there";
  return `Hi ${first}, thank you for your interest in Rolan PRO window film! We got your request and will call you ${input.time.dayLabel} at ${input.time.timeLabel}. If another time is better, just reply here. Reply STOP to opt out.`;
}

/** «Great, Anna! We'll call you tomorrow at 10:00 AM.» — the client sees that the time was understood. */
export function buildCallbackConfirmSms(input: { name: string; time: Pick<LeadCallbackTime, "dayLabel" | "timeLabel"> }) {
  const first = input.name.trim().split(/\s+/)[0] || "there";
  return `Great, ${first}! We'll call you ${input.time.dayLabel} at ${input.time.timeLabel}. Talk soon. - Rolan PRO`;
}

/** After a call nobody answered: written the way a person would, with one question. */
export function buildMissedCallSms(input: { name: string }) {
  const first = input.name.trim().split(/\s+/)[0] || "there";
  return `Hi ${first}, this is Rolan PRO. We just tried to reach you about your window film request. No worries if you were busy. What time works best for a quick call? Just reply here. Reply STOP to opt out.`;
}

/** Texts to a client go out between 8:00 and 20:00 in Los Angeles, any day. */
export function isLeadContactHours(now = new Date()) {
  const hour = laWall(now).hour;
  return hour >= 8 && hour < 20;
}

/** The next call after one nobody answered: in two hours, inside office hours — otherwise the next working morning. */
export function missedCallRetryAt(now = new Date()) {
  const later = new Date(now.getTime() + 2 * 60 * 60 * 1000);
  return isLeadBusinessHours(later) ? later : leadTaskDueAt(later);
}

export function looksLikeEmail(value: string | null | undefined) {
  const email = (value ?? "").trim();
  return /^[^\s@<>"'`,;]+@[^\s@<>"'`,;]+\.[^\s@<>"'`,;]+$/.test(email) && email.length <= 191;
}

/**
 * The holiday greeting in the auto-reply email (Настройки → «Праздничное оформление»): one line put just
 * above the «Rolan PRO» signature, or at the end when the owner's own text has no such line. No line, no
 * change. The SMS stays plain: an emoji would switch it to UCS-2 and make every message cost more.
 */
export function withHolidayLine(body: string, line: string | null | undefined) {
  const greeting = (line ?? "").trim();
  if (!greeting) return body;
  const lines = body.split("\n");
  const signature = lines.findIndex((item, index) => index > 0 && /^\s*rolan\s*pro\b/i.test(item));
  if (signature === -1) return `${body.replace(/\s+$/, "")}\n\n${greeting}`;
  lines.splice(signature, 0, greeting, "");
  return lines.join("\n");
}
