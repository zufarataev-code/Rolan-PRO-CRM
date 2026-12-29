import {
  applyAdReferral,
  bookingPayload,
  buildBusinessWindows,
  crmLeadPayload,
  formatSlot,
  isBusinessHours,
  knownLeadFacts,
  leadReadyForBooking,
  looksLikeCallbackTime,
  parseLeadFormMessage,
  readAdReferral,
  leadReadyForCrm,
  normalizeLeadData,
  normalizeLanguage,
  parseBookingPayload,
  shouldRestartBookedConversation,
  shouldUseQualificationPrompt,
  splitPhoneAndTime,
  startsNewBooking,
  type AdReferral,
  type CrmSlot,
  type LeadData,
} from "./booking";
import { CrmRequestError, postToCrm, type CrmEnv } from "./crm";
import { conversationKey, handleCrmRequest, saveBotMessageToCrm, saveWebhookToCrm } from "./inbox";
import { CONVERSATION_RULES, FALLBACK_PROMPT, ROLANPRO_KNOWLEDGE, SALES_PLAYBOOK } from "./knowledge";
import { handleLessonsRequest, lessonsPrompt, readActiveLessons, runDailyLearning } from "./lessons";

const ANTHROPIC_MODEL = "claude-haiku-4-5-20251001";
const GRAPH_API = "https://graph.facebook.com/v21.0";
const HISTORY_LIMIT = 12;
const BURST_WINDOW_MS = 2500;
const CONVERSATION_TTL_SECONDS = 30 * 24 * 60 * 60;

type KvNamespace = {
  get(key: string, options: { type: "json" }): Promise<ConversationState | null>;
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  list?(options: { prefix: string; cursor?: string; limit?: number }): Promise<{
    keys: Array<{ name: string }>;
    list_complete: boolean;
    cursor?: string;
  }>;
};

type Env = CrmEnv & {
  ANTHROPIC_API_KEY: string;
  PAGE_TOKEN: string;
  PAGE_ID: string;
  IG_ID?: string;
  VERIFY_TOKEN: string;
  /** Upper limit of the «typing…» pause before a reply, in ms; "0" turns it off (tests). Default 6000. */
  HUMAN_PAUSE_MS?: string;
  MESSENGER_APP_SECRET: string;
  SYS_PROMPT?: string;
  CHAT: KvNamespace;
};

type ExecutionContextLike = {
  waitUntil(promise: Promise<unknown>): void;
};

type MessengerEvent = {
  platform: "messenger" | "instagram";
  senderId: string;
  eventId: string;
  /** Empty when the event only says «the customer opened the chat from an ad». */
  text: string;
  quickReplyPayload?: string;
  ad?: AdReferral & { assist?: boolean };
};

type HistoryMessage = { role: "user" | "assistant"; content: string };

type ConversationState = {
  history: HistoryMessage[];
  lead: LeadData;
  stage: string;
  escalated: boolean;
  leadCapturedEventId?: string;
  lastEventId?: string;
  offeredSlots?: CrmSlot[];
  updated?: string;
  /** The customer wrote «stop»: nobody writes to them first in any channel. Cleared when they write again. */
  optedOut?: boolean;
};

type AssistantOutput = {
  reply: string;
  stage: string;
  escalate: boolean;
  escalateReason?: string;
  /** The customer asked for a phone call or for a person. */
  wantsCall?: boolean;
  lead?: LeadData;
};

type CrmBookingResult = {
  lead_id: string;
  consultation_id: string;
  sms_confirmation?: {
    status: "sent" | "already_sent" | "failed";
    sid?: string;
    to?: string;
    error?: string;
  };
};



const CRM_BOOKING_PROMPT = `
The CRM, not you, owns appointment availability. Never invent, suggest, or confirm a date or time in reply. The application will add real CRM slots after you have collected the required details.
Collect these fields one at a time and return them in lead: name, phone, serviceType (Solar Film, Smart Film, Safety Film, or Decorative Film), propertyType, city, address when known, optional email, language, goal, and approximate windows.
Detect the language of the customer's latest message and store it in lead.language as a BCP-47 language tag such as en, es, ru, de, fr, ar, zh, or the appropriate tag for any other language. Always reply naturally in that language. If the customer switches languages, switch with them and update lead.language. Never transliterate when the customer's writing system is supported.
Use stage "qualifying" until those details are collected. Do not say that an appointment is booked; only the application may confirm that after PostgreSQL accepts the booking.
Consult before collecting: if the customer asks about a product, benefits, warranty, film choice, heat, glare, UV, privacy, or glass compatibility, answer that question first using the verified knowledge. Then ask only one relevant diagnostic or booking question. Never reply with a vague status such as "checking CRM"; the application itself will show real slots when ready.
When the customer's latest message asks for a phone call, a callback, or to talk to a person, set wantsCall to true; an earlier request in the conversation does not count, and once a callback is arranged answer the new message itself; if they also name a time for the call, put it into lead.callbackTime in their own words (for example "tomorrow at 10 AM"). Otherwise wantsCall is false.
Return only JSON with reply, stage, escalate, escalateReason, wantsCall, and lead. Use an empty string for unknown lead fields and never infer customer facts.`;



