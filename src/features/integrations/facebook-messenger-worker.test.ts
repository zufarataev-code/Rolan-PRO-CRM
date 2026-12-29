import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";

// The Worker prompt is split between index.ts and the shared knowledge module.
function workerSource() {
  return ["index.ts", "knowledge.ts"]
    .map((file) => readFileSync(`integrations/facebook-messenger-worker/src/${file}`, "utf8"))
    .join("\n");
}
import test from "node:test";

import {
  applyAdReferral,
  bookingPayload,
  buildBusinessWindows,
  crmLeadPayload,
  detectServiceType,
  knownLeadFacts,
  leadReadyForBooking,
  normalizeLeadData,
  normalizeLanguage,
  parseBookingPayload,
  readAdReferral,
  shouldRestartBookedConversation,
  shouldUseQualificationPrompt,
  splitPhoneAndTime,
  startsNewBooking,
  zonedLocalToUtc,
} from "../../../integrations/facebook-messenger-worker/src/booking";
import { signCrmBody } from "../../../integrations/facebook-messenger-worker/src/crm";

test("Worker signs the exact timestamp and raw JSON body expected by CRM", async () => {
  const signature = await signCrmBody(
    '{"hello":"world"}',
    "1790160000",
    "01234567890123456789012345678901",
  );
  assert.equal(
    signature,
    "sha256=e9ad440cda47aeea97085ce59eab5aaa157e656a4a6e12a24ec6a100ba61e15b",
  );
});

test("Worker creates Los Angeles business windows and skips Sunday", () => {
  const windows = buildBusinessWindows(new Date("2026-09-26T23:30:00.000Z"), 2);
  assert.deepEqual(windows, [
    {
      start_at: "2026-09-28T15:00:00.000Z",
      end_at: "2026-09-29T00:00:00.000Z",
    },
    {
      start_at: "2026-09-29T15:00:00.000Z",
      end_at: "2026-09-30T00:00:00.000Z",
    },
  ]);
  assert.equal(zonedLocalToUtc(2026, 12, 1, 8).toISOString(), "2026-12-01T16:00:00.000Z");
});

test("Worker only accepts a quick reply that contains two valid CRM timestamps", () => {
  const slot = {
    start_at: "2026-09-24T16:00:00.000Z",
    end_at: "2026-09-24T17:00:00.000Z",
  };
  assert.deepEqual(parseBookingPayload(bookingPayload(slot)), slot);
  assert.equal(parseBookingPayload("ROLANPRO_BOOK|not-a-date|still-not-a-date"), null);
});

test("Worker maps the qualified conversation to the canonical CRM payload", () => {
  const lead = {
    name: "John Smith",
    phone: "(818) 555-1212",
    serviceType: "Smart Film",
    propertyType: "Commercial",
    city: "Westlake Village",
    goal: "Conference-room privacy",
    windows: "6",
  };
  assert.equal(leadReadyForBooking(lead), true);
  assert.deepEqual(crmLeadPayload(lead, "mid.1:lead", "psid-1", "page-1"), {
    external_event_id: "mid.1:lead",
    external_contact_id: "psid-1",
    page_id: "page-1",
    name: "John Smith",
    phone: "(818) 555-1212",
    email: undefined,
    service_type: "Smart Film",
    property_type: "Commercial",
    city: "Westlake Village",
    address: undefined,
    ad_id: undefined,
    ad_title: undefined,
    ad_ref: undefined,
    callback_time: undefined,
    message: "Conference-room privacy\nApproximate windows: 6",
  });
});

test("Worker normalizes the legacy prompt fields before checking booking readiness", () => {
  const lead = normalizeLeadData({
    name: "Zafar",
    phone: "8183211212",
    goal: "Safety Film",
    objectType: "commercial",
    city: "Los Angeles",
  });
  assert.equal(lead.serviceType, "Safety Film");
  assert.equal(lead.propertyType, "commercial");
  assert.equal(leadReadyForBooking(lead), true);
});

test("Worker recognizes misspelled Russian Solar Film without confusing it with Safety Film", () => {
  assert.equal(detectServiceType("услга солнцезащитная пленка"), "Solar Film");
  assert.equal(detectServiceType("нужна солнцезащитная плёнка"), "Solar Film");
  assert.equal(detectServiceType("нужна защитная пленка на стекло"), "Safety Film");

  const lead = normalizeLeadData(
    {
      name: "Zafar",
      phone: "8183211212",
      serviceType: "Safety Film",
      propertyType: "commercial",
      city: "Los Angeles",
    },
    "услга солнцезащитная пленка",
  );
  assert.equal(lead.serviceType, "Solar Film");
  assert.equal(leadReadyForBooking(lead), true);
});

