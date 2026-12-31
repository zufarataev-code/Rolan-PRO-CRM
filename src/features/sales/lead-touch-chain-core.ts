// «15 касаний» (Owner, 2026-12-23: «Одобряю» — the chain and its texts, and that after STOP even Danil's calls stop).
// One chain from the lead to a booked measurement: SMS, email and Danil's calls work as one team and keep the client
// until he books, declines or writes STOP. Plan: Claude Doc «15 касаний и умная воронка RolanPRO».
// Touches 1–4 already exist (welcome SMS/email, the call task, the SMS after a missed call); this file adds the
// counter for all of them and touches 5–15. Pure: no database, no clock of its own — everything is passed in.
import { createHmac, timingSafeEqual } from "node:crypto";

export const LEAD_CHAIN_TOUCH_ACTION = "lead.chain_touch";
export const LEAD_CHAIN_SKIPPED_ACTION = "lead.chain_skipped";
export const LEAD_CHAIN_STOPPED_ACTION = "lead.chain_stopped";
export const LEAD_EMAIL_UNSUBSCRIBED_ACTION = "lead.email_unsubscribed";
export const LEAD_CHAIN_TASK_SOURCE = "lead_chain_task";
/** Every task the CRM puts on a lead to call the client. STOP and a decline close them all. */
export const LEAD_CALL_TASK_SOURCES = ["lead_auto_task", "lead_missed_call_task", "lead_callback_task", LEAD_CHAIN_TASK_SOURCE, "lead_recall_task"] as const;
export const LEAD_CHAIN_TOTAL = 15;
/** The text the Messenger bot (Gene) writes into the lead's notes when the client asks not to be messaged. */
export const MESSENGER_STOP_MARK = "STOP: the customer asked in Messenger not to be messaged";

const TIME_ZONE = "America/Los_Angeles";
const DAY_MS = 86_400_000;
const PAUSE_AFTER_REPLY_MS = 2 * DAY_MS;
/** A lead older than this is no longer in the chain (the chain is 30 days long). */
export const LEAD_CHAIN_MAX_AGE_DAYS = 45;

export type ChainChannel = "sms" | "email" | "call";
export type ChainStopReason = "stop" | "booked" | "declined" | "finished" | "manual";

// ---------------------------------------------------------------------------
// Settings: Настройки → Автосвязь с клиентами → «15 касаний». Stored as `settings.leadTouchChain` of the working CRM.
// ---------------------------------------------------------------------------

export type LeadTouchChainSettings = {
  /** Master switch. Off: the worker does nothing and nothing is closed or sent. The counter in the card still shows. */
  enabled: boolean;
  /** «tasks»: every touch is a task for the manager with the ready text. «auto»: SMS and email go by themselves. */
  mode: "tasks" | "auto";
  /** Who gets the tasks; empty = the person of «Ответ новому лиду», else the first manager, else the owner. */
  taskResponsibleId: string;
  /** Who calls on touch 12 (Owner: «Данил или ты»); empty = the same person as every other task. */
  touch12CallerId: string;
  /** The company's postal address at the foot of every email. Empty = no automatic email, the touch becomes a task. */
  companyAddress: string;
  /** Online booking page for «pick a time»; empty = the email asks to reply with a good day instead. */
  bookingUrl: string;
  /** Page with photos of finished homes (touches 6 and 7); empty = the photo line is left out. */
  worksUrl: string;
  /** YYYY-MM-DD: only leads from this day on enter the chain. Set on the day the chain is turned on. */
  startFrom: string;
  companyPhone: string;
};

export const LEAD_TOUCH_CHAIN_DEFAULTS: LeadTouchChainSettings = {
  enabled: false,
  mode: "tasks",
  taskResponsibleId: "",
  touch12CallerId: "",
  companyAddress: "",
  bookingUrl: "",
  worksUrl: "",
  startFrom: "",
  companyPhone: "(424) 325-0512",
};