async function localizeOperationalMessage(
  env: Env,
  message: string,
  language?: string,
  englishOnlySource = false,
) {
  const languageTag = normalizeLanguage(language);
  if (languageTag === "en") return message;
  if (!englishOnlySource && (languageTag === "ru" || languageTag === "es")) return message;

  try {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: ANTHROPIC_MODEL,
        max_tokens: 400,
        system: "Translate the Rolan PRO customer-service message into the requested language. Preserve names, phone numbers, dates, times, SMS, CRM, and the meaning exactly. Return only the translated customer-facing message with no notes or quotation marks.",
        messages: [{
          role: "user",
          content: JSON.stringify({ target_language: languageTag, message }),
        }],
      }),
    });
    if (!response.ok) throw new Error(`Anthropic translation HTTP ${response.status}`);
    const data = await response.json() as { content?: Array<{ type: string; text?: string }> };
    const translated = (data.content || [])
      .filter((item) => item.type === "text")
      .map((item) => item.text || "")
      .join("")
      .trim();
    return translated || message;
  } catch (error) {
    console.error("translation", { languageTag, error });
    return message;
  }
}

function messengerEvents(body: unknown, env: Env): MessengerEvent[] {
  if (!body || typeof body !== "object") return [];
  const source = body as { object?: string; entry?: Array<{ id?: string; messaging?: Array<Record<string, unknown>> }> };
  if (source.object !== "page" && source.object !== "instagram") return [];
  const platform = source.object === "instagram" ? "instagram" : "messenger";
  const events: MessengerEvent[] = [];

  const target = platform === "messenger" ? env.PAGE_ID : env.IG_ID;
  for (const entry of source.entry || []) {
    if (target && entry.id !== target) continue;
    for (const raw of entry.messaging || []) {
      const message = raw.message as {
        mid?: string;
        text?: string;
        is_echo?: boolean;
        quick_reply?: { payload?: string };
        attachments?: Array<{ type?: string }>;
      } | undefined;
      const sender = raw.sender as { id?: string } | undefined;
      if (message?.is_echo || !sender?.id) continue;
      if (target && (raw.recipient as { id?: string } | undefined)?.id !== target) continue;
      const ad = readAdReferral(raw) || undefined;
      // Preserve Instagram service context without claiming a Messenger acquisition.
      if (ad && platform === "instagram") delete ad.observedAt;
      if (!message) {
        // «Get started» / an ice-breaker button, or the chat opened from an ad with nothing typed yet.
        const postback = raw.postback as { title?: string; mid?: string } | undefined;
        const title = postback?.title?.trim() || "";
        if (!title && !ad) continue;
        events.push({ platform, senderId: sender.id, eventId: postback?.mid || `${sender.id}:${String(raw.timestamp ?? Date.now())}`, text: title, ad });
        continue;
      }
      const images = (message.attachments || []).filter((item) => item.type === "image").length;
      const photoNote = images
        ? `[The customer sent ${images} photo${images > 1 ? "s" : ""} of the windows in this chat.]`
        : "";
      const text = [message.text?.trim(), photoNote].filter(Boolean).join("\n");
      if (!text && !ad) continue;
      events.push({
        platform,
        senderId: sender.id,
        eventId: message.mid || `${sender.id}:${Date.now()}`,
        text,
        quickReplyPayload: message.quick_reply?.payload,
        ad,
      });
    }
  }
  return events;
}

