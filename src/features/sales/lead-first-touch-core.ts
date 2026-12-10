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
  return { y: Number(get("year")), m: Number(get("month")), d: Number(get("day")), hour: Number(get("hour")), weekday: get("weekday") };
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

export function looksLikeEmail(value: string | null | undefined) {
  const email = (value ?? "").trim();
  return /^[^\s@<>"'`,;]+@[^\s@<>"'`,;]+\.[^\s@<>"'`,;]+$/.test(email) && email.length <= 191;
}