function str(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function httpsUrl(value: unknown) {
  const raw = str(value, 500);
  try {
    const url = new URL(raw);
    return url.protocol === "https:" ? url.toString() : "";
  } catch {
    return "";
  }
}

export function normalizeLeadTouchChainSettings(raw: unknown): LeadTouchChainSettings {
  const row = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const d = LEAD_TOUCH_CHAIN_DEFAULTS;
  return {
    enabled: row.enabled === true,
    mode: row.mode === "auto" ? "auto" : "tasks",
    taskResponsibleId: str(row.taskResponsibleId, 80),
    touch12CallerId: str(row.touch12CallerId, 80),
    companyAddress: str(row.companyAddress, 200).replace(/\s+/g, " "),
    bookingUrl: httpsUrl(row.bookingUrl),
    worksUrl: httpsUrl(row.worksUrl),
    startFrom: /^\d{4}-\d{2}-\d{2}$/.test(str(row.startFrom, 10)) ? str(row.startFrom, 10) : "",
    companyPhone: str(row.companyPhone, 40) || d.companyPhone,
  };
}

// ---------------------------------------------------------------------------
// Los Angeles clock.
// ---------------------------------------------------------------------------

function laParts(at: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "short", hourCycle: "h23",
    }).formatToParts(at).map((part) => [part.type, part.value]),
  );
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day), hour: Number(parts.hour), minute: Number(parts.minute), second: Number(parts.second), weekday: String(parts.weekday) };
}

/** YYYY-MM-DD of the Los Angeles day. */
export function laDay(at: Date) {
  const p = laParts(at);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

function addDays(day: string, days: number) {
  const [y, m, d] = day.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + days));
  return next.toISOString().slice(0, 10);
}

/** The instant of a Los Angeles wall-clock time on a day. */
export function laAt(day: string, hour: number, minute = 0) {
  const [y, m, d] = day.split("-").map(Number);
  const wall = Date.UTC(y, m - 1, d, hour, minute);
  const offset = (at: number) => {
    const p = laParts(new Date(at));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - at;
  };
  let at = wall - offset(wall);
  const second = offset(at);
  if (wall - second !== at) at = wall - second;
  return new Date(at);
}

function nthWeekday(year: number, month: number, weekday: number, n: number) {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
}

function lastWeekday(year: number, month: number, weekday: number) {
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const last = new Date(Date.UTC(year, month - 1, days)).getUTCDay();
  return days - ((last - weekday + 7) % 7);
}

/** US holidays when the chain stays quiet (Owner: «в воскресенье и праздники не пишем»). */
export function isQuietHoliday(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  const md = `${m}-${d}`;
  if (md === "1-1" || md === "7-4" || md === "12-25" || md === "12-24" || md === "12-31") return true;
  if (m === 5 && d === lastWeekday(y, 5, 1)) return true; // Memorial Day
  if (m === 9 && d === nthWeekday(y, 9, 1, 1)) return true; // Labor Day
  if (m === 11 && d === nthWeekday(y, 11, 4, 4)) return true; // Thanksgiving
  return false;
}

/** SMS and email: Mon–Sat 9:00–19:00. Calls: Mon–Sat 8:00–18:00. Never on Sunday or a holiday. */
export function inChainWindow(now: Date, channel: ChainChannel) {
  const p = laParts(now);
  if (p.weekday === "Sun" || isQuietHoliday(laDay(now))) return false;
  return channel === "call" ? p.hour >= 8 && p.hour < 18 : p.hour >= 9 && p.hour < 19;
}

/** The next moment the window opens, at most 10 days ahead. */
export function nextChainWindow(now: Date, channel: ChainChannel) {
  if (inChainWindow(now, channel)) return now;
  const open = channel === "call" ? 8 : 9;
  let day = laDay(now);
  for (let i = 0; i < 10; i++) {
    const at = laAt(day, open);
    if (at.getTime() > now.getTime() && inChainWindow(at, channel)) return at;
    day = addDays(day, 1);
  }
  return laAt(day, open);
}

// ---------------------------------------------------------------------------
// The 15 touches. Texts as approved on Dec 23 (English for clients in LA). No price anywhere.
// ---------------------------------------------------------------------------

export type ChainText = { name: string; area: string; phone: string; bookingUrl: string; worksUrl: string; caller: string };