async function graphPost(env: Env, path: string, payload: unknown) {
  const response = await fetch(`${GRAPH_API}/${path}?access_token=${env.PAGE_TOKEN}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) console.error("graph", path, await response.text());
  return response;
}

function messagingEndpoint(env: Env, platform: MessengerEvent["platform"]) {
  if (platform === "instagram" && env.IG_ID) return `${env.IG_ID}/messages`;
  if (env.PAGE_ID) return `${env.PAGE_ID}/messages`;
  return "me/messages";
}

async function sendMessage(
  env: Env,
  event: MessengerEvent,
  text: string,
  slots: CrmSlot[] = [],
  language?: string,
) {
  const message: Record<string, unknown> = { text };
  if (slots.length) {
    message.quick_replies = slots.slice(0, 5).map((slot) => ({
      content_type: "text",
      title: formatSlot(slot, language).slice(0, 20),
      payload: bookingPayload(slot),
    }));
  }
  const response = await graphPost(env, messagingEndpoint(env, event.platform), {
    recipient: { id: event.senderId },
    message,
  });
  await saveBotMessageToCrm(env, event, text, response);
  return response;
}

async function askAssistant(
  env: Env,
  history: HistoryMessage[],
  applicationStage: string,
  lead: LeadData,
) {
  const storedPrompt = await env.CHAT.get("sys_prompt");
  // Daily lessons from Danil's reviewed calls and Gene's chats; a broken record must not stop a reply.
  const lessons = lessonsPrompt(await readActiveLessons(env).catch(() => null));
  const stateInstruction = applicationStage === "booked"
    ? "Application state: this customer already has a confirmed booking. Answer follow-up questions normally. Do not start another booking or say you are checking CRM unless the customer explicitly asks for another appointment or address."
    : `Application state: ${applicationStage || "new"}.`;
  const startedAt = Date.now();
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: ANTHROPIC_MODEL,
      max_tokens: 800,
      system: `${storedPrompt || env.SYS_PROMPT || FALLBACK_PROMPT}\n\n${ROLANPRO_KNOWLEDGE}\n\n${CRM_BOOKING_PROMPT}\n\n${CONVERSATION_RULES}\n\n${SALES_PLAYBOOK}${lessons ? `\n\n${lessons}` : ""}\n\n${knownLeadFacts(lead)}\n\n${stateInstruction}`,
      messages: history,
    }),
  });
  console.log(JSON.stringify({
    event: "assistant_response",
    model: ANTHROPIC_MODEL,
    duration_ms: Date.now() - startedAt,
    status: response.status,
  }));
  if (!response.ok) throw new Error(`Anthropic HTTP ${response.status}`);
  const data = await response.json() as {
    content?: Array<{ type: string; text?: string }>;
    stop_reason?: string;
  };
  const raw = (data.content || [])
    .filter((item) => item.type === "text")
    .map((item) => item.text || "")
    .join("");
  return parseAssistantOutput(raw, applicationStage, data.stop_reason);
}

/**
 * The model is asked for JSON. If it answers in plain words instead, send those
 * words (a real reply beats a canned fallback); only broken JSON is an error.
 */
export function parseAssistantOutput(raw: string, applicationStage?: string, stopReason?: string): AssistantOutput {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(raw.slice(start, end + 1)) as AssistantOutput;
      if (typeof parsed.reply === "string") return parsed;
    } catch {
      // fall through
    }
  }
  const text = raw.replace(/```[a-z]*|```/gi, "").trim();
  console.log(JSON.stringify({
    event: "assistant_non_json",
    stop_reason: stopReason,
    length: raw.length,
    head: raw.slice(0, 200),
  }));
  if (text && start < 0 && !/"reply"\s*:/.test(text) && text.length <= 1200) {
    return { reply: text, stage: applicationStage || "qualifying", escalate: false };
  }
  throw new Error("Assistant returned invalid JSON.");
}

function mergeLead(current: LeadData, update?: LeadData) {
  const next = { ...current };
  for (const [key, value] of Object.entries(update || {})) {
    // Only conversation facts belong to the assistant. Referral and form evidence come from the webhook.
    if (!["name", "language", "serviceType", "propertyType", "objectType", "city", "address",
      "phone", "email", "goal", "windows", "zip", "callbackTime"].includes(key)) continue;
    if (typeof value === "string" && value.trim()) {
      (next as Record<string, string>)[key] = value.trim();
    }
  }
  return next;
}

function slotPrompt(language?: string) {
  const normalized = normalizeLanguage(language);
  if (normalized === "ru") return "Вот ближайшее свободное время. Выберите удобный вариант:";
  if (normalized === "es") return "Estos son los horarios disponibles más próximos. Elija uno:";
  return "Here are the next available consultation times. Choose one:";
}

function bookedPrompt(slot: CrmSlot, language?: string, smsSent = false) {
  const time = formatSlot(slot, language);
  const normalized = normalizeLanguage(language);
  if (normalized === "ru") {
    return smsSent
      ? `Готово — бесплатный замер записан на ${time}. Подтверждение отправлено SMS на указанный номер.`
      : `Готово — бесплатный замер записан на ${time}. SMS сейчас не отправилось, поэтому сохраните это подтверждение в Messenger.`;
  }
  if (normalized === "es") {
    return smsSent
      ? `Listo: la visita gratuita está reservada para ${time}. Enviamos la confirmación por SMS al número indicado.`
      : `Listo: la visita gratuita está reservada para ${time}. El SMS no pudo enviarse ahora; conserve esta confirmación en Messenger.`;
  }
  return smsSent
    ? `You're booked for a free consultation on ${time}. We sent an SMS confirmation to the phone number you provided.`
    : `You're booked for a free consultation on ${time}. The SMS could not be sent right now, so please keep this Messenger confirmation.`;
}

function firstName(lead: LeadData) {
  return lead.name?.trim().split(/\s+/)[0] || "";
}

function callbackQuestion(lead: LeadData, customerAsked = false) {
  const name = firstName(lead);
  // Owner, 2026-11-26: when the customer asks for a call, the bot never says «I can't» — it says yes.
  const greeting = customerAsked ? (name ? `Of course, ${name}!` : "Of course!") : name ? `Thank you, ${name}!` : "Thank you!";
  const hours = customerAsked
    ? "Our colleague will call you during business hours (Mon–Sat, 8 AM–6 PM Pacific)."
    : isBusinessHours()
      ? "Our manager will reach out personally to set up the visit."
      : "Our office is closed right now, but your request is saved and our manager will reach out personally to set up the visit.";
  if (!lead.phone?.trim()) {
    return `${greeting} ${hours} What is the best phone number and time to call you?`;
  }
  if (lead.callbackTime?.trim() && !lead.name?.trim()) {
    // The number and the time are known; without a name the lead cannot reach the CRM, so ask for it.
    return `${greeting} ${hours} May I have your name, so our manager knows who to ask for?`;
  }
  return `${greeting} ${hours} What time works best for a quick call to ${lead.phone.trim()}?`;
}

const STOP_PATTERN =
  /^\s*(?:please\s+)?(?:stop(?:\s+(?:messaging|texting|writing|contacting|sending)(?:\s+(?:me|messages))?)?|unsubscribe|remove me|para|parar|basta|стоп|хватит|отпишите(?:\s+меня)?|не\s+пишите(?:\s+мне)?)\s*[.!]*\s*$/iu;

/** Owner, 2026-12-23: «stop» gets one fixed, polite answer from the code, never a model guess. */
export function isStopRequest(text: string) {
  return STOP_PATTERN.test(text);
}

export function stopReply(language?: string) {
  const normalized = normalizeLanguage(language);
  if (normalized === "ru") return "Извините за беспокойство. Больше не будем вам писать. Если понадобимся, просто напишите сюда.";
  if (normalized === "es") return "Disculpe la molestia. No le escribiremos más. Si alguna vez nos necesita, escríbanos aquí.";
  return "Sorry for the trouble. We won't message you again. If you ever need us, just write here.";
}

export const STOP_CRM_NOTE =
  "STOP: the customer asked in Messenger not to be messaged. Do not text, call or message them first; answer only if they write again.";

/** The «stop» mark for the CRM lead: the same lead (same contact), a new event, no callback time. */
export function stopCrmPayload(lead: LeadData, event: { eventId: string; senderId: string }, pageId: string) {
  return { ...crmLeadPayload(lead, `${event.eventId}:stop`, event.senderId, pageId), callback_time: undefined, message: STOP_CRM_NOTE };
}

const CALL_REQUEST_PATTERN =
  /\b(?:call|calling|phone|ring|callback|talk to|speak (?:to|with))\b|позвон|звонок|созвон|llam(?:ar|en|eme|ada)/iu;

/** Whether this very message asks for a call, as opposed to the conversation having asked for one earlier. */
export function asksForCall(text: string) {
  return CALL_REQUEST_PATTERN.test(text);
}

/** A short «noted» for a message the assistant had nothing to say to (an emoji, «thanks», «I'll get back to you»). */
export function acknowledgement(lead: LeadData) {
  const name = firstName(lead);
  return `${name ? `Thank you, ${name}` : "Thank you"}, noted. If anything comes up, just write here.`;
}

/**
 * Owner, 2026-12-23: «чтобы нельзя было отличить от человека». A person needs a moment to type: the reply waits
 * about as long as typing it would take (1 s plus 35 ms a character, up to the limit), counted from when the
 * «typing…» dots appeared, so the time spent thinking is not added twice.
 */
export function humanPauseMs(reply: string, elapsedMs: number, limitMs = 6000) {
  if (limitMs <= 0) return 0;
  const typing = Math.min(limitMs, 1000 + reply.length * 35);
  return Math.max(0, typing - elapsedMs);
}

function callbackConfirmed(lead: LeadData) {
  const name = firstName(lead);
  return `${name ? `Got it, ${name}` : "Got it"} — our manager will call you ${lead.callbackTime?.trim() || "soon"}. If anything changes, just message us here.`;
}

function qualificationPrompt(lead: LeadData, language?: string) {
  const normalized = normalizeLanguage(language);
  if (!lead.name?.trim()) {
    if (normalized === "ru") return "Как я могу к вам обращаться?";
    if (normalized === "es") return "¿Cómo se llama?";
    return "What is your name?";
  }
  if (!lead.phone?.trim()) {
    if (normalized === "ru") return "Напишите, пожалуйста, номер телефона для подтверждения записи.";
    if (normalized === "es") return "Indique su número de teléfono para confirmar la cita.";
    return "Please provide your phone number for the booking confirmation.";
  }
  if (!lead.serviceType?.trim()) {
    if (normalized === "ru") return "Какая услуга нужна: солнцезащитная, smart, защитная или декоративная плёнка?";
    if (normalized === "es") return "¿Qué servicio necesita: película solar, inteligente, de seguridad o decorativa?";
    return "Which service do you need: Solar, Smart, Safety, or Decorative Film?";
  }
  if (!lead.propertyType?.trim() && !lead.objectType?.trim()) {
    if (normalized === "ru") return "Понял услугу. Это жилой дом или коммерческий объект?";
    if (normalized === "es") return "Entendido. ¿Es una propiedad residencial o comercial?";
    return "Got it. Is this a residential or commercial property?";
  }
  if (!lead.address?.trim() && !lead.city?.trim()) {
    if (normalized === "ru") return "Напишите адрес объекта или хотя бы город — затем покажу свободное время.";
    if (normalized === "es") return "Indique la dirección o al menos la ciudad; después mostraré los horarios disponibles.";
    return "Please provide the property address or at least the city, then I'll show available times.";
  }
  return null;
}

async function availableSlots(env: Env) {
  const result = await postToCrm<{ slots: CrmSlot[] }>(
    env,
    "/api/integrations/facebook-messenger/slots",
    {
      windows: buildBusinessWindows(),
      duration_minutes: 60,
      step_minutes: 60,
      limit: 5,
    },
  );
  return result.slots;
}

/**
 * A failed KV write must never cost the customer a reply. On the free plan KV allows 1,000 writes a day
 * per account; past that every write fails until the daily reset, and before this guard the bot went
 * silent. The reply still goes out; only the memory of this turn is lost.
 */
async function persistState(env: Env, key: string, state: ConversationState) {
  state.updated = new Date().toISOString();
  try {
    await env.CHAT.put(key, JSON.stringify(state), { expirationTtl: CONVERSATION_TTL_SECONDS });
  } catch (error) {
    console.error("kv_write", error);
  }
}

/**
 * Graceful fallback when real slots cannot be offered (CRM unreachable, no free
 * time, assistant failure). The customer never sees a technical error: we save
 * what we have and ask when a manager may call.
 */
async function askForCallback(
  env: Env,
  event: MessengerEvent,
  key: string,
  state: ConversationState,
  reason: string,
) {
  console.log(JSON.stringify({ event: "callback_requested", key, reason }));
  state.stage = "callback_requested";
  state.escalated = false;
  try {
    if (leadReadyForCrm(state.lead) && !state.leadCapturedEventId) {
      const captureEventId = `${event.eventId}:lead`;
      await postToCrm(
        env,
        "/api/integrations/facebook-messenger/leads",
        crmLeadPayload(state.lead, captureEventId, event.senderId, env.PAGE_ID),
      );
      state.leadCapturedEventId = captureEventId;
    }
  } catch (error) {
    console.error("crm_callback_capture", error);
  }
  const text = await localizeOperationalMessage(env, callbackQuestion(state.lead, reason === "customer_asked"), state.lead.language, true);
  state.history.push({ role: "assistant", content: JSON.stringify({ reply: text, stage: state.stage }) });
  await persistState(env, key, state);
  await sendMessage(env, event, text);
}

async function confirmCallback(
  env: Env,
  event: MessengerEvent,
  key: string,
  state: ConversationState,
  /** The time the assistant already read from a «call me tomorrow at 10» message; the message is in history. */
  knownTime?: string,
) {
  state.lead.callbackTime = (knownTime || splitPhoneAndTime(event.text).time || event.text).slice(0, 200);
  state.stage = "callback_set";
  state.escalated = false;
  if (!knownTime) state.history.push({ role: "user", content: event.text });
  if (leadReadyForCrm(state.lead)) {
    try {
      await postToCrm(
        env,
        "/api/integrations/facebook-messenger/leads",
        crmLeadPayload(state.lead, `${event.eventId}:callback`, event.senderId, env.PAGE_ID),
      );
    } catch (error) {
      console.error("crm_callback_time", error);
    }
  }
  const text = await localizeOperationalMessage(env, callbackConfirmed(state.lead), state.lead.language, true);
  state.history.push({ role: "assistant", content: JSON.stringify({ reply: text, stage: state.stage }) });
  await persistState(env, key, state);
  await sendMessage(env, event, text);
}

async function offerSlots(
  env: Env,
  event: MessengerEvent,
  key: string,
  state: ConversationState,
  leadIn?: string,
) {
  let slots: CrmSlot[] = [];
  try {
    slots = await availableSlots(env);
  } catch (error) {
    console.error("crm_slots", error);
  }
  if (!slots.length) {
    await askForCallback(env, event, key, state, "no_slots");
    return;
  }
  state.stage = "slot_offered";
  state.offeredSlots = slots;
  await persistState(env, key, state);
  // Keep the assistant's acknowledgment of what the customer said, but drop it
  // if it is another question — the slot buttons are the next step.
  if (leadIn?.trim() && !leadIn.trim().endsWith("?")) await sendMessage(env, event, leadIn.trim());
  await sendMessage(
    env,
    event,
    await localizeOperationalMessage(env, slotPrompt(state.lead.language), state.lead.language),
    slots,
    state.lead.language,
  );
}

async function bookSelectedSlot(
  env: Env,
  event: MessengerEvent,
  key: string,
  state: ConversationState,
  slot: CrmSlot,
) {
  const offered = state.offeredSlots?.some(
    (candidate) => candidate.start_at === slot.start_at && candidate.end_at === slot.end_at,
  );
  if (!offered || !leadReadyForBooking(state.lead)) {
    await offerSlots(env, event, key, state);
    return;
  }

  try {
    const booking = await postToCrm<CrmBookingResult>(
      env,
      "/api/integrations/facebook-messenger/bookings",
      {
        ...crmLeadPayload(
          state.lead,
          `${event.eventId}:booking`,
          event.senderId,
          env.PAGE_ID,
        ),
        scheduled_start_at: slot.start_at,
        scheduled_end_at: slot.end_at,
      },
    );
    const smsStatus = booking.sms_confirmation?.status;
    const smsSent = smsStatus === "sent" || smsStatus === "already_sent";
    state.stage = "booked";
    state.offeredSlots = [];
    await persistState(env, key, state);
    console.log(JSON.stringify({
      event: "crm_booking_confirmed",
      leadId: booking.lead_id,
      consultationId: booking.consultation_id,
      smsStatus: smsStatus || "unknown",
    }));
    await sendMessage(
      env,
      event,
      await localizeOperationalMessage(
        env,
        bookedPrompt(slot, state.lead.language, smsSent),
        state.lead.language,
      ),
    );
    const followUp = state.lead.address?.trim()
      ? "If you can, send 2-3 photos of the windows here — it helps us prepare for the visit."
      : "What is the street address of the property? And if you can, send 2-3 photos of the windows here — it helps us prepare for the visit.";
    await sendMessage(
      env,
      event,
      await localizeOperationalMessage(env, followUp, state.lead.language, true),
    );
  } catch (error) {
    if (error instanceof CrmRequestError && error.code === "slot_unavailable") {
      await offerSlots(env, event, key, state);
      return;
    }
    throw error;
  }
}

async function handleEvent(env: Env, event: MessengerEvent) {
  const key = `${event.platform}:${event.senderId}`;
  const endpoint = messagingEndpoint(env, event.platform);
  let state: ConversationState = {
    history: [],
    lead: {},
    stage: "new",
    escalated: false,
  };
  let firstTouch = false;
  try {
    const saved = await env.CHAT.get(key, { type: "json" }) ??
      await env.CHAT.get("opening:" + key, { type: "json" });
    firstTouch = !saved;
    if (saved) state = saved;
  } catch (error) {
    console.error("kv_read", error);
  }
  if (state.lastEventId === event.eventId) return;
  state.lastEventId = event.eventId;
  const prior = state.lead || {};
  state.lead = normalizeLeadData(applyAdReferral(prior, event.ad));
  if ((!firstTouch || event.ad?.assist) && !prior.adObservedAt && state.lead.adObservedAt) state.lead.adAssist = true;
  if (!event.text) {
    // Only «opened from an ad»: remember the ad for the first real message, say nothing yet.
    await persistState(env, key, state);
    console.log(JSON.stringify({ event: "ad_referral", verified: Boolean(event.ad?.observedAt) }));
    return;
  }
  const formLead = parseLeadFormMessage(event.text);
  if (Object.keys(formLead).length) {
    state.lead = normalizeLeadData(mergeLead(state.lead, formLead));
    // Meta sends a plain-text summary. A typed "Name:" and "Phone:" reply is also useful contact data.
    if (/\bI (?:filled out|submitted) your form\b/i.test(event.text) ||
        (/^\s*full name\s*:/im.test(event.text) && /^\s*phone number\s*:/im.test(event.text))) {
      state.lead.formSummary = true;
    }
    console.log(JSON.stringify({ event: "lead_form_parsed", key, fields: Object.keys(formLead) }));
  }
  if (isStopRequest(event.text)) {
    // Owner, 2026-12-23: a live «stop» got «Hey, what's up?». The answer is fixed and nothing else is asked.
    state.history.push({ role: "user", content: event.text });
    const stopLanguage = normalizeLanguage(state.lead.language);
    const text = stopLanguage === "ru" || stopLanguage === "es"
      ? stopReply(stopLanguage)
      : await localizeOperationalMessage(env, stopReply(), state.lead.language, true);
    state.history.push({ role: "assistant", content: JSON.stringify({ reply: text, stage: "closed" }) });
    if (state.history.length > HISTORY_LIMIT) state.history = state.history.slice(-HISTORY_LIMIT);
    state.stage = "closed";
    state.escalated = false;
    state.optedOut = true;
    await persistState(env, key, state);
    await sendMessage(env, event, text);
    // Owner, 2026-12-23: «если пишут стоп, то извиняюсь и дальше не пишем». The mark goes to the lead in the
    // CRM too, so SMS, calls and managers see it. Without a name and a number there is no CRM lead to mark.
    if (leadReadyForCrm(state.lead)) {
      try {
        await postToCrm(env, "/api/integrations/facebook-messenger/leads", stopCrmPayload(state.lead, event, env.PAGE_ID));
      } catch (error) {
        console.error("crm_stop_mark", error);
      }
    }
    console.log(JSON.stringify({ event: "stop_requested", key }));
    return;
  }
  if (state.optedOut) {
    // They wrote again themselves, so answering is welcome again.
    state.optedOut = false;
    console.log(JSON.stringify({ event: "opt_out_cleared", key }));
  }
  if (firstTouch && event.platform === "messenger") {
    // Cover the assistant's response time without writing the conversation key twice in a second.
    await env.CHAT.put("opening:" + key, JSON.stringify(state), { expirationTtl: 60 })
      .catch(() => console.error("messenger_opening_write_failed"));
  }
  if (state.stage === "booked" && startsNewBooking(event.text)) {
    state = {
      history: [],
      lead: {
        name: state.lead.name,
        phone: state.lead.phone,
        language: state.lead.language,
      },
      stage: "qualifying",
      escalated: false,
    };
  }
  let alreadyBooked = state.stage === "booked";
  // Once a manager callback is arranged, do not keep re-offering slots (and
  // re-asking for a call time) on every message unless the customer asks.
  const callbackMode =
    (state.stage === "callback_requested" || state.stage === "callback_set") &&
    !startsNewBooking(event.text);
  const callbackStage = state.stage;

  const selectedSlot = parseBookingPayload(event.quickReplyPayload);
  if (selectedSlot) {
    try {
      await bookSelectedSlot(env, event, key, state, selectedSlot);
    } catch (error) {
      console.error("crm_booking", error);
      await askForCallback(env, event, key, state, "booking_failed");
    }
    return;
  }

  if (state.stage === "callback_requested" && !state.lead.callbackTime && looksLikeCallbackTime(event.text)) {
    const answer = splitPhoneAndTime(event.text);
    if (!state.lead.phone?.trim() && answer.phone) state.lead.phone = answer.phone;
    if (leadReadyForCrm(state.lead)) {
      await confirmCallback(env, event, key, state);
      return;
    }
    // The name or the number is still missing, and without them nobody can call: keep the time and let the
    // assistant ask for what is missing. The CRM gets the time with the lead as soon as the lead is complete.
    state.lead.callbackTime = (answer.time || event.text).slice(0, 200);
  }

  state.history.push({ role: "user", content: event.text });
  if (state.history.length > HISTORY_LIMIT) state.history = state.history.slice(-HISTORY_LIMIT);
  await graphPost(env, endpoint, { recipient: { id: event.senderId }, sender_action: "mark_seen" });
  await graphPost(env, endpoint, { recipient: { id: event.senderId }, sender_action: "typing_on" });
  const typingStartedAt = Date.now();

  let output: AssistantOutput;
  try {
    output = await askAssistant(env, state.history, state.stage, state.lead);
  } catch (error) {
    console.error("assistant", error);
    await askForCallback(env, event, key, state, "assistant_failed");
    return;
  }

  state.history.push({ role: "assistant", content: JSON.stringify(output) });
  state.lead = normalizeLeadData(mergeLead(state.lead, output.lead), event.text);
  const attemptedBookingClaim = output.stage === "booked" || output.stage === "slot_offered";
  if (shouldRestartBookedConversation(attemptedBookingClaim, alreadyBooked)) {
    alreadyBooked = false;
    state.leadCapturedEventId = undefined;
    state.offeredSlots = [];
    state.escalated = false;
    console.log(JSON.stringify({ event: "repeat_booking_started", key }));
  }
  state.stage = output.escalate
    ? "escalated"
    : attemptedBookingClaim
      ? "qualifying"
      : output.stage || "qualifying";
  state.escalated = Boolean(output.escalate);

  // Owner, 2026-11-26: the customer asks for a call — the answer is always «yes, our colleague will call you
  // in business hours»; the bot asks for the number and a convenient time and hands it to the manager.
  // Owner, 2026-12-23: once the callback is arranged, an answer like «One pane» kept getting the same canned
  // «Of course! Our colleague will call you…». Repeat it only when this very message asks for a call again.
  const callAlreadyArranged = callbackMode && !asksForCall(event.text) && !output.lead?.callbackTime?.trim();
  if (output.wantsCall && !callAlreadyArranged) {
    const namedTime = output.lead?.callbackTime?.trim();
    // Confirm only a callback the manager will actually see: the CRM takes a lead with a name and a number.
    // Otherwise keep the time and ask for what is missing; the time reaches the CRM with the complete lead.
    if (namedTime && leadReadyForCrm(state.lead)) await confirmCallback(env, event, key, state, namedTime);
    else {
      if (namedTime) state.lead.callbackTime = namedTime.slice(0, 200);
      await askForCallback(env, event, key, state, "customer_asked");
    }
    return;
  }

  try {
    if (leadReadyForCrm(state.lead) && !state.leadCapturedEventId) {
      const captureEventId = `${event.eventId}:lead`;
      await postToCrm(
        env,
        "/api/integrations/facebook-messenger/leads",
        crmLeadPayload(state.lead, captureEventId, event.senderId, env.PAGE_ID),
      );
      state.leadCapturedEventId = captureEventId;
    }

    if (!alreadyBooked && !callbackMode && !state.escalated && leadReadyForBooking(state.lead)) {
      await offerSlots(env, event, key, state, attemptedBookingClaim ? undefined : output.reply);
      return;
    }
  } catch (error) {
    console.error("crm", error);
    await askForCallback(env, event, key, state, "crm_failed");
    return;
  }

  if (alreadyBooked && !state.escalated) state.stage = "booked";
  if (callbackMode && !state.escalated) {
    // The time was named earlier; once the lead reached the CRM with it, the callback is arranged.
    state.stage = callbackStage === "callback_requested" && state.lead.callbackTime && state.leadCapturedEventId ? "callback_set" : callbackStage;
  }
  await persistState(env, key, state);
  const missingFieldPrompt = qualificationPrompt(state.lead, state.lead.language);
  const reply = shouldUseQualificationPrompt(attemptedBookingClaim, alreadyBooked) && missingFieldPrompt
    ? await localizeOperationalMessage(env, missingFieldPrompt, state.lead.language)
    : output.reply || await localizeOperationalMessage(
        env,
        // An empty answer is usually a message that needs none («✅», «after the holidays I'll get back to you»).
        // A customer who already left a number or has a callback/booking gets a short «noted», not the call question.
        state.lead.phone?.trim() || callbackMode || alreadyBooked ? acknowledgement(state.lead) : callbackQuestion(state.lead),
        state.lead.language,
        true,
      );
  const pause = humanPauseMs(reply, Date.now() - typingStartedAt, Number(env.HUMAN_PAUSE_MS ?? 6000) || 0);
  if (pause) await sleep(pause);
  await sendMessage(env, event, reply);
  console.log(JSON.stringify({ key, stage: state.stage, leadCaptured: Boolean(state.leadCapturedEventId) }));
}


/**
 * Meta often delivers an ice-breaker ("Can I book an appointment?") and the
 * lead-form summary as two messages at once. Answer them together, once.
 */
export function groupEventsBySender(events: MessengerEvent[]) {
  const grouped = new Map<string, MessengerEvent>();
  const result: MessengerEvent[] = [];
  for (const event of events) {
    if (event.quickReplyPayload) {
      result.push(event);
      continue;
    }
    const key = `${event.platform}:${event.senderId}`;
    const current = grouped.get(key);
    if (current) {
      current.text = [current.text, event.text].filter(Boolean).join("\n");
      current.eventId = event.eventId;
      if (!current.ad && event.ad) current.ad = { ...event.ad, assist: true };
    } else {
      const copy = { ...event };
      grouped.set(key, copy);
      result.push(copy);
    }
  }
  return result;
}

export type BurstItem = { id: string; text: string; at: number; ad?: MessengerEvent["ad"] };

/**
 * The messages of the burst still waiting for an answer. Messages count as one burst while each came within two
 * windows of the next one (and the newest within two windows of now). Anything before a longer pause was already
 * answered by its own run. Working it out this way replaces the «clear the buffer» write (one KV write per
 * message instead of two) and never drops the start of a long burst that nothing has answered yet.
 */
export function currentBurst(items: BurstItem[], now: number): BurstItem[] {
  const limit = BURST_WINDOW_MS * 2;
  let start = items.length;
  let next = now;
  while (start > 0 && next - items[start - 1].at < limit) {
    next = items[start - 1].at;
    start -= 1;
  }
  return items.slice(start);
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** While a manager talks to the customer in the CRM the bot only remembers what was said, for the time it is back. */
async function rememberSilently(env: Env, contact: Pick<MessengerEvent, "platform" | "senderId">, item: HistoryMessage, eventId?: string) {
  const key = conversationKey(contact.platform, contact.senderId);
  const state = await env.CHAT.get(key, { type: "json" }) || { history: [], lead: {}, stage: "qualifying", escalated: false };
  if (eventId && state.lastEventId === eventId) return;
  if (eventId) state.lastEventId = eventId;
  state.history = [...(state.history || []), item].slice(-HISTORY_LIMIT);
  await persistState(env, key, state);
}

async function answerUnlessManager(env: Env, event: MessengerEvent, silent: Promise<Set<string>>) {
  // A tapped time slot is still booked: the customer is choosing from what was offered.
  if (event.text && !event.quickReplyPayload && (await silent).has(conversationKey(event.platform, event.senderId))) {
    await rememberSilently(env, event, { role: "user", content: event.text }, event.eventId);
    console.log(JSON.stringify({ event: "manager_is_talking" }));
    return;
  }
  return handleEvent(env, event);
}

/** Debounce separate webhook deliveries that arrive within a couple of seconds. */
async function handleIncoming(env: Env, event: MessengerEvent, silent: Promise<Set<string>>) {
  if (event.quickReplyPayload) return answerUnlessManager(env, event, silent);
  const bufferKey = `burst:${event.platform}:${event.senderId}`;
  const read = async (): Promise<BurstItem[]> => {
    try {
      const raw = await env.CHAT.get(bufferKey);
      const items = raw ? JSON.parse(raw) as BurstItem[] : [];
      return Array.isArray(items) ? currentBurst(items, Date.now()) : [];
    } catch {
      return [];
    }
  };
  try {
    const buffer = await read();
    if (!event.text && !buffer.length) return answerUnlessManager(env, event, silent);
    if (buffer.some(item => item.id === event.eventId)) return;
    if (buffer.length) {
      if (!buffer[0].ad && event.ad) buffer[0].ad = { ...event.ad, assist: true };
      event.ad = buffer[0].ad;
    }
    if (event.text) buffer.push({ id: event.eventId, text: event.text, at: Date.now(), ad: event.ad });
    await env.CHAT.put(bufferKey, JSON.stringify(buffer), { expirationTtl: 60 });
    if (!event.text) return;
  } catch (error) {
    console.error("burst_write", error);
    return answerUnlessManager(env, event, silent);
  }
  await sleep(BURST_WINDOW_MS);
  const latest = await read();
  const last = latest[latest.length - 1];
  if (last && last.id !== event.eventId) return; // a newer message will answer for both
  const texts = latest.length ? latest.map((item) => item.text) : [event.text];
  // No separate «clear» write: currentBurst() drops old items by time (Dec 11, free KV writes run out).
  // Keep the first message's attribution even when that message was organic.
  const ad = latest.length ? latest[0].ad : event.ad;
  return answerUnlessManager(env, { ...event, ad, text: [...new Set(texts)].join("\n") }, silent);
}

export default {
  async fetch(request: Request, env: Env, context: ExecutionContextLike) {
    const url = new URL(request.url);
    if (request.method === "GET") {
      if (env.VERIFY_TOKEN && url.searchParams.get("hub.verify_token") === env.VERIFY_TOKEN) {
        return new Response(url.searchParams.get("hub.challenge") || "", { status: 200 });
      }
      return new Response("forbidden", { status: 403 });
    }
    if (request.method !== "POST") return new Response("ok", { status: 200 });
    // The CRM's signed look at the daily lessons (list, rollback, approve); not a Meta webhook.
    if (url.pathname === "/crm/lessons") return handleLessonsRequest(request, env);

    if (url.pathname === "/crm/inbox") {
      return handleCrmRequest(request, env, (contact, text) =>
        rememberSilently(env, contact, { role: "assistant", content: JSON.stringify({ reply: text, by: "manager" }) }));
    }

    if (!env.PAGE_ID || !env.MESSENGER_APP_SECRET) return new Response("unconfigured", { status: 503 });
    const signature = request.headers.get("x-hub-signature-256") || "";
    if (!/^sha256=[a-f0-9]{64}$/.test(signature)) return new Response("forbidden", { status: 403 });
    const raw = await request.arrayBuffer();
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.MESSENGER_APP_SECRET),
      { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const mac = Uint8Array.from(signature.slice(7).match(/../g)!, hex => parseInt(hex, 16));
    if (!await crypto.subtle.verify("HMAC", key, mac, raw)) return new Response("forbidden", { status: 403 });
    let body: unknown;
    try {
      body = JSON.parse(new TextDecoder().decode(raw));
    } catch {
      return new Response("bad", { status: 400 });
    }
    const silent = saveWebhookToCrm(env, body);
    context.waitUntil(silent);
    for (const event of groupEventsBySender(messengerEvents(body, env))) {
      context.waitUntil(handleIncoming(env, event, silent));
    }
    return new Response("EVENT_RECEIVED", { status: 200 });
  },

  /** Cron Trigger (wrangler.jsonc «triggers»): Gene learns once a day. */
  async scheduled(_controller: unknown, env: Env, context: ExecutionContextLike) {
    context.waitUntil(runDailyLearning(env).catch((error) => {
      console.log(JSON.stringify({ event: "lessons_failed", error: String(error) }));
    }));
  },
};
