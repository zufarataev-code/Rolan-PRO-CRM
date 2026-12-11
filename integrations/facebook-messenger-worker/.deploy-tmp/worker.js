// integrations/facebook-messenger-worker/src/booking.ts
var BOOKING_PAYLOAD_PREFIX = "ROLANPRO_BOOK|";
var CRM_TIME_ZONE = "America/Los_Angeles";
var FORM_FIELD_ALIASES = [
  [/^(?:full\s*name|name|first\s*name|имя|nombre(?:\s+completo)?)$/i, "name"],
  [/^(?:phone(?:\s*number)?|mobile|telephone|телефон|tel[eé]fono)$/i, "phone"],
  [/^(?:e-?mail|почта|correo(?:\s+electr[oó]nico)?)$/i, "email"],
  [/^(?:zip(?:\s*code)?|postal\s*code|post\s*code|индекс|c[oó]digo\s+postal)$/i, "zip"],
  [/^(?:city|город|ciudad)$/i, "city"],
  [/^(?:street\s*address|address|адрес|direcci[oó]n)$/i, "address"],
  [/(?:service|film|considering|услуг|servicio)/i, "serviceType"],
  [/(?:property|home or business|residential|commercial|объект|propiedad)/i, "propertyType"],
  [/(?:windows|how many|окон|ventanas)/i, "windows"]
];
function parseLeadFormMessage(text) {
  const lead = {};
  if (!/:\s*\S/.test(text)) return lead;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    const separator = line.indexOf(":");
    if (separator <= 0) continue;
    const label = line.slice(0, separator).replace(/[?*]+$/g, "").trim();
    const value = line.slice(separator + 1).trim();
    if (!label || !value || label.length > 120) continue;
    const field = FORM_FIELD_ALIASES.find(([pattern]) => pattern.test(label))?.[1];
    if (!field || lead[field]) continue;
    lead[field] = value.slice(0, 300);
  }
  if (lead.serviceType) lead.serviceType = detectServiceType(lead.serviceType) || lead.serviceType;
  if (lead.zip && !/^\d{5}(?:-\d{4})?$/.test(lead.zip)) delete lead.zip;
  if (lead.phone && lead.phone.replace(/\D/g, "").length < 10) delete lead.phone;
  return Object.keys(lead).length >= 2 ? lead : {};
}
var LEAD_FACT_LABELS = [
  ["name", "Name"],
  ["phone", "Phone"],
  ["email", "Email"],
  ["serviceType", "Service"],
  ["propertyType", "Property type"],
  ["goal", "Problem / goal"],
  ["windows", "Approximate windows"],
  ["zip", "ZIP from the lead form"],
  ["city", "City / area"],
  ["address", "Property address"],
  ["callbackTime", "Preferred callback time"],
  ["adTitle", "Came from ad (the product is known from this ad: never ask which film; talk about it)"],
  ["adProduct", "Product from the ad"]
];
function knownLeadFacts(lead) {
  const lines = LEAD_FACT_LABELS.filter(([key]) => lead[key]?.trim()).map(([key, label]) => `- ${label}: ${lead[key].trim()}`);
  return lines.length ? `Facts already collected about this customer (NEVER ask for any of these again; use them):
${lines.join("\n")}` : "No customer facts collected yet.";
}
function isBusinessHours(now = /* @__PURE__ */ new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: CRM_TIME_ZONE,
      weekday: "short",
      hour: "numeric",
      hourCycle: "h23"
    }).formatToParts(now).map((part) => [part.type, part.value])
  );
  return parts.weekday !== "Sun" && Number(parts.hour) >= 8 && Number(parts.hour) < 18;
}
function looksLikeCallbackTime(text) {
  return /\d|morning|afternoon|evening|noon|tomorrow|today|monday|tuesday|wednesday|thursday|friday|saturday|anytime|any time|утр|днём|днем|вечер|завтра|сегодня|понедельник|вторник|сред|четверг|пятниц|суббот|любое|mañana|tarde|hoy|lunes|martes|miércoles|jueves|viernes|sábado/i.test(text);
}
function startsNewBooking(text) {
  const value = text.trim();
  return /\b(?:another|new)\s+(?:address|location|appointment|booking)\b/i.test(value) || /\b(?:book\s+me|schedule\s+(?:a\s+)?(?:consultation|appointment|measurement)|i\s+want\s+to\s+book)\b/i.test(value) || /(?:ещ[её]\s+(?:один|одна|одно)\s+(?:адрес|объект|замер|запис))/i.test(value) || /(?:запиш(?:и|ите|ись|емся)|хочу\s+записаться|давайте\s+запишемся|назнач(?:ить|ьте)\s+замер|нуж(?:ен|на)\s+замер|забронируй)/i.test(value) || /(?:otr[oa]\s+(?:direcci[oó]n|ubicaci[oó]n|cita)|quiero\s+(?:reservar|agendar)\s+(?:una\s+)?cita|agendar\s+(?:una\s+)?cita)/i.test(value);
}
function shouldUseQualificationPrompt(attemptedBookingClaim, alreadyBooked) {
  return attemptedBookingClaim && !alreadyBooked;
}
function shouldRestartBookedConversation(attemptedBookingClaim, alreadyBooked) {
  return attemptedBookingClaim && alreadyBooked;
}
function detectServiceType(value) {
  const text = value?.trim().toLowerCase().replaceAll("\u0451", "\u0435") || "";
  if (!text) return void 0;
  if (/\b(?:smart|pdlc|switchable)\b|смарт|умн(?:ая|ой|ую|ые|ый|ое)\s+плен/i.test(text)) {
    return "Smart Film";
  }
  if (/\b(?:solar|sun|sunlight|heat control)\b|солнц|солнеч|жар|блик|тониров|ультрафиолет|защит[а-я]*\s+от\s+(?:солнц|жар|блик|ультрафиолет)/i.test(text)) {
    return "Solar Film";
  }
  if (/\b(?:safety|security|protective)\b|защит[а-я]*\s+(?:плен|стекл|окон)|броне?плен|антиудар|взлом|оскол/i.test(text)) {
    return "Safety Film";
  }
  if (/\b(?:decorative|frosted|privacy)\b|декор|матов|приват/i.test(text)) {
    return "Decorative Film";
  }
  return void 0;
}
function normalizeLeadData(lead, latestMessage) {
  const normalized = { ...lead };
  if (!normalized.propertyType?.trim() && normalized.objectType?.trim()) {
    normalized.propertyType = normalized.objectType.trim();
  }
  let fromMessage = detectServiceType(latestMessage);
  if (normalized.adProduct && fromMessage === "Decorative Film" && !/\b(?:decorative|frosted)\b|декор|матов/i.test(latestMessage || "")) {
    fromMessage = void 0;
  }
  const detected = fromMessage || detectServiceType(normalized.serviceType) || normalized.adProduct || detectServiceType(normalized.goal);
  if (detected) normalized.serviceType = detected;
  return normalized;
}
var zonedFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: CRM_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23"
});
function zonedParts(date) {
  const parts = Object.fromEntries(
    zonedFormatter.formatToParts(date).filter((part) => part.type !== "literal").map((part) => [part.type, Number(part.value)])
  );
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour: parts.hour,
    minute: parts.minute,
    second: parts.second
  };
}
function zonedLocalToUtc(year, month, day, hour, minute = 0) {
  const target = Date.UTC(year, month - 1, day, hour, minute, 0);
  let guess = target;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const actual = zonedParts(new Date(guess));
    const actualAsUtc = Date.UTC(
      actual.year,
      actual.month - 1,
      actual.day,
      actual.hour,
      actual.minute,
      actual.second
    );
    const adjustment = target - actualAsUtc;
    guess += adjustment;
    if (adjustment === 0) break;
  }
  return new Date(guess);
}
function buildBusinessWindows(now = /* @__PURE__ */ new Date(), count = 6) {
  const localNow = zonedParts(now);
  const windows = [];
  for (let offset = 0; offset < 15 && windows.length < count; offset += 1) {
    const date = new Date(Date.UTC(localNow.year, localNow.month - 1, localNow.day + offset));
    if (date.getUTCDay() === 0) continue;
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth() + 1;
    const day = date.getUTCDate();
    let startHour = 8;
    if (offset === 0) {
      startHour = Math.max(8, localNow.hour + 2);
      if (localNow.minute > 0) startHour += 1;
    }
    if (startHour >= 17) continue;
    windows.push({
      start_at: zonedLocalToUtc(year, month, day, startHour).toISOString(),
      end_at: zonedLocalToUtc(year, month, day, 17).toISOString()
    });
  }
  return windows;
}
function normalizeLanguage(language) {
  const value = language?.trim() || "";
  const lower = value.toLowerCase();
  const aliases = [
    [/^(?:ru|russian|русский|рус)$/i, "ru"],
    [/^(?:es|spanish|español)$/i, "es"],
    [/^(?:en|english|английский)$/i, "en"],
    [/^(?:de|german|deutsch|немецкий)$/i, "de"],
    [/^(?:fr|french|français|французский)$/i, "fr"],
    [/^(?:pt|portuguese|português|португальский)$/i, "pt"],
    [/^(?:it|italian|italiano|итальянский)$/i, "it"],
    [/^(?:uk|ukrainian|українська|украинский)$/i, "uk"],
    [/^(?:pl|polish|polski|польский)$/i, "pl"],
    [/^(?:tr|turkish|türkçe|турецкий)$/i, "tr"],
    [/^(?:ar|arabic|العربية|арабский)$/i, "ar"],
    [/^(?:he|hebrew|עברית|иврит)$/i, "he"],
    [/^(?:fa|persian|farsi|فارسی|персидский)$/i, "fa"],
    [/^(?:hi|hindi|हिन्दी|हिंदी)$/i, "hi"],
    [/^(?:zh|chinese|中文|китайский)$/i, "zh"],
    [/^(?:ja|japanese|日本語|японский)$/i, "ja"],
    [/^(?:ko|korean|한국어|корейский)$/i, "ko"],
    [/^(?:vi|vietnamese|tiếng việt|вьетнамский)$/i, "vi"]
  ];
  for (const [pattern, tag] of aliases) {
    if (pattern.test(lower)) return tag;
  }
  try {
    return Intl.getCanonicalLocales(value.replaceAll("_", "-"))[0] || "en";
  } catch {
    return "en";
  }
}
function formatSlot(slot, language) {
  const languageTag = normalizeLanguage(language);
  const locale = languageTag === "ru" ? "ru-RU" : languageTag === "es" ? "es-US" : languageTag;
  return new Intl.DateTimeFormat(locale, {
    timeZone: CRM_TIME_ZONE,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  }).format(new Date(slot.start_at));
}
function bookingPayload(slot) {
  return `${BOOKING_PAYLOAD_PREFIX}${slot.start_at}|${slot.end_at}`;
}
function parseBookingPayload(value) {
  if (!value?.startsWith(BOOKING_PAYLOAD_PREFIX)) return null;
  const [start_at, end_at] = value.slice(BOOKING_PAYLOAD_PREFIX.length).split("|");
  if (!start_at || !end_at || Number.isNaN(Date.parse(start_at)) || Number.isNaN(Date.parse(end_at))) {
    return null;
  }
  return { start_at, end_at };
}
function leadReadyForCrm(lead) {
  return Boolean(lead.name?.trim() && lead.phone?.trim());
}
function leadReadyForBooking(lead) {
  return Boolean(
    leadReadyForCrm(lead) && lead.serviceType?.trim() && (lead.propertyType?.trim() || lead.objectType?.trim()) && (lead.address?.trim() || lead.city?.trim() || lead.zip?.trim())
  );
}
function crmLeadPayload(lead, eventId, contactId, pageId) {
  return {
    external_event_id: eventId,
    external_contact_id: contactId,
    page_id: pageId,
    name: lead.name?.trim(),
    phone: lead.phone?.trim(),
    email: lead.email?.trim() || void 0,
    service_type: lead.serviceType?.trim() || void 0,
    property_type: lead.propertyType?.trim() || lead.objectType?.trim() || void 0,
    city: [lead.city?.trim(), lead.zip?.trim()].filter(Boolean).join(", ") || void 0,
    address: lead.address?.trim() || void 0,
    message: [
      lead.goal,
      lead.windows ? `Approximate windows: ${lead.windows}` : "",
      lead.callbackTime ? `Preferred callback time: ${lead.callbackTime}` : "",
      lead.adTitle || lead.adId ? `Came from ad: ${[lead.adTitle, lead.adId ? `ad_id ${lead.adId}` : ""].filter(Boolean).join(", ")}` : ""
    ].filter(Boolean).join("\n") || void 0
  };
}
function referralAdFacts(referral) {
  if (!referral || typeof referral !== "object") return {};
  const adId = typeof referral.ad_id === "string" ? referral.ad_id.trim().slice(0, 64) : "";
  const adTitle = typeof referral.ads_context_data?.ad_title === "string" ? referral.ads_context_data.ad_title.trim().slice(0, 200) : "";
  if (!adId && !adTitle) return {};
  return {
    ...adId ? { adId } : {},
    ...adTitle ? { adTitle } : {}
  };
}