export type LeadTouchStep = {
  n: number;
  /** Days after the lead's day (day 0) and the Los Angeles hour the touch is due. */
  day: number;
  hour: number;
  channel: ChainChannel;
  /** Who does it, as the plan says. */
  who: string;
  /** What the touch is for, in Russian, for the card and the task. */
  purpose: string;
  /** The worker of this file runs it; touches 1–4 are done by the first-touch code that already exists. */
  byChain: boolean;
  subject?: (t: ChainText) => string;
  text: (t: ChainText) => string;
};

const STOP_LINE = "Reply STOP to opt out.";
/** The email signature: «Danil, RolanPRO» (the manager's Latin first name), else «The RolanPRO team». */
const sign = (t: ChainText) => (t.caller ? `${t.caller}, RolanPRO` : "The RolanPRO team");
/** How the caller names himself in a script: his first name, else a gap he fills himself. */
const me = (t: ChainText) => t.caller || "[your name]";
const sms = (body: string) => `${body} ${STOP_LINE}`;
const pick = (t: ChainText) => (t.bookingUrl ? `Pick a time that suits you: ${t.bookingUrl}` : "Reply with a good day and we'll set it up.");

export const LEAD_TOUCH_STEPS: LeadTouchStep[] = [
  { n: 1, day: 0, hour: 0, channel: "sms", who: "авто", purpose: "Спасибо за заявку и первый вопрос про окна", byChain: false,
    text: (t) => sms(`Hi ${t.name}, thanks for your request to RolanPRO! So we can help faster: which windows are you thinking about, and what bothers you most, heat, glare or privacy? If you'd rather talk, just reply with a good time.`) },
  { n: 2, day: 0, hour: 0, channel: "sms", who: "бот", purpose: "Напоминание с простым вопросом (+2 часа)", byChain: false,
    text: (t) => sms(`Hi ${t.name}, just checking in from RolanPRO. Is it one room or the whole house? Even a quick photo of the windows helps.`) },
  { n: 3, day: 1, hour: 9, channel: "call", who: "Данил, задача", purpose: "Звонок: попытка голосом", byChain: false,
    text: (t) => `Hi ${t.name}, this is ${me(t)} from RolanPRO, about your window film request. Do you have a minute? Which windows are you thinking about?` },
  { n: 4, day: 1, hour: 9, channel: "sms", who: "авто", purpose: "SMS после пропущенного звонка", byChain: false,
    text: (t) => sms(`Hi ${t.name}, ${t.caller || "Our manager"} from RolanPRO just tried to call you. Totally understand if you were busy. If texting is easier, just reply here.`) },
  { n: 5, day: 2, hour: 10, channel: "sms", who: "бот", purpose: "Свободные окна на замер в их районе", byChain: true,
    text: (t) => sms(`Hi ${t.name}, we have free measurement slots in ${t.area} this week. Which day works for you?`) },
  { n: 6, day: 3, hour: 10, channel: "email", who: "авто", purpose: "Кто мы, фото работ, бесплатный замер", byChain: true,
    subject: () => "Your free window film visit",
    text: (t) => [
      `Hi ${t.name},`,
      "We are RolanPRO, a Los Angeles team that installs solar, safety, smart and decorative window films.",
      t.worksUrl ? `Here are a few homes we finished recently: ${t.worksUrl}` : "",
      "A free on-site visit takes about 30 minutes: we measure, show samples and give you an exact quote.",
      pick(t),
      sign(t),
    ].filter(Boolean).join("\n\n") },
  { n: 7, day: 5, hour: 10, channel: "email", who: "авто", purpose: "Похожий объект до и после", byChain: true,
    subject: () => "A home like yours, before and after",
    text: (t) => [
      `Hi ${t.name},`,
      t.worksUrl ? `Here is recent work similar to yours, real photos before and after: ${t.worksUrl}` : "We recently finished a home much like yours, and the difference before and after is easy to see in person.",
      "If you'd like the same, reply with a good day for a free visit.",
      sign(t),
    ].join("\n\n") },
  { n: 8, day: 6, hour: 14, channel: "call", who: "Данил, задача", purpose: "Вторая попытка голосом, голосовое если не взял", byChain: true,
    text: (t) => `Voicemail: Hi ${t.name}, this is ${me(t)} from RolanPRO, calling about your window film request. Call or text me back at ${t.phone}. Thank you!` },
  { n: 9, day: 7, hour: 10, channel: "sms", who: "авто", purpose: "Ответ одной цифрой: позвоните, позже, не актуально", byChain: true,
    text: (t) => sms(`Hi ${t.name}, quick question from RolanPRO: is window film still on your list? Reply 1 to get a call, 2 for later, 3 if not needed.`) },
  { n: 10, day: 10, hour: 10, channel: "email", who: "авто", purpose: "От чего зависит цена, точная только на замере", byChain: true,
    subject: () => "How much does window film cost?",
    text: (t) => [
      `Hi ${t.name},`,
      "The honest answer: it depends on the size of the glass, the film you choose and how easy the windows are to reach. That's why we measure first.",
      "The visit is free, takes about 30 minutes, and you get an exact quote with no obligation.",
      pick(t),
      sign(t),
    ].join("\n\n") },
  { n: 11, day: 14, hour: 10, channel: "sms", who: "бот", purpose: "Сезонный повод: жара, блики, приватность", byChain: true,
    text: (t) => sms(`Hi ${t.name}, sunny days are coming. Window film keeps rooms cooler and cuts glare. Want a free visit to measure your windows?`) },
  { n: 12, day: 18, hour: 11, channel: "call", who: "Данил или Зуфар (настройка)", purpose: "Последняя попытка голосом", byChain: true,
    text: (t) => `Hi ${t.name}, this is ${me(t)} from RolanPRO. I wanted to check if window film is still something you're thinking about. If it helps, we can come for a free 30-minute visit at a time that suits you.` },
  { n: 13, day: 21, hour: 10, channel: "sms", who: "бот", purpose: "Предложить фото похожих домов рядом", byChain: true,
    text: (t) => sms(`Hi ${t.name}, would it help to see a few homes near you with similar windows? Reply YES and we'll send photos.`) },
  { n: 14, day: 25, hour: 10, channel: "email", who: "авто", purpose: "Польза: как выбрать плёнку", byChain: true,
    subject: () => "How to choose window film in 2 minutes",
    text: (t) => [
      `Hi ${t.name},`,
      "A short guide: solar film keeps heat out, safety film holds glass together, smart film turns clear or private in one tap, decorative film adds privacy with style.",
      t.bookingUrl ? `Not sure which fits? Reply and we'll help, or book a free visit: ${t.bookingUrl}` : "Not sure which fits? Reply and we'll help, or book a free visit.",
      sign(t),
    ].join("\n\n") },
  { n: 15, day: 30, hour: 10, channel: "email", who: "авто", purpose: "«Закрыть заявку или оставить?»", byChain: true,
    subject: () => "Should I close your request?",
    text: (t) => [
      `Hi ${t.name},`,
      "I've reached out a few times and don't want to bother you. Should I close your request, or keep it open for later? A one-word reply is perfect.",
      sign(t),
    ].join("\n\n") },
];