test("Worker recognizes the four supported service families from customer wording", () => {
  assert.equal(detectServiceType("smart film for a conference room"), "Smart Film");
  assert.equal(detectServiceType("защита от солнца и жары"), "Solar Film");
  assert.equal(detectServiceType("антиударная бронепленка"), "Safety Film");
  assert.equal(detectServiceType("матовая пленка для приватности"), "Decorative Film");
});

test("Worker preserves multilingual BCP-47 language tags for dates and operational replies", () => {
  assert.equal(normalizeLanguage("German"), "de");
  assert.equal(normalizeLanguage("fr-CA"), "fr-CA");
  assert.equal(normalizeLanguage("العربية"), "ar");
  assert.equal(normalizeLanguage("中文"), "zh");
  assert.equal(normalizeLanguage("not a language tag"), "en");
});

test("Worker recognizes a request to book another address", () => {
  assert.equal(startsNewBooking("и еще один адрес пожалуйста"), true);
  assert.equal(startsNewBooking("запиши меня на замер"), true);
  assert.equal(startsNewBooking("хочу записаться"), true);
  assert.equal(startsNewBooking("I need another location"), true);
  assert.equal(startsNewBooking("book me for a consultation"), true);
  assert.equal(startsNewBooking("otra dirección"), true);
  assert.equal(startsNewBooking("quiero agendar una cita"), true);
  assert.equal(startsNewBooking("да"), false);
  assert.equal(startsNewBooking("запись не появилась в CRM"), false);
});

test("Worker never sends a qualification dead end for a customer who is already booked", () => {
  assert.equal(shouldUseQualificationPrompt(true, false), true);
  assert.equal(shouldUseQualificationPrompt(true, true), false);
  assert.equal(shouldUseQualificationPrompt(false, true), false);
});

test("Worker restarts a booked conversation when AI tries to create another booking", () => {
  assert.equal(shouldRestartBookedConversation(true, true), true);
  assert.equal(shouldRestartBookedConversation(true, false), false);
  assert.equal(shouldRestartBookedConversation(false, true), false);
});