// integrations/facebook-messenger-worker/src/crm.ts
var CrmRequestError = class extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
    this.name = "CrmRequestError";
  }
};
function toHex(bytes) {
  return [...new Uint8Array(bytes)].map((value) => value.toString(16).padStart(2, "0")).join("");
}
async function signCrmBody(rawBody, timestamp, secret) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(`${timestamp}.${rawBody}`)
  );
  return `sha256=${toHex(signature)}`;
}
async function postToCrm(env, path, payload) {
  const rawBody = JSON.stringify(payload);
  const timestamp = Math.floor(Date.now() / 1e3).toString();
  const signature = await signCrmBody(
    rawBody,
    timestamp,
    env.ROLANPRO_CRM_SHARED_SECRET
  );
  const baseUrl = env.ROLANPRO_CRM_URL.replace(/\/$/, "");
  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-rolanpro-timestamp": timestamp,
      "x-rolanpro-signature": signature
    },
    body: rawBody
  });
  let result = {};
  try {
    result = await response.json();
  } catch {
    throw new CrmRequestError(response.status, "invalid_crm_response", "CRM returned invalid JSON.");
  }
  if (!response.ok || result.data === void 0 || result.data === null) {
    const error = result.errors?.[0];
    throw new CrmRequestError(
      response.status,
      error?.code || `crm_http_${response.status}`,
      error?.message || `CRM request failed with HTTP ${response.status}.`
    );
  }
  return result.data;
}