export function chainStep(n: number) {
  return LEAD_TOUCH_STEPS.find((step) => step.n === n) ?? null;
}

/** The email foot (Owner-approved): «RolanPRO · {company address} · Unsubscribe: {link}». */
export function chainEmailFooter(address: string, unsubscribeUrl: string) {
  return `RolanPRO · ${address} · Unsubscribe: ${unsubscribeUrl}`;
}

export function renderChainText(step: LeadTouchStep, t: ChainText) {
  return { subject: step.subject?.(t) ?? "", body: step.text(t) };
}

export function chainFirstName(name: string | null | undefined) {
  const first = String(name ?? "").trim().split(/\s+/)[0] ?? "";
  return /^[\p{L}'-]{1,40}$/u.test(first) ? first : "there";
}

// ---------------------------------------------------------------------------
// Unsubscribe link: signed, not stored. It never expires (CAN-SPAM: works for at least 30 days after the mail).
// ---------------------------------------------------------------------------

const UNSUB_SCOPE = "lead-unsubscribe:v1:";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function unsubSignature(secret: string, leadId: string) {
  return createHmac("sha256", secret).update(UNSUB_SCOPE + leadId.toLowerCase()).digest("base64url").slice(0, 32);
}

export function signUnsubscribeToken(leadId: string, secret: string) {
  if (!UUID.test(leadId)) throw new Error("Bad lead id.");
  return `${leadId.toLowerCase()}.${unsubSignature(secret, leadId)}`;
}

export function verifyUnsubscribeToken(token: unknown, secret: string): string | null {
  if (typeof token !== "string" || token.length > 120) return null;
  const [leadId, sig, extra] = token.split(".");
  if (!leadId || !sig || extra !== undefined || !UUID.test(leadId)) return null;
  const expected = Buffer.from(unsubSignature(secret, leadId));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given) ? leadId.toLowerCase() : null;
}