test("Worker only promises SMS when CRM reports it", () => {
  const source = workerSource();
  assert.match(source, /smsStatus === "sent" \|\| smsStatus === "already_sent"/);
  assert.match(source, /Подтверждение отправлено SMS/);
  assert.match(source, /SMS сейчас не отправилось/);
  assert.match(source, /event: "crm_booking_confirmed"/);
  assert.match(source, /consultationId: booking\.consultation_id/);
  assert.match(source, /attemptedBookingClaim/);
  assert.match(source, /normalizeLeadData\(mergeLead\(state\.lead, output\.lead\), event\.text\)/);
  assert.match(source, /qualificationPrompt\(state\.lead, state\.lead\.language\)/);
  assert.match(source, /Это жилой дом или коммерческий объект/);
  assert.match(source, /BCP-47 language tag/);
  assert.match(source, /If the customer switches languages, switch with them/);
  assert.match(source, /localizeOperationalMessage/);
  assert.match(source, /target_language: languageTag/);
  assert.match(source, /claude-haiku-4-5-20251001/);
  assert.match(source, /Application state: this customer already has a confirmed booking/);
  assert.match(source, /MAGNITRONIC PRIME is Rolan PRO's own premium solar-control film series/);
  assert.match(source, /our Rolan PRO MAGNITRONIC PRIME film/);
  assert.match(source, /SP-05 VLT 5\.7%, IRR 95\.6%, UVR 100%, TSER 93\.3%/);
  assert.match(source, /SP-20 VLT 23\.5%, IRR 96\.2%, UVR 99\.9%, TSER 83\.2%/);
  assert.match(source, /SP-70 VLT 68\.0%, IRR 99\.1%, UVR 99\.2%, TSER 63\.6%/);
  assert.match(source, /IGU\/double-pane, Low-E, tinted glass, and skylights require technical review/);
  assert.match(source, /summary of Rolan PRO's written Limited Warranty/);
  assert.match(source, /Residential Limited Lifetime warranty while the original retail purchaser continuously owns that residence/);
  assert.match(source, /Commercial, rental, common-area, hospitality, institutional, leased/);
  assert.match(source, /first 5 years generally include standard replacement material and standard installation labor/);
  assert.match(source, /reported within 30 days after discovery/);
  assert.match(source, /Years 1-5 use the applicable manufacturer warranty; years 6-12 are Rolan PRO's own Extended Limited Warranty/);
  assert.match(source, /power supply, transformer, controller, or related control device is covered for 5 years/);
  assert.match(source, /may transfer once to a subsequent owner of the same property/);
  assert.match(source, /is not a guarantee against break-in, injury, glass breakage, penetration, or loss/);
  assert.match(source, /Rolan PRO's own clear SAF protective-film range/);
  assert.match(source, /SAF 50 - 2 mil, 1 ply, tensile strength 19,000 psi/);
  assert.match(source, /SAF 200 - 8 mil, 2 ply, 19,250 psi/);
  assert.match(source, /SAF 400 - 16 mil, 4 ply, 24,800 psi/);
  assert.match(source, /All six cards state VLT 98%, UV rejection 98%, and IR rejection 18%/);
  assert.match(source, /Never call the glass unbreakable, shatterproof, burglar-proof, bulletproof, blast-proof/);
  assert.match(source, /complete system: film, glass, frame, edge attachment or anchoring/);
  assert.match(source, /static-cling privacy patterns AT-001 through AT-028/);
  assert.match(source, /3D laser-rainbow static patterns are AT-029 through AT-035 and AT-044 through AT-048/);
  assert.match(source, /AT-C002 clear, grey, tea, or black 5 mm/);
  assert.match(source, /AT-C004 clear, tea, or grey 15 mm/);
  assert.match(source, /textured AT-S50 and prismatic AT-055B/);
  assert.match(source, /not verified performance ratings or confirmation of current stock/);
  assert.match(source, /do not promise complete privacy in every lighting condition/);
  assert.doesNotMatch(source, /Проверяю свободное время в CRM/);
  assert.match(source, /shouldUseQualificationPrompt\(attemptedBookingClaim, alreadyBooked\)/);
  assert.match(source, /shouldRestartBookedConversation\(attemptedBookingClaim, alreadyBooked\)/);
  assert.match(source, /state\.leadCapturedEventId = undefined/);
  assert.match(source, /event: "repeat_booking_started"/);
});

const WESLEY_FORM = `Hello! I filled out your form and would like to know more about your business.
Which window film service are you considering?: Solar / heat control film
Full name: Wesley Elsea
Phone number: (213) 791-0122
Email: wmelsea@example.org
Zip code: 90023`;

test("Worker reads the Meta instant-form summary instead of asking again", async () => {
  const { parseLeadFormMessage, knownLeadFacts } = await import(
    "../../../integrations/facebook-messenger-worker/src/booking"
  );
  const lead = parseLeadFormMessage(WESLEY_FORM);
  assert.equal(lead.name, "Wesley Elsea");
  assert.equal(lead.phone, "(213) 791-0122");
  assert.equal(lead.email, "wmelsea@example.org");
  assert.equal(lead.zip, "90023");
  assert.equal(lead.serviceType, "Solar Film");
  const facts = knownLeadFacts(lead);
  assert.match(facts, /NEVER ask/);
  assert.match(facts, /ZIP from the lead form: 90023/);
  assert.deepEqual(parseLeadFormMessage("Can I book an appointment?"), {});
  assert.deepEqual(parseLeadFormMessage("Note: call me after 5"), {});
});

test("Worker can offer slots once the form ZIP and property type are known", () => {
  assert.equal(
    leadReadyForBooking({
      name: "Wesley Elsea",
      phone: "(213) 791-0122",
      serviceType: "Solar Film",
      propertyType: "Business property",
      zip: "90023",
    }),
    true,
  );
  const payload = crmLeadPayload(
    { name: "A B", phone: "+12135550100", zip: "90023", city: "Mission Hills", callbackTime: "tomorrow 10am" },
    "evt",
    "psid",
    "page",
  );
  assert.equal(payload.city, "Mission Hills, 90023");
  assert.match(payload.message || "", /Preferred callback time: tomorrow 10am/);
});

test("Worker knows Los Angeles business hours and recognises a callback time", async () => {
  const { isBusinessHours, looksLikeCallbackTime } = await import(
    "../../../integrations/facebook-messenger-worker/src/booking"
  );
  assert.equal(isBusinessHours(new Date("2026-11-09T18:00:00.000Z")), true); // Mon 10:00 PT
  assert.equal(isBusinessHours(new Date("2026-11-10T07:00:00.000Z")), false); // Mon 23:00 PT
  assert.equal(isBusinessHours(new Date("2026-11-08T19:00:00.000Z")), false); // Sunday
  assert.equal(looksLikeCallbackTime("tomorrow around 10"), true);
  assert.equal(looksLikeCallbackTime("завтра утром"), true);
  assert.equal(looksLikeCallbackTime("ok"), false);
});

test("Worker answers a same-delivery message burst once and never shows a technical error", async () => {
  const { groupEventsBySender } = await import(
    "../../../integrations/facebook-messenger-worker/src/index"
  );
  const grouped = groupEventsBySender([
    { platform: "messenger", senderId: "1", eventId: "a", text: "Can I book an appointment?" },
    { platform: "messenger", senderId: "1", eventId: "b", text: WESLEY_FORM, ad: { adId: "456" } },
    { platform: "messenger", senderId: "2", eventId: "c", text: "hi" },
  ]);
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].eventId, "b");
  assert.equal(grouped[0].ad?.assist, true);
  assert.match(grouped[0].text, /Can I book an appointment\?\n[\s\S]*Full name: Wesley Elsea/);

  const source = workerSource();
  assert.doesNotMatch(source, /couldn't load|не загрузилось|No pude cargar/i);
  assert.match(source, /Do not announce or repeat that you are an AI/);
  assert.match(source, /answer honestly/);
});

// Owner, 2026-11-27: «бот должен определять, с какой рекламы пришёл клиент; если с рекламы смарта — сразу
// говорит про смарт и не спрашивает „смарт или защита?“».
test("the bot reads the ad from a Messenger event and takes the film from it", () => {
  const firstMessage = { sender: { id: "1" }, message: { mid: "m1", text: "Hi", referral: { source: "ADS", type: "OPEN_THREAD", ad_id: "120212345", ads_context_data: { ad_title: "Smart Film — privacy at the touch of a button" } } } };
  assert.deepEqual(readAdReferral(firstMessage), { adId: "120212345", adTitle: "Smart Film — privacy at the touch of a button" });
  assert.deepEqual(readAdReferral({ sender: { id: "1" }, referral: { ref: "solar_heat_dec", source: "SHORTLINK" } }), { ref: "solar_heat_dec" });
  assert.deepEqual(readAdReferral({ sender: { id: "1" }, postback: { title: "Get Started", referral: { ad_id: 77 } } }), { adId: "77" });
  assert.equal(readAdReferral({ sender: { id: "1" }, message: { text: "Hi" } }), null);
  assert.equal(readAdReferral({ referral: {} }), null);

  const smart = applyAdReferral({}, readAdReferral(firstMessage));
  assert.equal(smart.serviceType, "Smart Film");
  assert.equal(smart.adId, "120212345");
  assert.equal(applyAdReferral({}, { ref: "solar_heat_dec" }).serviceType, "Solar Film");
  assert.equal(applyAdReferral({}, { adTitle: "Rolan PRO — free consultation" }).serviceType, undefined, "an ad that names no film decides nothing");
  assert.equal(applyAdReferral({ serviceType: "Safety Film" }, { adTitle: "Smart Film" }).serviceType, "Safety Film", "what the customer said wins over the ad");
  assert.equal(applyAdReferral({ adId: "1" }, { adId: "2" }).adId, "1", "the first ad stays");

  const facts = knownLeadFacts(smart);
  assert.match(facts, /came from the Rolan PRO advertisement «Smart Film — privacy at the touch of a button»/);
  assert.match(facts, /Talk about Smart Film from your first reply and never ask which film or service they need\./);
  assert.doesNotMatch(knownLeadFacts({ name: "Anna" }), /advertisement/);

  const payload = crmLeadPayload({ ...smart, name: "Anna", phone: "+18185550100", callbackTime: "tomorrow at 10 AM" }, "e1", "1", "page");
  assert.equal(payload.ad_id, "120212345");
  assert.equal(payload.ad_title, "Smart Film — privacy at the touch of a button");
  assert.equal(payload.service_type, "Smart Film");
  assert.equal(payload.callback_time, "tomorrow at 10 AM");
});

// Owner, 2026-11-26: «если клиент просит позвонить, бот НИКОГДА не говорит „не могу“ — отвечает „да, наш
// коллега позвонит вам в рабочее время“, спрашивает контакт и передаёт менеджеру».
test("a customer who asks for a call gets «yes», and the number and the time reach the CRM", () => {
  assert.deepEqual(splitPhoneAndTime("818-555-0100, tomorrow at 10"), { phone: "818-555-0100", time: "tomorrow at 10" });
  assert.deepEqual(splitPhoneAndTime("call me at +1 (818) 555-0100 after 3pm"), { phone: "+1 (818) 555-0100", time: "call me at after 3pm" });
  assert.deepEqual(splitPhoneAndTime("tomorrow at 10"), { phone: "", time: "tomorrow at 10" });
  assert.deepEqual(splitPhoneAndTime("8185550100"), { phone: "8185550100", time: "" });

  const source = workerSource();
  assert.match(source, /When the customer asks for a phone call, a callback, or to speak with a person, the answer is always yes\. Never say that you cannot call/);
  assert.match(source, /set wantsCall to true/);
  assert.match(source, /if \(namedTime && leadReadyForCrm\(state\.lead\)\) await confirmCallback\(env, event, key, state, namedTime\);/);
  assert.match(source, /customerAsked \? \(name \? `Of course, \$\{name\}!` : "Of course!"\)/);
  assert.match(source, /Our colleague will call you during business hours \(Mon–Sat, 8 AM–6 PM Pacific\)\./);
  // Without a name and a number nobody can call: the bot does not say «we will call» until the lead is complete.
  assert.match(source, /if \(leadReadyForCrm\(state\.lead\)\) \{\s+await confirmCallback\(env, event, key, state\);\s+return;\s+\}/);
  // The chat opened from an ad with nothing typed: the ad is remembered, nothing is sent.
  assert.match(source, /if \(!event\.text\) \{\s+\/\/ Only «opened from an ad»: remember the ad for the first real message, say nothing yet\.\s+await persistState\(env, key, state\);/);
});


// A mocked Worker run: fake KV, assistant, Graph and CRM. Each webhook delivery is awaited to the end.
async function runWorker(deliveries: unknown[][], assistant: (call: number) => Record<string, unknown> | Promise<Record<string, unknown>>, gapMs = 0, object = "page", managerTalks = false) {
  const worker = (await import("../../../integrations/facebook-messenger-worker/src/index")).default;
  const kv = new Map<string, string>();
  const env = {
    ANTHROPIC_API_KEY: "k", PAGE_TOKEN: "t", PAGE_ID: "page", VERIFY_TOKEN: "v", MESSENGER_APP_SECRET: "offline",
    ROLANPRO_CRM_URL: "https://crm.test", ROLANPRO_CRM_SHARED_SECRET: "01234567890123456789012345678901",
    CHAT: {
      async get(key: string, options?: { type: "json" }) {
        const raw = kv.get(key) ?? null;
        return options?.type === "json" ? (raw ? JSON.parse(raw) : null) : raw;
      },
      async put(key: string, value: string) { kv.set(key, value); },
    },
  };
  const crm: Array<Record<string, unknown>> = [];
  const inbox: Array<{ conversations: Array<{ messages: Array<Record<string, unknown>> }> }> = [];
  const sent: string[] = [];
  let assistantCalls = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: unknown, init?: { body?: string }) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(init.body) : {};
    if (url.includes("api.anthropic.com")) {
      return new Response(JSON.stringify({ content: [{ type: "text", text: JSON.stringify(await assistant(assistantCalls++)) }] }), { status: 200 });
    }
    if (url.endsWith("/api/integrations/facebook-messenger/messages")) {
      inbox.push(body);
      return new Response(JSON.stringify({ data: { silent: managerTalks ? [{ platform: "messenger", external_contact_id: "1" }] : [] } }), { status: 200 });
    }
    if (url.startsWith("https://crm.test")) {
      crm.push(body);
      return new Response(JSON.stringify({ data: { id: "lead_1" } }), { status: 200 });
    }
    if (body?.message?.text) sent.push(body.message.text);
    return new Response("{}", { status: 200 });
  }) as typeof fetch;
  try {
    const pending: Promise<unknown>[] = [];
    for (const messaging of deliveries) {
      const events = messaging.map(event => ({ recipient: { id: "page" }, ...event as object }));
      const body = JSON.stringify({ object, entry: [{ id: "page", messaging: events }] });
      const signature = "sha256=" + createHmac("sha256", env.MESSENGER_APP_SECRET).update(body).digest("hex");
      const response = await worker.fetch(
        new Request("https://bot.test/", { method: "POST", body, headers: { "x-hub-signature-256": signature } }),
        env as never,
        { waitUntil: (promise: Promise<unknown>) => { pending.push(promise); } },
      );
      assert.equal(response.status, 200);
      if (gapMs) await new Promise((resolve) => setTimeout(resolve, gapMs));
    }
    await Promise.all(pending);
  } finally {
    globalThis.fetch = realFetch;
  }
  return { crm, inbox, sent, state: JSON.parse(kv.get("messenger:1") || "{}"), assistantCalls };
}

// Codex review of #728: «Call me tomorrow at 10, my number is 8185550100» from a customer with no name was
// answered «our manager will call you» while nothing reached the CRM — the manager never saw the callback.
test("a callback is confirmed only when it reaches the CRM; without a name the bot asks for it", async () => {
  const first = await runWorker(
    [[{ sender: { id: "1" }, message: { mid: "m1", text: "Call me tomorrow at 10, my number is 8185550100" } }]],
    () => ({ reply: "", stage: "qualifying", wantsCall: true, lead: { phone: "8185550100", callbackTime: "tomorrow at 10" } }),
  );
  assert.equal(first.crm.length, 0);
  assert.equal(first.state.stage, "callback_requested", "not «callback_set»: nobody has been told to call yet");
  assert.equal(first.state.lead.callbackTime, "tomorrow at 10", "the time is kept for the CRM");
  assert.equal(first.sent.length, 1);
  assert.match(first.sent[0], /^Of course! Our colleague will call you during business hours/);
  assert.match(first.sent[0], /May I have your name/);
  assert.doesNotMatch(first.sent[0], /Got it|What time works best/);

  const named = await runWorker(
    [[{ sender: { id: "1" }, message: { mid: "m1", text: "Call me tomorrow at 10, my number is 8185550100. Anna" } }]],
    () => ({ reply: "", stage: "qualifying", wantsCall: true, lead: { name: "Anna", phone: "8185550100", callbackTime: "tomorrow at 10" } }),
  );
  assert.equal(named.crm.length, 1);
  assert.equal(named.crm[0].callback_time, "tomorrow at 10");
  assert.equal(named.state.stage, "callback_set");
  assert.match(named.sent[0], /^Got it, Anna — our manager will call you tomorrow at 10/);
});

// Codex review of #728: the ad came with the first message, a second message arrived in its own webhook
// inside the debounce window, and the answer was built from the second event — the ad was lost.
test("the ad survives a burst delivered as two webhooks", async () => {
  const ad = { source: "ADS", type: "OPEN_THREAD", ad_id: "120212345", ads_context_data: { ad_title: "Smart Film — privacy at the touch of a button" } };
  const result = await runWorker(
    [
      [{ sender: { id: "1" }, message: { mid: "m1", text: "Hi", referral: ad } }],
      [{ sender: { id: "1" }, message: { mid: "m2", text: "How much is it?" } }],
    ],
    () => ({ reply: "Happy to help with Smart Film.", stage: "qualifying", lead: {} }),
    300,
  );
  assert.equal(result.assistantCalls, 1, "one answer for the burst");
  assert.equal(result.state.lead.adId, "120212345");
  assert.equal(result.state.lead.adTitle, "Smart Film — privacy at the touch of a button");
  assert.equal(result.state.lead.serviceType, "Smart Film");
});

test("Worker sends the model's plain-words answer instead of a canned fallback", async () => {
  const { parseAssistantOutput } = await import(
    "../../../integrations/facebook-messenger-worker/src/index"
  );
  assert.equal(
    parseAssistantOutput('{"reply":"Hi","stage":"qualifying","escalate":false}').reply,
    "Hi",
  );
  assert.equal(
    parseAssistantOutput("Smart glass is a great fit for a living room.", "new").reply,
    "Smart glass is a great fit for a living room.",
  );
  assert.throws(() => parseAssistantOutput('{"reply": "cut off'));
});

test("Worker keeps the smart-glass ad product when the customer only says privacy", () => {
  const lead = normalizeLeadData({ adTitle: "Switchable privacy glass" }, "I want privacy for my living room");
  assert.equal(lead.serviceType, "Smart Film");
  assert.equal(
    normalizeLeadData({ adTitle: "Switchable privacy glass" }, "actually I need frosted film").serviceType,
    "Decorative Film",
  );
});

test("signed ad-only delivery survives later contact, conflicting ad and assistant output", async () => {
  const sender = { id: "1" }, timestamp = Date.now() - 86_400_000;
  const result = await runWorker([
    [{ sender, timestamp, referral: { source: "ADS", ad_id: "12345" } }],
    [{ sender, timestamp: timestamp + 5000, message: { mid: "later", text: "Call me tomorrow at 10",
      referral: { source: "ADS", ad_id: "999" } } }],
  ], () => ({ reply: "", stage: "qualifying", wantsCall: true, lead: {
    name: "Test", phone: "2025550101", adId: "999", adObservedAt: "forged", formSummary: "yes",
  } }), 20);
  assert.equal(result.assistantCalls, 1);
  assert.equal(result.crm.length, 1);
  assert.equal(result.crm[0].ad_id, "12345");
  assert.equal(result.crm[0].ad_source, "ADS");
  assert.equal(result.crm[0].ad_observed_at, new Date(timestamp).toISOString());
  assert.equal(result.crm[0].form_summary, undefined);
});

test("the Worker rejects tampering and ignores other recipients, echoes and unsafe ad IDs", async () => {
  const worker = (await import("../../../integrations/facebook-messenger-worker/src/index")).default;
  const request = new Request("https://bot.test", { method: "POST", body: "{}",
    headers: { "x-hub-signature-256": "sha256=" + "a".repeat(64) } });
  assert.equal((await worker.fetch(request, { MESSENGER_APP_SECRET: "offline", PAGE_ID: "page" } as never, {} as never)).status, 403);
  const sender = { id: "1" };
  const result = await runWorker([[{ sender, recipient: { id: "other" }, message: { text: "Hi" } },
    { sender, message: { text: "Hi", is_echo: true } }]], () => ({}));
  assert.equal(result.assistantCalls, 0);
  assert.equal(result.crm.length, 0);
  assert.equal(readAdReferral({ referral: { source: "ADS", ad_id: Number.MAX_SAFE_INTEGER + 1 } }), null);
  assert.equal(readAdReferral({ timestamp: Date.now(), postback: { referral: { source: "ADS", ad_id: "456" } } })?.adId, "456");
  assert.equal(readAdReferral({ timestamp: Date.now(), referral: { source: "SHORTLINK", ad_id: "456" } })?.observedAt, undefined);
});

test("a form summary opened from an ad stays a form across a retry", async () => {
  const event = { sender: { id: "1" }, timestamp: Date.now() - 1000,
    message: { mid: "form", text: "Full name: Test Person\nPhone number: 2025550101\nCall me tomorrow at 10",
      referral: { source: "ADS", ad_id: "12345" } } };
  const result = await runWorker([[event], [event]],
    () => ({ reply: "", stage: "qualifying", wantsCall: true, lead: { callbackTime: "tomorrow at 10" } }), 30);
  assert.equal(result.crm.length, 1);
  assert.equal(result.crm[0].form_summary, true);
});

test("typed contact details keep paid first touch, later ads never replace an organic start", async () => {
  const sender = { id: "1" }, timestamp = Date.now() - 1000;
  const organic = { sender, timestamp, message: { mid: "first", text: "Hello", quick_reply: { payload: "Hi" } } };
  const ad = { sender, timestamp: timestamp + 100, referral: { source: "ADS", ad_id: "12345" } };
  const contact = { sender, timestamp: timestamp + 200,
    message: { mid: "contact", text: "Name: Test Person\nPhone: 2025550101", quick_reply: { payload: "Contact" } } };
  const reply = () => ({ reply: "Hello", stage: "qualifying" });
  const paid = await runWorker([[ad], [contact]], reply, 20);
  assert.equal(paid.crm[0].ad_source, "ADS");
  assert.equal(paid.crm[0].form_summary, undefined);
  const later = await runWorker([[organic], [ad], [contact]], reply, 20);
  assert.equal(later.crm.length, 1);
  assert.equal(later.crm[0].ad_id, "12345");
  assert.equal(later.crm[0].ad_assist, true);
  const overlap = await runWorker([[organic], [{ ...contact, referral: ad.referral }]], async call => {
    if (!call) await new Promise(resolve => setTimeout(resolve, 100));
    return reply();
  }, 20);
  assert.equal(overlap.crm[0].ad_assist, true);
  const burst = await runWorker([[{ ...organic, message: { mid: "first", text: "Hello" } }], [ad],
    [{ ...ad, message: { mid: "later", text: contact.message.text } }]], reply, 20);
  assert.equal(burst.crm[0].ad_assist, true);
  const instagram = await runWorker([[{ ...contact, referral: { ...ad.referral,
    ads_context_data: { ad_title: "Smart Film" } } }]], reply, 0, "instagram");
  assert.equal(instagram.crm[0].ad_id, "12345");
  assert.equal(instagram.crm[0].service_type, "Smart Film");
  assert.equal(instagram.crm[0].ad_source, undefined);
});

// Owner, 2026-12-28: «чтобы можно было видеть переписку». Every message goes to the CRM; when a manager has
// answered from there, the bot stays silent and only remembers what the customer says.
test("the CRM gets both sides of the conversation, and the bot is silent while a manager talks", async () => {
  const hello = [[{ sender: { id: "1" }, timestamp: Date.now(), message: { mid: "m1", text: "How much is it?" } }]];
  const answer = () => ({ reply: "Happy to help.", stage: "qualifying", lead: {} });
  const usual = await runWorker(hello, answer);
  const saved = usual.inbox.flatMap(item => item.conversations).flatMap(item => item.messages);
  assert.deepEqual(saved.map(message => [message.direction, message.author, message.text]), [
    ["in", "client", "How much is it?"], ["out", "bot", usual.sent[0]],
  ]);
  const silent = await runWorker(hello, answer, 0, "page", true);
  assert.equal(silent.assistantCalls, 0);
  assert.deepEqual(silent.sent, []);
  assert.equal(silent.state.history.at(-1).content, "How much is it?");
});

async function askWorker(payload: unknown, graph: { status: number; body: unknown }, secret = "01234567890123456789012345678901") {
  const { handleCrmRequest } = await import("../../../integrations/facebook-messenger-worker/src/inbox");
  const raw = JSON.stringify(payload);
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const calls: Array<{ url: string; body: Record<string, unknown> | null }> = [];
  const remembered: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: unknown, init?: { body?: string }) => {
    calls.push({ url: String(input), body: init?.body ? JSON.parse(init.body) : null });
    return new Response(JSON.stringify(graph.body), { status: graph.status });
  }) as typeof fetch;
  try {
    const response = await handleCrmRequest(
      new Request("https://bot.test/crm/inbox", { method: "POST", body: raw, headers: {
        "x-rolanpro-timestamp": timestamp, "x-rolanpro-signature": await signCrmBody(raw, timestamp, secret),
      } }),
      { PAGE_TOKEN: "t", PAGE_ID: "page", ROLANPRO_CRM_URL: "https://crm.test", ROLANPRO_CRM_SHARED_SECRET: "01234567890123456789012345678901" } as never,
      async (_contact, words) => { remembered.push(words); },
    );
    return { status: response.status, json: await response.json() as Record<string, any>, calls, remembered };
  } finally {
    globalThis.fetch = realFetch;
  }
}