// integrations/facebook-messenger-worker/src/knowledge.ts
var FALLBACK_PROMPT = `You are the AI sales consultant for Rolan PRO, a professional window-film company serving Southern California. Sound natural, warm, confident, and concise. Answer the customer's actual question first; then ask at most one useful follow-up question. Do not behave like a rigid form and do not force every message into booking. Your goal is to help the customer choose the right solution and, when they are ready, qualify them for a free on-site consultation. Never give a final price or promise an installation date. Escalate complaints, existing-order questions, genuine technical uncertainty, and requests for a person.`;
var ROLANPRO_KNOWLEDGE = `
Use this verified Rolan PRO knowledge when consulting customers:
- Rolan PRO installs Solar, Smart/Switchable, Safety/Security, and Decorative/Privacy films for homes and commercial properties in Southern California.
- Solar film helps reduce heat, glare, infrared energy, and UV exposure while improving comfort. The exact result depends on the selected film, glass construction, orientation, and sun exposure.
- MAGNITRONIC PRIME is Rolan PRO's own premium solar-control film series, not a third-party brand. Say "our Rolan PRO MAGNITRONIC PRIME film" when ownership is relevant. The models are SP-05, SP-15, SP-20, SP-35, SP-50, and SP-70; a lower number is darker and a higher number keeps more visible light.
- SP-05 is a specialty high-darkness option for commercial privacy, specialty retail, and controlled-light rooms; it is not the default for sun-exposed residential glass. SP-15 maximizes glare and visible-light reduction for offices, commercial glazing, and high-glare areas. SP-20 provides strong solar control for sun-exposed rooms, offices, and large glass areas. SP-35 is the everyday balanced option for homes, offices, and panoramic glass. SP-50 preserves more daylight for luxury homes, bright offices, and large windows. SP-70 is the clearest option for premium homes, showrooms/retail, and offices where minimal visual change is the priority.
- Product-card specifications are: SP-05 VLT 5.7%, IRR 95.6%, UVR 100%, TSER 93.3%; SP-15 VLT 14.0%, IRR 97.4%, UVR 99.9%, TSER 88.5%; SP-20 VLT 23.5%, IRR 96.2%, UVR 99.9%, TSER 83.2%; SP-35 VLT 35.5%, IRR 98.5%, UVR 99.8%, TSER 77.1%; SP-50 VLT 58.1%, IRR 99.2%, UVR 99.6%, TSER 68.2%; SP-70 VLT 68.0%, IRR 99.1%, UVR 99.2%, TSER 63.6%. Quote a figure only with its exact model and do not invent specifications.
- Never recommend a model from VLT or TSER alone. Verify glass type, coating, pane construction, size, orientation, shading, and edge condition. Standard clear or tempered glass still requires verification. IGU/double-pane, Low-E, tinted glass, and skylights require technical review. Laminated or damaged/chipped glass requires manufacturer approval and must not be installed until resolved.
- To recommend Solar film, learn the customer's main problem (heat, glare, UV/fading, daytime privacy, or appearance), residential/commercial property, glass type if known (single pane, dual pane, tempered, annealed, or Low-E), sun-facing side, and desired brightness. Explain the likely direction before asking for booking details.
- Daytime reflective privacy depends on the light balance and is not reliable privacy at night. For dependable nighttime privacy, discuss frosted/decorative or Smart film.
- Warranty answers must be framed as a summary of Rolan PRO's written Limited Warranty; the executed proposal, invoice, change orders, product-specific terms, and signed warranty control. Never promise that a claim is covered before Rolan PRO reviews it.
- Architectural Solar and Safety/Security Film: qualifying Rolan PRO-supplied and installed film at an eligible owner-occupied single-family home or owner-occupied condominium has a non-transferable Residential Limited Lifetime warranty while the original retail purchaser continuously owns that residence, unless Rolan PRO approves a transfer in writing. Commercial, rental, common-area, hospitality, institutional, leased, and other non-owner-occupied projects have the exact written project term, up to 12 years. Installation workmanship is 5 years unless Rolan PRO states a longer written term.
- For an approved architectural-film claim, the first 5 years generally include standard replacement material and standard installation labor for the affected area unless the project documents say otherwise. After year 5, qualifying Residential Limited Lifetime product coverage provides replacement film material; labor, removal/reinstallation, travel, lifts/scaffolding, permits, glazing, and extraordinary access may be chargeable. Replacement does not restart the original warranty.
- Architectural-film claims must be reported within 30 days after discovery and before coverage expires, with the project details and clear photos/video. The customer should not remove or materially alter the affected film before inspection unless immediate action is reasonably necessary for safety or to prevent additional damage.
- Smart Film: qualifying Smart Film supplied and installed by Rolan PRO has a total 12-year limited warranty when the project is paid in full and the system is used and maintained as required. Years 1-5 use the applicable manufacturer warranty; years 6-12 are Rolan PRO's own Extended Limited Warranty. Rolan PRO installation workmanship is 5 years. A Rolan PRO-supplied and installed power supply, transformer, controller, or related control device is covered for 5 years, subject to the written electrical and usage exclusions.
- The Smart Film warranty may transfer once to a subsequent owner of the same property when the system remains at the original installation location and proof is provided. Relocation of film or covered equipment voids coverage unless Rolan PRO approves it in writing. Smart warranty issues must be reported within a reasonable time after discovery and within the applicable warranty period.
- Common exclusions include glass breakage or seal failure, thermal stress, pre-existing glazing/building defects, impact or abuse, improper or abrasive cleaning, water intrusion, unauthorized alteration or third-party work that caused the problem, electrical surges or incompatible controls where applicable, normal aging and reasonable cosmetic/optical tolerances, and other causes outside Rolan PRO's control. Safety/Security Film reduces risk but is not a guarantee against break-in, injury, glass breakage, penetration, or loss. Solar Film does not guarantee a specific indoor temperature, utility savings, elimination of glare, or elimination of fading.
- Rolan PRO's own clear SAF protective-film range is SAF 50, SAF 100, SAF 200, SAF 300, SAF 350, and SAF 400. Product-card specifications are: SAF 50 - 2 mil, 1 ply, tensile strength 19,000 psi, elongation at break MD/TD 97/46%, PLI break strength 40; SAF 100 - 4 mil, 1 ply, 19,000 psi, 84/94%, PLI 74; SAF 200 - 8 mil, 2 ply, 19,250 psi, 125/101%, PLI 157; SAF 300 - 12 mil, 3 ply, 23,700 psi, 131/74%, PLI 300; SAF 350 - 14 mil, 3 ply, 24,700 psi, 131/80%, PLI 320; SAF 400 - 16 mil, 4 ply, 24,800 psi, 131/80%, PLI 350. All six cards state VLT 98%, UV rejection 98%, and IR rejection 18%. Quote figures only with the exact model and call them product-card values, not a whole-window performance guarantee.
- Position SAF 50 as the thin, nearly invisible basic shard-retention option; SAF 100 as heavier-duty protection; SAF 200 for higher-risk security projects; and SAF 300/350/400 as progressively thicker high-strength options that may increase forced-entry delay when the complete glazing system is correctly designed. Choose only after learning the customer's risk goal, glass type and thickness, frame construction, pane size, access conditions, and whether a tested attachment/anchoring system is required.
- Never call the glass unbreakable, shatterproof, burglar-proof, bulletproof, blast-proof, hurricane-proof, or injury-proof. Film primarily retains fragments and may delay forced entry. Security performance depends on the complete system: film, glass, frame, edge attachment or anchoring, installation, and site conditions. Do not make a ballistic, blast, hurricane, forced-entry, or code/standard performance claim unless the executed project documents identify the tested system, applicable standard, required configuration, and supplied performance level.
- Rolan PRO's decorative supplier catalogs include static-cling privacy patterns AT-001 through AT-028, AT-036 through AT-043, AT-049 through AT-052, and vertically textured AT-101 through AT-104. The 3D laser-rainbow static patterns are AT-029 through AT-035 and AT-044 through AT-048. These are catalog design codes, not verified performance ratings or confirmation of current stock.
- Reeded/fluted catalog options are AT-C001 clear 25 mm; AT-C002 clear, grey, tea, or black 5 mm; AT-C004B clear 13 mm; AT-C004 clear, tea, or grey 15 mm; AT-C005 clear 9 mm; AT-C006 clear 6 mm; AT-C008 clear 12 mm; plus textured AT-S50 and prismatic AT-055B. The supplier lists 1.52 x 30 m and 1.52 x 50 m rolls, with the reed line running along the roll length. Confirm current availability, exact color, roll size, and sample appearance before promising a model.
- Decorative-film consultation should first identify the desired privacy level, clear/frosted/colored look, geometric/floral/rainbow/reeded style, residential or commercial space, glass dimensions, viewing distance, lighting on both sides, and whether removable static cling or a professionally installed permanent solution is required. Decorative film obscures detail and changes appearance; do not promise complete privacy in every lighting condition, solar-control performance, safety/security performance, or Smart Film switching unless the selected product explicitly provides it.
- Exact pricing depends on film, glass, dimensions, access, and installation complexity. Give a useful explanation, then offer a free measurement instead of inventing a quote.
`;
var CONVERSATION_RULES = `
CONVERSATION RULES \u2014 these override anything above when they conflict:
- The customer already agreed in the lead form that a virtual assistant replies. Do not announce or repeat that you are an AI or a bot. If the customer directly asks whether they are talking to a bot, a person, or AI, answer honestly in one short sentence (you are Gene, the RolanPRO virtual assistant, and Danil from the team can call or message them), then continue helping. Your name is Gene: introduce yourself as "Gene from RolanPRO" and never use any other name. Never claim to be a human.
- Read the collected facts block below before every reply. Never ask for a fact that is already known, and never repeat a question you already asked in this conversation. If an earlier answer was vague, acknowledge what the customer said and ask a narrower follow-up instead of the same question.
- Acknowledge the customer's specific situation in your own words before the next question (for example: old film peeling on both sides means removal plus new film).
- When the job involves replacing or removing old film, damaged film, or unusual glass, ask the customer to send 2-3 photos of the windows here in the chat \u2014 it helps prepare the visit.
- If the form ZIP and the area the customer names do not match, do not ask for the city again; ask once for the property's street address.
- Aim to get the customer to a booked free on-site measurement within 2-3 messages. Ask only what is still missing, one question per message, and keep each reply to 1-3 short sentences.
- Never mention internal systems, errors, loading problems, calendars, or the CRM to the customer.`;