// ---------------------------------------------------------------------------
// The lead's touch history: every message and call, one list, for the counter and the card.
// ---------------------------------------------------------------------------

export type ChainLog = { action: string; at: Date; message?: string | null; metadata?: unknown };

export type TouchEvent = {
  at: Date;
  direction: "out" | "in" | "system";
  channel: ChainChannel | "messenger" | "task" | "note";
  /** The touch number of the plan, when the event is one of the 15. */
  n?: number;
  label: string;
  /** «не ушло», «задача менеджеру», «авто»… */
  result?: string;
};

function meta(log: ChainLog): Record<string, unknown> {
  return log.metadata && typeof log.metadata === "object" && !Array.isArray(log.metadata) ? (log.metadata as Record<string, unknown>) : {};
}

const STOP_WORDS = /^\s*(stop|stopall|unsubscribe|cancel|end|quit|revoke|optout|opt out|стоп)\s*[.!]*\s*$/i;

function smsReplyBody(log: ChainLog) {
  return String(log.message ?? "").replace(/^Customer replied by SMS:\s*/i, "");
}

/**
 * Touch 9 asks for one digit (1 call, 2 later, 3 not needed). A bare «3» sent after touch 9 is a decline the chain
 * keeps: nothing more is sent and the call tasks close (Codex review on PR 925).
 */
export function touch9Declined(logs: ChainLog[]) {
  let lastTouch = 0;
  for (const log of [...logs].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    if (log.action === LEAD_CHAIN_TOUCH_ACTION) lastTouch = Number(meta(log).n) || lastTouch;
    if (log.action === "lead.sms_reply" && lastTouch === 9 && /^\s*3\s*[.!]?\s*$/.test(smsReplyBody(log))) return true;
  }
  return false;
}

export function isStopText(text: string) {
  return STOP_WORDS.test(text);
}

const REASON_RU: Record<ChainStopReason, string> = {
  stop: "клиент написал STOP или отписался",
  booked: "клиент записан / по лиду идёт работа",
  declined: "отказ",
  finished: "все 15 касаний сделаны",
  manual: "остановлена вручную",
};

export function stopReasonRu(reason: ChainStopReason) {
  return REASON_RU[reason];
}