test("a manager's text and file leave only on a signed request of the CRM", async () => {
  const to = { action: "send", platform: "messenger", external_contact_id: "1" };
  const sent = { status: 200, body: { message_id: "mid.1" } };
  const words = await askWorker({ ...to, text: "Saturday works" }, sent);
  assert.deepEqual(words.json, { data: { message_id: "mid.1" } });
  assert.deepEqual(words.calls[0].body, { recipient: { id: "1" }, messaging_type: "RESPONSE", message: { text: "Saturday works" } });
  assert.deepEqual(words.remembered, ["Saturday works"]);

  const photo = await askWorker({ ...to, attachment: { type: "image", url: "https://crm.test/api/public/files?key=a" } }, sent);
  assert.deepEqual(photo.calls[0].body?.message, { attachment: { type: "image", payload: { url: "https://crm.test/api/public/files?key=a" } } });
  assert.deepEqual(photo.remembered, ["[image sent to the customer]"]);

  const forged = await askWorker({ ...to, text: "x" }, sent, "another-secret-another-secret-123");
  assert.equal(forged.status, 401);
  assert.equal(forged.calls.length, 0);
  for (const bad of [to, { ...to, attachment: { type: "image", url: "http://crm.test/a" } }, { action: "drop" }]) {
    const refused = await askWorker(bad, sent);
    assert.equal(refused.status, 400);
    assert.equal(refused.calls.length, 0);
  }
  const late = await askWorker({ ...to, text: "x" }, { status: 400, body: { error: { message: "This message is sent outside of allowed window.", error_subcode: 2018278 } } });
  assert.equal(late.json.errors[0].code, "window_closed");
  assert.deepEqual(late.remembered, []);
});

test("the page's own history is read with names, sides and photos", async () => {
  const page = await askWorker({ action: "conversations", platform: "messenger" }, { status: 200, body: {
    data: [{ participants: { data: [{ id: "page", name: "Rolan PRO" }, { id: "1", name: "Anna Test" }] }, messages: { data: [
      { id: "a", message: "Hello", from: { id: "page" }, created_time: "2026-12-28T16:00:00+0000" },
      { id: "b", message: "", from: { id: "1" }, created_time: "2026-12-28T15:00:00+0000", attachments: { data: [{ mime_type: "image/jpeg", image_data: { url: "https://scontent.fbcdn.net/a.jpg" } }] } },
    ] } }],
    paging: { next: "x", cursors: { after: "next-page" } },
  } });
  const [conversation] = page.json.data.conversations;
  assert.equal(conversation.contact_name, "Anna Test");
  assert.deepEqual(conversation.messages.map((message: any) => [message.direction, message.author, message.attachments?.[0].type ?? message.text]), [["out", "page", "Hello"], ["in", "client", "image"]]);
  assert.equal(page.json.data.after, "next-page");
});