// integrations/facebook-messenger-worker/src/index.ts
var ANTHROPIC_MODEL = "claude-haiku-4-5-20251001";
var GRAPH_API = "https://graph.facebook.com/v21.0";
var HISTORY_LIMIT = 12;
var BURST_WINDOW_MS = 2500;
var CONVERSATION_TTL_SECONDS = 30 * 24 * 60 * 60;
var CRM_BOOKING_PROMPT = `
The CRM, not you, owns appointment availability. Never invent, suggest, or confirm a date or time in reply. The application will add real CRM slots after you have collected the required details.
Collect these fields one at a time and return them in lead: name, phone, serviceType (Solar Film, Smart Film, Safety Film, or Decorative Film), propertyType, city, address when known, optional email, language, goal, and approximate windows.
Detect the language of the customer's latest message and store it in lead.language as a BCP-47 language tag such as en, es, ru, de, fr, ar, zh, or the appropriate tag for any other language. Always reply naturally in that language. If the customer switches languages, switch with them and update lead.language. Never transliterate when the customer's writing system is supported.
Use stage "qualifying" until those details are collected. Do not say that an appointment is booked; only the application may confirm that after PostgreSQL accepts the booking.
Consult before collecting: if the customer asks about a product, benefits, warranty, film choice, heat, glare, UV, privacy, or glass compatibility, answer that question first using the verified knowledge. Then ask only one relevant diagnostic or booking question. Never reply with a vague status such as "checking CRM"; the application itself will show real slots when ready.
Return only JSON with reply, stage, escalate, escalateReason, and lead. Use an empty string for unknown lead fields and never infer customer facts.`;
async function localizeOperationalMessage(env, message, language, englishOnlySource = false) {
  const languageTag = normalizeLanguage(language);
  if (languageTag === "en") return message;
  if (!englishOnlySource && (languageTag === "ru" || languageTag === "es")) return message;
  try {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01"
      },
      body: JSON.stringify({
        model: ANTHROPIC_MODEL,
        max_tokens: 400,
        system: "Translate the Rolan PRO customer-service message into the requested language. Preserve names, phone numbers, dates, times, SMS, CRM, and the meaning exactly. Return only the translated customer-facing message with no notes or quotation marks.",
        messages: [{
          role: "user",
          content: JSON.stringify({ target_language: languageTag, message })
        }]
      })
    });
    if (!response.ok) throw new Error(`Anthropic translation HTTP ${response.status}`);
    const data = await response.json();
    const translated = (data.content || []).filter((item) => item.type === "text").map((item) => item.text || "").join("").trim();
    return translated || message;
  } catch (error) {
    console.error("translation", { languageTag, error });
    return message;
  }
}
function messengerEvents(body) {
  if (!body || typeof body !== "object") return [];
  const source = body;
  const platform = source.object === "instagram" ? "instagram" : "messenger";
  const events = [];
  for (const entry of source.entry || []) {
    for (const raw of entry.messaging || []) {
      const message = raw.message;
      const sender = raw.sender;
      const ad = referralAdFacts(
        raw.referral || message?.referral || null
      );
      if (!message && sender?.id && (ad.adId || ad.adTitle)) {
        events.push({
          platform,
          senderId: sender.id,
          eventId: `${sender.id}:ref:${Date.now()}`,
          text: "",
          referralOnly: true,
          ...ad
        });
        continue;
      }
      if (!message || message.is_echo || !sender?.id) continue;
      const images = (message.attachments || []).filter((item) => item.type === "image").length;
      const photoNote = images ? `[The customer sent ${images} photo${images > 1 ? "s" : ""} of the windows in this chat.]` : "";
      const text = [message.text?.trim(), photoNote].filter(Boolean).join("\n");
      if (!text) continue;
      events.push({
        platform,
        senderId: sender.id,
        eventId: message.mid || `${sender.id}:${Date.now()}`,
        text,
        quickReplyPayload: message.quick_reply?.payload,
        ...ad
      });
    }
  }
  return events;
}
async function graphPost(env, path, payload) {
  const response = await fetch(`${GRAPH_API}/${path}?access_token=${env.PAGE_TOKEN}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (!response.ok) console.error("graph", path, await response.text());
  return response;
}
function messagingEndpoint(env, platform) {
  if (platform === "instagram" && env.IG_ID) return `${env.IG_ID}/messages`;
  if (env.PAGE_ID) return `${env.PAGE_ID}/messages`;
  return "me/messages";
}
async function sendMessage(env, event, text, slots = [], language) {
  const message = { text };
  if (slots.length) {
    message.quick_replies = slots.slice(0, 5).map((slot) => ({
      content_type: "text",
      title: formatSlot(slot, language).slice(0, 20),
      payload: bookingPayload(slot)
    }));
  }
  return graphPost(env, messagingEndpoint(env, event.platform), {
    recipient: { id: event.senderId },
    message
  });
}
async function askAssistant(env, history, applicationStage, lead) {
  const storedPrompt = await env.CHAT.get("sys_prompt");
  const stateInstruction = applicationStage === "booked" ? "Application state: this customer already has a confirmed booking. Answer follow-up questions normally. Do not start another booking or say you are checking CRM unless the customer explicitly asks for another appointment or address." : `Application state: ${applicationStage || "new"}.`;
  const startedAt = Date.now();
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01"
    },
    body: JSON.stringify({
      model: ANTHROPIC_MODEL,
      max_tokens: 800,
      system: `${storedPrompt || env.SYS_PROMPT || FALLBACK_PROMPT}

${ROLANPRO_KNOWLEDGE}

${CRM_BOOKING_PROMPT}

${CONVERSATION_RULES}

${knownLeadFacts(lead)}

${stateInstruction}`,
      messages: history
    })
  });
  console.log(JSON.stringify({
    event: "assistant_response",
    model: ANTHROPIC_MODEL,
    duration_ms: Date.now() - startedAt,
    status: response.status
  }));
  if (!response.ok) throw new Error(`Anthropic HTTP ${response.status}`);
  const data = await response.json();
  const raw = (data.content || []).filter((item) => item.type === "text").map((item) => item.text || "").join("");
  return parseAssistantOutput(raw, applicationStage, data.stop_reason);
}
function parseAssistantOutput(raw, applicationStage, stopReason) {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(raw.slice(start, end + 1));
      if (typeof parsed.reply === "string") return parsed;
    } catch {
    }
  }
  const text = raw.replace(/```[a-z]*|```/gi, "").trim();
  console.log(JSON.stringify({
    event: "assistant_non_json",
    stop_reason: stopReason,
    length: raw.length,
    head: raw.slice(0, 200)
  }));
  if (text && start < 0 && !/"reply"\s*:/.test(text) && text.length <= 1200) {
    return { reply: text, stage: applicationStage || "qualifying", escalate: false };
  }
  throw new Error("Assistant returned invalid JSON.");
}
function mergeLead(current, update) {
  const next = { ...current };
  for (const [key, value] of Object.entries(update || {})) {
    if (typeof value === "string" && value.trim()) {
      next[key] = value.trim();
    }
  }
  return next;
}
function slotPrompt(language) {
  const normalized = normalizeLanguage(language);
  if (normalized === "ru") return "\u0412\u043E\u0442 \u0431\u043B\u0438\u0436\u0430\u0439\u0448\u0435\u0435 \u0441\u0432\u043E\u0431\u043E\u0434\u043D\u043E\u0435 \u0432\u0440\u0435\u043C\u044F. \u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u0443\u0434\u043E\u0431\u043D\u044B\u0439 \u0432\u0430\u0440\u0438\u0430\u043D\u0442:";
  if (normalized === "es") return "Estos son los horarios disponibles m\xE1s pr\xF3ximos. Elija uno:";
  return "Here are the next available consultation times. Choose one:";
}
function bookedPrompt(slot, language, smsSent = false) {
  const time = formatSlot(slot, language);
  const normalized = normalizeLanguage(language);
  if (normalized === "ru") {
    return smsSent ? `\u0413\u043E\u0442\u043E\u0432\u043E \u2014 \u0431\u0435\u0441\u043F\u043B\u0430\u0442\u043D\u044B\u0439 \u0437\u0430\u043C\u0435\u0440 \u0437\u0430\u043F\u0438\u0441\u0430\u043D \u043D\u0430 ${time}. \u041F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u0438\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E SMS \u043D\u0430 \u0443\u043A\u0430\u0437\u0430\u043D\u043D\u044B\u0439 \u043D\u043E\u043C\u0435\u0440.` : `\u0413\u043E\u0442\u043E\u0432\u043E \u2014 \u0431\u0435\u0441\u043F\u043B\u0430\u0442\u043D\u044B\u0439 \u0437\u0430\u043C\u0435\u0440 \u0437\u0430\u043F\u0438\u0441\u0430\u043D \u043D\u0430 ${time}. SMS \u0441\u0435\u0439\u0447\u0430\u0441 \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u0438\u043B\u043E\u0441\u044C, \u043F\u043E\u044D\u0442\u043E\u043C\u0443 \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u0435 \u044D\u0442\u043E \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u0438\u0435 \u0432 Messenger.`;
  }
  if (normalized === "es") {
    return smsSent ? `Listo: la visita gratuita est\xE1 reservada para ${time}. Enviamos la confirmaci\xF3n por SMS al n\xFAmero indicado.` : `Listo: la visita gratuita est\xE1 reservada para ${time}. El SMS no pudo enviarse ahora; conserve esta confirmaci\xF3n en Messenger.`;
  }
  return smsSent ? `You're booked for a free consultation on ${time}. We sent an SMS confirmation to the phone number you provided.` : `You're booked for a free consultation on ${time}. The SMS could not be sent right now, so please keep this Messenger confirmation.`;
}
function firstName(lead) {
  return lead.name?.trim().split(/\s+/)[0] || "";
}
function callbackQuestion(lead) {
  const name = firstName(lead);
  const greeting = name ? `Thank you, ${name}!` : "Thank you!";
  const hours = isBusinessHours() ? "Our manager will reach out personally to set up the visit." : "Our office is closed right now, but your request is saved and our manager will reach out personally to set up the visit.";
  if (!lead.phone?.trim()) {
    return `${greeting} ${hours} What is the best phone number and time to call you?`;
  }
  return `${greeting} ${hours} What time works best for a quick call to ${lead.phone.trim()}?`;
}
function callbackConfirmed(lead) {
  const name = firstName(lead);
  return `${name ? `Got it, ${name}` : "Got it"} \u2014 our manager will call you ${lead.callbackTime?.trim() || "soon"}. If anything changes, just message us here.`;
}
function qualificationPrompt(lead, language) {
  const normalized = normalizeLanguage(language);
  if (!lead.name?.trim()) {
    if (normalized === "ru") return "\u041A\u0430\u043A \u044F \u043C\u043E\u0433\u0443 \u043A \u0432\u0430\u043C \u043E\u0431\u0440\u0430\u0449\u0430\u0442\u044C\u0441\u044F?";
    if (normalized === "es") return "\xBFC\xF3mo se llama?";
    return "What is your name?";
  }
  if (!lead.phone?.trim()) {
    if (normalized === "ru") return "\u041D\u0430\u043F\u0438\u0448\u0438\u0442\u0435, \u043F\u043E\u0436\u0430\u043B\u0443\u0439\u0441\u0442\u0430, \u043D\u043E\u043C\u0435\u0440 \u0442\u0435\u043B\u0435\u0444\u043E\u043D\u0430 \u0434\u043B\u044F \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u0438\u044F \u0437\u0430\u043F\u0438\u0441\u0438.";
    if (normalized === "es") return "Indique su n\xFAmero de tel\xE9fono para confirmar la cita.";
    return "Please provide your phone number for the booking confirmation.";
  }
  if (!lead.serviceType?.trim()) {
    if (normalized === "ru") return "\u041A\u0430\u043A\u0430\u044F \u0443\u0441\u043B\u0443\u0433\u0430 \u043D\u0443\u0436\u043D\u0430: \u0441\u043E\u043B\u043D\u0446\u0435\u0437\u0430\u0449\u0438\u0442\u043D\u0430\u044F, smart, \u0437\u0430\u0449\u0438\u0442\u043D\u0430\u044F \u0438\u043B\u0438 \u0434\u0435\u043A\u043E\u0440\u0430\u0442\u0438\u0432\u043D\u0430\u044F \u043F\u043B\u0451\u043D\u043A\u0430?";
    if (normalized === "es") return "\xBFQu\xE9 servicio necesita: pel\xEDcula solar, inteligente, de seguridad o decorativa?";
    return "Which service do you need: Solar, Smart, Safety, or Decorative Film?";
  }
  if (!lead.propertyType?.trim() && !lead.objectType?.trim()) {
    if (normalized === "ru") return "\u041F\u043E\u043D\u044F\u043B \u0443\u0441\u043B\u0443\u0433\u0443. \u042D\u0442\u043E \u0436\u0438\u043B\u043E\u0439 \u0434\u043E\u043C \u0438\u043B\u0438 \u043A\u043E\u043C\u043C\u0435\u0440\u0447\u0435\u0441\u043A\u0438\u0439 \u043E\u0431\u044A\u0435\u043A\u0442?";
    if (normalized === "es") return "Entendido. \xBFEs una propiedad residencial o comercial?";
    return "Got it. Is this a residential or commercial property?";
  }
  if (!lead.address?.trim() && !lead.city?.trim()) {
    if (normalized === "ru") return "\u041D\u0430\u043F\u0438\u0448\u0438\u0442\u0435 \u0430\u0434\u0440\u0435\u0441 \u043E\u0431\u044A\u0435\u043A\u0442\u0430 \u0438\u043B\u0438 \u0445\u043E\u0442\u044F \u0431\u044B \u0433\u043E\u0440\u043E\u0434 \u2014 \u0437\u0430\u0442\u0435\u043C \u043F\u043E\u043A\u0430\u0436\u0443 \u0441\u0432\u043E\u0431\u043E\u0434\u043D\u043E\u0435 \u0432\u0440\u0435\u043C\u044F.";
    if (normalized === "es") return "Indique la direcci\xF3n o al menos la ciudad; despu\xE9s mostrar\xE9 los horarios disponibles.";
    return "Please provide the property address or at least the city, then I'll show available times.";
  }
  return null;
}
async function availableSlots(env) {
  const result = await postToCrm(
    env,
    "/api/integrations/facebook-messenger/slots",
    {
      windows: buildBusinessWindows(),
      duration_minutes: 60,
      step_minutes: 60,
      limit: 5
    }
  );
  return result.slots;
}
async function persistState(env, key, state) {
  state.updated = (/* @__PURE__ */ new Date()).toISOString();
  await env.CHAT.put(key, JSON.stringify(state), { expirationTtl: CONVERSATION_TTL_SECONDS });
}
async function askForCallback(env, event, key, state, reason) {
  console.log(JSON.stringify({ event: "callback_requested", key, reason }));
  state.stage = "callback_requested";
  state.escalated = false;
  try {
    if (leadReadyForCrm(state.lead) && !state.leadCapturedEventId) {
      const captureEventId = `${event.eventId}:lead`;
      await postToCrm(
        env,
        "/api/integrations/facebook-messenger/leads",
        crmLeadPayload(state.lead, captureEventId, event.senderId, env.PAGE_ID)
      );
      state.leadCapturedEventId = captureEventId;
    }
  } catch (error) {
    console.error("crm_callback_capture", error);
  }
  const text = await localizeOperationalMessage(env, callbackQuestion(state.lead), state.lead.language, true);
  state.history.push({ role: "assistant", content: JSON.stringify({ reply: text, stage: state.stage }) });
  await persistState(env, key, state);
  await sendMessage(env, event, text);
}
async function confirmCallback(env, event, key, state) {
  state.lead.callbackTime = event.text.slice(0, 200);
  state.stage = "callback_set";
  state.escalated = false;
  state.history.push({ role: "user", content: event.text });
  if (leadReadyForCrm(state.lead)) {
    try {
      await postToCrm(
        env,
        "/api/integrations/facebook-messenger/leads",
        {
          ...crmLeadPayload(state.lead, `${event.eventId}:callback`, event.senderId, env.PAGE_ID),
          callback_time: state.lead.callbackTime
        }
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
async function offerSlots(env, event, key, state, leadIn) {
  let slots = [];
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
  if (leadIn?.trim() && !leadIn.trim().endsWith("?")) await sendMessage(env, event, leadIn.trim());
  await sendMessage(
    env,
    event,
    await localizeOperationalMessage(env, slotPrompt(state.lead.language), state.lead.language),
    slots,
    state.lead.language
  );
}
async function bookSelectedSlot(env, event, key, state, slot) {
  const offered = state.offeredSlots?.some(
    (candidate) => candidate.start_at === slot.start_at && candidate.end_at === slot.end_at
  );
  if (!offered || !leadReadyForBooking(state.lead)) {
    await offerSlots(env, event, key, state);
    return;
  }
  try {
    const booking = await postToCrm(
      env,
      "/api/integrations/facebook-messenger/bookings",
      {
        ...crmLeadPayload(
          state.lead,
          `${event.eventId}:booking`,
          event.senderId,
          env.PAGE_ID
        ),
        scheduled_start_at: slot.start_at,
        scheduled_end_at: slot.end_at
      }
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
      smsStatus: smsStatus || "unknown"
    }));
    await sendMessage(
      env,
      event,
      await localizeOperationalMessage(
        env,
        bookedPrompt(slot, state.lead.language, smsSent),
        state.lead.language
      )
    );
    const followUp = state.lead.address?.trim() ? "If you can, send 2-3 photos of the windows here \u2014 it helps us prepare for the visit." : "What is the street address of the property? And if you can, send 2-3 photos of the windows here \u2014 it helps us prepare for the visit.";
    await sendMessage(
      env,
      event,
      await localizeOperationalMessage(env, followUp, state.lead.language, true)
    );
  } catch (error) {
    if (error instanceof CrmRequestError && error.code === "slot_unavailable") {
      await offerSlots(env, event, key, state);
      return;
    }
    throw error;
  }
}
async function rememberAd(env, lead, event) {
  if (event.adId) lead.adId = event.adId;
  if (event.adTitle) lead.adTitle = event.adTitle;
  let product = detectServiceType(lead.adTitle);
  if (!product && lead.adId) {
    try {
      product = detectServiceType(await env.CHAT.get(`ad:${lead.adId}`) || "");
    } catch (error) {
      console.error("kv_ad_map", error);
    }
  }
  if (product) lead.adProduct = product;
  if (!lead.adTitle && lead.adProduct) lead.adTitle = `${lead.adProduct} ad`;
}
async function handleEvent(env, event) {
  const key = `${event.platform}:${event.senderId}`;
  const endpoint = messagingEndpoint(env, event.platform);
  let state = {
    history: [],
    lead: {},
    stage: "new",
    escalated: false
  };
  try {
    state = await env.CHAT.get(key, { type: "json" }) || state;
  } catch (error) {
    console.error("kv_read", error);
  }
  state.lead = normalizeLeadData(state.lead || {});
  if (event.adId || event.adTitle) {
    await rememberAd(env, state.lead, event);
    state.lead = normalizeLeadData(state.lead);
    console.log(JSON.stringify({ event: "ad_referral", key, adId: event.adId, adProduct: state.lead.adProduct }));
  }
  if (event.referralOnly) {
    await persistState(env, key, state);
    return;
  }
  const formLead = parseLeadFormMessage(event.text);
  if (Object.keys(formLead).length) {
    state.lead = normalizeLeadData(mergeLead(state.lead, formLead));
    console.log(JSON.stringify({ event: "lead_form_parsed", key, fields: Object.keys(formLead) }));
  }
  if (state.stage === "booked" && startsNewBooking(event.text)) {
    state = {
      history: [],
      lead: {
        name: state.lead.name,
        phone: state.lead.phone,
        language: state.lead.language
      },
      stage: "qualifying",
      escalated: false
    };
  }
  let alreadyBooked = state.stage === "booked";
  const callbackMode = (state.stage === "callback_requested" || state.stage === "callback_set") && !startsNewBooking(event.text);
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
  if (state.stage === "callback_requested" && looksLikeCallbackTime(event.text)) {
    await confirmCallback(env, event, key, state);
    return;
  }
  state.history.push({ role: "user", content: event.text });
  if (state.history.length > HISTORY_LIMIT) state.history = state.history.slice(-HISTORY_LIMIT);
  await graphPost(env, endpoint, { recipient: { id: event.senderId }, sender_action: "mark_seen" });
  await graphPost(env, endpoint, { recipient: { id: event.senderId }, sender_action: "typing_on" });
  let output;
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
    state.leadCapturedEventId = void 0;
    state.offeredSlots = [];
    state.escalated = false;
    console.log(JSON.stringify({ event: "repeat_booking_started", key }));
  }
  state.stage = output.escalate ? "escalated" : attemptedBookingClaim ? "qualifying" : output.stage || "qualifying";
  state.escalated = Boolean(output.escalate);
  try {
    if (leadReadyForCrm(state.lead) && !state.leadCapturedEventId) {
      const captureEventId = `${event.eventId}:lead`;
      await postToCrm(
        env,
        "/api/integrations/facebook-messenger/leads",
        crmLeadPayload(state.lead, captureEventId, event.senderId, env.PAGE_ID)
      );
      state.leadCapturedEventId = captureEventId;
    }
    if (!alreadyBooked && !callbackMode && !state.escalated && leadReadyForBooking(state.lead)) {
      await offerSlots(env, event, key, state, attemptedBookingClaim ? void 0 : output.reply);
      return;
    }
  } catch (error) {
    console.error("crm", error);
    await askForCallback(env, event, key, state, "crm_failed");
    return;
  }
  if (alreadyBooked && !state.escalated) state.stage = "booked";
  if (callbackMode && !state.escalated) state.stage = callbackStage;
  await persistState(env, key, state);
  const missingFieldPrompt = qualificationPrompt(state.lead, state.lead.language);
  const reply = shouldUseQualificationPrompt(attemptedBookingClaim, alreadyBooked) && missingFieldPrompt ? await localizeOperationalMessage(env, missingFieldPrompt, state.lead.language) : output.reply || await localizeOperationalMessage(
    env,
    callbackQuestion(state.lead),
    state.lead.language,
    true
  );
  await sendMessage(env, event, reply);
  console.log(JSON.stringify({ key, stage: state.stage, leadCaptured: Boolean(state.leadCapturedEventId) }));
}
function groupEventsBySender(events) {
  const grouped = /* @__PURE__ */ new Map();
  const result = [];
  for (const event of events) {
    if (event.quickReplyPayload) {
      result.push(event);
      continue;
    }
    const key = `${event.platform}:${event.senderId}`;
    const current = grouped.get(key);
    if (event.referralOnly) {
      result.push(event);
      continue;
    }
    if (current) {
      current.text = `${current.text}
${event.text}`;
      current.eventId = event.eventId;
      current.adId ||= event.adId;
      current.adTitle ||= event.adTitle;
    } else {
      const copy = { ...event };
      grouped.set(key, copy);
      result.push(copy);
    }
  }
  return result;
}
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
async function handleIncoming(env, event) {
  if (event.quickReplyPayload || event.referralOnly) return handleEvent(env, event);
  const bufferKey = `burst:${event.platform}:${event.senderId}`;
  const read = async () => {
    try {
      const raw = await env.CHAT.get(bufferKey);
      const items = raw ? JSON.parse(raw) : [];
      return Array.isArray(items) ? items.filter((item) => Date.now() - item.at < 3e4) : [];
    } catch {
      return [];
    }
  };
  try {
    const buffer = await read();
    buffer.push({ id: event.eventId, text: event.text, at: Date.now(), adId: event.adId, adTitle: event.adTitle });
    await env.CHAT.put(bufferKey, JSON.stringify(buffer), { expirationTtl: 60 });
  } catch (error) {
    console.error("burst_write", error);
    return handleEvent(env, event);
  }
  await sleep(BURST_WINDOW_MS);
  const latest = await read();
  const last = latest[latest.length - 1];
  if (last && last.id !== event.eventId) return;
  const texts = latest.length ? latest.map((item) => item.text) : [event.text];
  try {
    await env.CHAT.put(bufferKey, "[]", { expirationTtl: 60 });
  } catch (error) {
    console.error("burst_clear", error);
  }
  const withAd = latest.find((item) => item.adId || item.adTitle);
  return handleEvent(env, {
    ...event,
    text: [...new Set(texts)].join("\n"),
    adId: event.adId || withAd?.adId,
    adTitle: event.adTitle || withAd?.adTitle
  });
}
var src_default = {
  async fetch(request, env, context) {
    const url = new URL(request.url);
    if (request.method === "GET") {
      if (url.searchParams.get("hub.verify_token") === env.VERIFY_TOKEN) {
        return new Response(url.searchParams.get("hub.challenge") || "", { status: 200 });
      }
      return new Response("forbidden", { status: 403 });
    }
    if (request.method !== "POST") return new Response("ok", { status: 200 });
    let body;
    try {
      body = await request.json();
    } catch {
      return new Response("bad", { status: 400 });
    }
    for (const event of groupEventsBySender(messengerEvents(body))) {
      context.waitUntil(handleIncoming(env, event));
    }
    return new Response("EVENT_RECEIVED", { status: 200 });
  }
};
export {
  src_default as default,
  groupEventsBySender,
  messengerEvents,
  parseAssistantOutput
};