function whenRu(at: Date) {
  return new Intl.DateTimeFormat("ru-RU", { timeZone: TIME_ZONE, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at).replace(".", "").replace(" в ", ", ");
}

export function touchEvents(logs: ChainLog[]): TouchEvent[] {
  const events: TouchEvent[] = [];
  for (const log of logs) {
    const m = meta(log);
    const failed = log.action.endsWith("_failed");
    const action = failed ? log.action.slice(0, -"_failed".length) : log.action;
    const result = failed ? "не ушло" : undefined;
    switch (action) {
      case "lead.welcome_sms": events.push({ at: log.at, direction: "out", channel: "sms", n: 1, label: "Приветственное SMS", result }); break;
      case "lead.auto_reply_email": events.push({ at: log.at, direction: "out", channel: "email", n: 1, label: "Письмо-автоответ", result }); break;
      case "lead.auto_task": events.push({ at: log.at, direction: "out", channel: "task", n: 3, label: "Задача: позвонить новому лиду", result: result ?? "задача менеджеру" }); break;
      case "lead.callback_task": events.push({ at: log.at, direction: "out", channel: "task", label: "Консультация во время клиента", result: result ?? "задача менеджеру" }); break;
      case "lead.callback_confirm_sms": events.push({ at: log.at, direction: "out", channel: "sms", label: "SMS: подтверждение времени звонка", result }); break;
      case "lead.missed_call_sms": events.push({ at: log.at, direction: "out", channel: "sms", n: 4, label: "SMS после пропущенного звонка", result }); break;
      case "lead.call_started": events.push({ at: log.at, direction: "out", channel: "call", label: "Звонок менеджера" }); break;
      case "lead.contact_tag_changed":
        if (m.contact_tag === "NOT_REACHED") events.push({ at: log.at, direction: "out", channel: "call", label: "Звонок: не дозвонились" });
        else if (m.contact_tag === "REACHED") events.push({ at: log.at, direction: "in", channel: "call", label: "Звонок: дозвонились" });
        break;
      case "lead.sms_reply": events.push({ at: log.at, direction: "in", channel: "sms", label: `Ответ клиента: «${smsReplyBody(log).slice(0, 80)}»` }); break;
      case "integration.facebook_messenger.lead":
      case "integration.facebook_messenger.booking":
        events.push({ at: log.at, direction: "in", channel: "messenger", label: "Сообщение в Messenger" }); break;
      case "lead.messenger_reply": events.push({ at: log.at, direction: "out", channel: "messenger", label: "Ответ менеджера в Messenger" }); break;
      case "lead.manager_sms": events.push({ at: log.at, direction: "out", channel: "sms", label: `SMS менеджера: «${String(m.text ?? "").slice(0, 80)}»`, result: result ?? (m.status === "scheduled" ? "уйдёт в часы для клиентов" : undefined) }); break;
      case "integration.facebook_messenger.booking_sms": events.push({ at: log.at, direction: "out", channel: "sms", label: "SMS с деталями визита", result }); break;
      case LEAD_CHAIN_TOUCH_ACTION: {
        const n = Number(m.n);
        const step = chainStep(n);
        const channel = (step?.channel ?? "task") as ChainChannel;
        const asTask = m.mode === "task";
        events.push({ at: log.at, direction: "out", channel: asTask ? "task" : channel, n: step ? n : undefined, label: step ? step.purpose : "Касание цепочки", result: result ?? (asTask ? "задача менеджеру" : "авто") });
        break;
      }
      case LEAD_EMAIL_UNSUBSCRIBED_ACTION: events.push({ at: log.at, direction: "in", channel: "email", label: "Отписался от писем" }); break;
      // «Перезвонить» (Owner, 2026-12-26): the client asked to be called at another time; until then no automatic message.
      case "lead.callback_scheduled": {
        const until = typeof m.until === "string" ? new Date(m.until) : null;
        const note = typeof m.note === "string" && m.note ? ` — «${m.note.slice(0, 80)}»` : "";
        events.push({ at: log.at, direction: "system", channel: "note", label: `Просил перезвонить${until && !Number.isNaN(until.getTime()) ? ` ${whenRu(until)}` : ""}${note}` });
        break;
      }
      case "lead.callback_done": events.push({ at: log.at, direction: "system", channel: "note", label: "Перезвонили, как договорились" }); break;
      case "lead.callback_cleared": events.push({ at: log.at, direction: "system", channel: "note", label: "Перезвон снят, автосообщения снова идут" }); break;
      case LEAD_CHAIN_STOPPED_ACTION: {
        const reason = String(m.reason ?? "manual") as ChainStopReason;
        events.push({ at: log.at, direction: "system", channel: "note", label: `Цепочка остановлена: ${REASON_RU[reason] ?? reason}` });
        break;
      }
      default: break;
    }
  }
  return events.sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** The highest touch number the lead has reached: done, or passed over by the chain. */
export function reachedStep(logs: ChainLog[]) {
  let reached = 0;
  for (const event of touchEvents(logs)) if (event.n && event.result !== "не ушло") reached = Math.max(reached, event.n);
  for (const log of logs) {
    if (log.action !== LEAD_CHAIN_SKIPPED_ACTION) continue;
    const steps = meta(log).steps;
    if (Array.isArray(steps)) for (const n of steps) if (Number.isInteger(n)) reached = Math.max(reached, Number(n));
  }
  return reached;
}

// ---------------------------------------------------------------------------
// Where the chain stands for one lead, and what is due now.
// ---------------------------------------------------------------------------

const BOOKED_STAGES = new Set(["PROJECT_CREATED", "CONSULTATION_SCHEDULED", "CONSULTATION_COMPLETED", "SURVEY_COMPLETED", "PROPOSAL_SENT", "CLOSED_WON"]);
const DECLINED_STAGES = new Set(["DISQUALIFIED", "CLOSED_LOST", "SPAM"]);

export function stageStopReason(stageCode: string | null | undefined): ChainStopReason | null {
  if (!stageCode) return null;
  if (BOOKED_STAGES.has(stageCode)) return "booked";
  if (DECLINED_STAGES.has(stageCode)) return "declined";
  return null;
}

export type ChainLead = {
  createdAt: Date;
  stageCode: string;
  contactTag: string | null;
  notes: string | null;
  hasPhone: boolean;
  hasEmail: boolean;
  /** The client ticked SMS consent, or we already texted him with it, or he texted us. */
  smsConsent: boolean;
  /** Twilio says the number sent STOP. */
  smsBlocked: boolean;
};

export type ChainState = {
  status: "off" | "not_in_chain" | "stopped" | "paused" | "waiting" | "due";
  reached: number;
  total: number;
  stopReason?: ChainStopReason;
  pausedUntil?: Date;
  /** Why the chain waits now, in Russian. */
  waitReason?: string;
  next?: { step: LeadTouchStep; dueAt: Date; sendAt: Date };
  /** Touches the chain passes over to reach the due one (no consent, no email, or out of date). */
  skipped: number[];
};

function stopFromLogs(lead: ChainLead, logs: ChainLog[]): ChainStopReason | null {
  if (lead.smsBlocked) return "stop";
  if (lead.notes && lead.notes.includes(MESSENGER_STOP_MARK)) return "stop";
  for (const log of logs) {
    if (log.action === LEAD_EMAIL_UNSUBSCRIBED_ACTION) return "stop";
    if (log.action === "lead.sms_reply" && isStopText(smsReplyBody(log))) return "stop";
  }
  if (touch9Declined(logs)) return "declined";
  const stage = stageStopReason(lead.stageCode);
  if (stage) return stage;
  const stopped = logs.filter((log) => log.action === LEAD_CHAIN_STOPPED_ACTION);
  const last = stopped[stopped.length - 1];
  if (last) {
    const reason = String(meta(last).reason ?? "manual");
    // A stage that was reopened after a decline lets the chain go on; STOP and a manual stop stay.
    if (reason === "stop" || reason === "manual") return reason;
  }
  return null;
}

function stepAvailable(step: LeadTouchStep, lead: ChainLead) {
  if (step.channel === "email") return lead.hasEmail;
  if (lead.contactTag === "WRONG_PHONE" || !lead.hasPhone) return false;
  return step.channel === "sms" ? lead.smsConsent : true;
}

const isMessage = (event: TouchEvent) => event.direction === "out" && (event.channel === "sms" || event.channel === "email") && event.result !== "не ушло";
const isTouch = (event: TouchEvent) => event.direction === "out" && event.channel !== "note" && event.result !== "не ушло";

/**
 * `callback`: the call-back the manager promised the client (Owner, 2026-12-26, «Перезвонить»). Until that time the
 * chain sends nothing; afterwards it goes on from the next touch, the others move by the same time.
 */
export function leadChainState(input: { settings: LeadTouchChainSettings; lead: ChainLead; logs: ChainLog[]; now: Date; callback?: { until: Date } | null }): ChainState {
  const { settings, lead, logs, now } = input;
  const reached = reachedStep(logs);
  const base = { reached, total: LEAD_CHAIN_TOTAL, skipped: [] as number[] };
  const leadDay = laDay(lead.createdAt);
  if (!settings.enabled) return { ...base, status: "off" };
  const stop = stopFromLogs(lead, logs);
  if (stop) return { ...base, status: "stopped", stopReason: stop };
  if (reached >= LEAD_CHAIN_TOTAL) return { ...base, status: "stopped", stopReason: "finished" };
  if ((settings.startFrom && leadDay < settings.startFrom) || now.getTime() - lead.createdAt.getTime() > LEAD_CHAIN_MAX_AGE_DAYS * DAY_MS) {
    return { ...base, status: "not_in_chain", waitReason: settings.startFrom && leadDay < settings.startFrom ? "заявка пришла до включения цепочки" : "заявке больше 45 дней" };
  }

  const events = touchEvents(logs);
  const lastOut = Math.max(0, ...events.filter((e) => e.direction === "out").map((e) => e.at.getTime()));
  const lastIn = Math.max(0, ...events.filter((e) => e.direction === "in").map((e) => e.at.getTime()));
  // The client answered after our last touch: live conversation, the chain waits two days, then goes on from there.
  const replyResume = lastIn > lastOut ? lastIn + PAUSE_AFTER_REPLY_MS : 0;
  const callbackAt = input.callback ? input.callback.until.getTime() : 0;
  const resumeAt = Math.max(replyResume, callbackAt);
  if (resumeAt > now.getTime()) {
    return { ...base, status: "paused", pausedUntil: new Date(resumeAt), waitReason: callbackAt >= replyResume ? "клиент просил перезвонить, автосообщения ждут" : "клиент ответил, идёт живой разговор" };
  }

  const ahead = LEAD_TOUCH_STEPS.filter((step) => step.byChain && step.n > reached);
  const available = ahead.filter((step) => stepAvailable(step, lead));
  const unavailable = ahead.filter((step) => !stepAvailable(step, lead)).map((step) => step.n);
  if (!available.length) return { ...base, status: "stopped", stopReason: "finished", skipped: unavailable };

  const origDue = (step: LeadTouchStep) => laAt(addDays(leadDay, step.day), step.hour);
  const shift = resumeAt ? Math.max(0, resumeAt - origDue(available[0]).getTime()) : 0;
  const dueOf = (step: LeadTouchStep) => new Date(origDue(step).getTime() + shift);
  const dueNow = available.filter((step) => dueOf(step).getTime() <= now.getTime());
  // Several due at once (the chain was just turned on, or a long pause): only the latest goes, the rest are passed.
  const step = dueNow.length ? dueNow[dueNow.length - 1] : available[0];
  const skipped = [...unavailable.filter((n) => n < step.n), ...dueNow.slice(0, -1).map((s) => s.n)].sort((a, b) => a - b);
  const dueAt = dueOf(step);
  if (!dueNow.length) return { ...base, status: "waiting", skipped, next: { step, dueAt, sendAt: nextChainWindow(dueAt, step.channel) } };

  // From day 2: at most one automatic message a day, and at most two touches a day with calls.
  const today = laDay(now);
  const todays = events.filter((event) => laDay(event.at) === today);
  const tomorrow = laAt(addDays(today, 1), step.channel === "call" ? 8 : 9);
  if (step.channel !== "call" && todays.filter(isMessage).length >= 1) {
    return { ...base, status: "waiting", skipped, waitReason: "сегодня клиенту уже писали", next: { step, dueAt, sendAt: nextChainWindow(tomorrow, step.channel) } };
  }
  if (todays.filter(isTouch).length >= 2) {
    return { ...base, status: "waiting", skipped, waitReason: "сегодня уже два касания", next: { step, dueAt, sendAt: nextChainWindow(tomorrow, step.channel) } };
  }
  if (!inChainWindow(now, step.channel)) {
    return { ...base, status: "waiting", skipped, waitReason: step.channel === "call" ? "звонки пн–сб 8:00–18:00" : "сообщения пн–сб 9:00–19:00", next: { step, dueAt, sendAt: nextChainWindow(now, step.channel) } };
  }
  return { ...base, status: "due", skipped, next: { step, dueAt, sendAt: now } };
}
