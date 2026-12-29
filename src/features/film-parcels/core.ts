/**
 * Film on its way (owner, 2026-12-28): «мне трекер прислали на почту, бот проверил и сразу подцепил этот трекер…
 * чтобы менеджер мог видеть, когда прибудет плёнка». Pure rules: what a UPS letter or a UPS answer says about a
 * parcel, and which projects a text names. Nothing here reads mail, the network or the database.
 */

export type ParcelStatus = "new" | "label" | "transit" | "customs" | "today" | "attempt" | "pickup" | "delayed" | "returned" | "delivered";

/** One piece of news about a parcel, from a letter or from UPS itself. */
export type ParcelNews = {
  tracking: string;
  at: Date;
  status: ParcelStatus;
  /** The day UPS expects to deliver, YYYY-MM-DD. */
  eta: string | null;
  etaTime: string;
  deliveredOn: string | null;
  shipper: string | null;
  references: string[];
};

export type ParcelState = {
  status: ParcelStatus;
  eta: string | null;
  etaTime: string;
  /** The day it was expected before UPS moved it, and when the CRM learnt of the move. */
  movedFrom: string | null;
  movedAt: Date | null;
  deliveredOn: string | null;
  shipper: string | null;
  references: string[];
  newsAt: Date | null;
};

const ZONE = "America/Los_Angeles";

export function laDay(date: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export function addDays(day: string, days: number) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** The last character of a UPS number is a check digit, so a random «1Z…» in a letter is not taken for a parcel. */
export function isUpsTracking(value: string) {
  if (!/^1Z[0-9A-Z]{15}\d$/.test(value)) return false;
  let sum = 0;
  for (let index = 0; index < 15; index += 1) {
    const char = value[2 + index];
    const digit = /\d/.test(char) ? Number(char) : (char.charCodeAt(0) - 63) % 10;
    sum += index % 2 ? digit * 2 : digit;
  }
  return (10 - (sum % 10)) % 10 === Number(value[17]);
}

/** Typed or pasted by a person: spaces and dashes inside are fine. */
export function cleanTracking(value: unknown) {
  const text = String(value ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "");
  return isUpsTracking(text) ? text : null;
}

export function trackingNumbersIn(text: string) {
  const found = new Set<string>();
  for (const match of text.toUpperCase().matchAll(/(?<![0-9A-Z])1Z(?:[ ]?[0-9A-Z]){16}(?![0-9A-Z])/g)) {
    const value = match[0].replace(/ /g, "");
    if (isUpsTracking(value)) found.add(value);
  }
  return [...found];
}

/** UPS writes from these addresses; its adverts come from others. */
export function isUpsSender(email: string | null | undefined) {
  return /^(pkginfo|mcinfo|auto-notify|quantumview|quantumviewnotify)@ups\.com$/i.test((email ?? "").trim());
}

/** Gmail's own verdict on the sender: a letter that only pretends to be from UPS changes nothing. */
export function senderNotForged(headers: Record<string, string>) {
  const verdict = Object.entries(headers).find(([name]) => name.toLowerCase() === "authentication-results")?.[1] ?? "";
  return !/\b(dmarc|dkim)=fail\b/i.test(verdict) || /\bdmarc=pass\b/i.test(verdict);
}

function plain(text: string) {
  return text
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ").replace(/&#39;|&rsquo;/gi, "'").replace(/&amp;/gi, "&")
    .replace(/[\u200b-\u200f\u2060\ufeff\u034f\u00ad]/g, "")
    .replace(/[*|_]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function dayOf(value: string | undefined) {
  const match = value?.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return match ? `${match[3]}-${match[1].padStart(2, "0")}-${match[2].padStart(2, "0")}` : null;
}

/** «9:00 PM» → «21:00». */
function clock(value: string) {
  const match = value.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!match) return "";
  const hour = (Number(match[1]) % 12) + (/pm/i.test(match[3]) ? 12 : 0);
  return `${String(hour).padStart(2, "0")}:${match[2]}`;
}

function windowText(value: string) {
  const range = value.match(/(\d{1,2}:\d{2}\s*[AP]M)\s*(?:-|–|and|to)\s*(\d{1,2}:\d{2}\s*[AP]M)/i);
  if (range) return `${clock(range[1])}–${clock(range[2])}`;
  const by = value.match(/by\s+(\d{1,2}:\d{2}\s*[AP]M)/i);
  return by ? `до ${clock(by[1])}` : "";
}

const WEEKDAY = "(?:(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day,?\\s*)?";
const DATE = "(\\d{1,2}/\\d{1,2}/\\d{4})";

function upsStatus(text: string): ParcelStatus {
  const has = (pattern: RegExp) => pattern.test(text);
  if (has(/return(ed|ing) to (the )?sender/i)) return "returned";
  if (has(/package (was|has been) delivered|Package Delivered|Delivery Notification/i)) return "delivered";
  if (has(/ready for pickup|Access Point/i)) return "pickup";
  if (has(/delivery attempt|attempted (a )?delivery|missed (you|your delivery)/i)) return "attempt";
  if (has(/arriving today|coming today|out for delivery|almost there|deliver today|arriving soon/i)) return "today";
  if (has(/exception|rescheduled|delayed/i)) return "delayed";
  if (has(/ready for customs|for clearance/i)) return "customs";
  if (has(/Ship Notification|has been transmitted to UPS/i)) return "label";
  return "transit";
}

/** A letter from UPS → what it says about the parcel, or null when it is not about one. */
export function readUpsLetter(letter: { subject: string; body: string; sentAt: Date }): ParcelNews | null {
  const raw = `${letter.subject}\n${letter.body}`;
  const [tracking] = trackingNumbersIn(raw);
  if (!tracking) return null;
  const text = plain(raw);
  const status = upsStatus(text);
  const expected = text.match(new RegExp(`(?:Rescheduled|Estimated|Scheduled|Updated) Delivery(?: Date)?\\s*:?\\s*${WEEKDAY}${DATE}(.{0,70})`, "i"));
  const delivered = text.match(new RegExp(`(?:Delivered(?: On)?|Delivery Date)\\s*:?\\s*${WEEKDAY}${DATE}`, "i"));
  const sentDay = laDay(letter.sentAt);
  const deliveredOn = status === "delivered" ? dayOf(delivered?.[1]) ?? sentDay : null;
  const eta = deliveredOn ?? dayOf(expected?.[1]) ?? (status === "today" ? sentDay : null);
  const shipper = text.match(/\bFrom:? (.{2,120}?) (?=Get notifications|Rescheduled Delivery|Estimated Delivery|Scheduled Delivery|Updated Delivery|Delivered\b|Track Your Package|Tracking Number|1Z)/)?.[1]?.trim() ?? null;
  const references = [...text.matchAll(/Reference Number(?:\(s\))?s?\s*\d?\s*:\s*(.{1,80}?)(?=\s*(?:Reference Number|\(C\)|©|UPS |Package Weight|Number of Packages|All trademarks|$))/gi)]
    .map((match) => match[1].trim()).filter(Boolean);
  return { tracking, at: letter.sentAt, status, eta, etaTime: status === "delivered" ? "" : windowText(expected?.[2] ?? ""), deliveredOn, shipper, references };
}

/** What the CRM knows about the parcel after one more piece of news. Older news only fills the gaps. */
export function withNews(state: ParcelState, news: Omit<ParcelNews, "tracking">, now = new Date()): ParcelState {
  const references = [...new Set([...state.references, ...news.references])].slice(0, 12);
  const next: ParcelState = { ...state, shipper: state.shipper ?? news.shipper, references };
  const older = state.newsAt !== null && news.at.getTime() < state.newsAt.getTime();
  if (older || (state.status === "delivered" && news.status !== "delivered")) return next;
  const eta = news.eta ?? state.eta;
  if (news.status !== "delivered" && state.eta && eta && eta !== state.eta) {
    next.movedFrom = state.eta;
    next.movedAt = now;
  }
  return { ...next, status: news.status, eta, etaTime: news.eta ? news.etaTime : state.etaTime, deliveredOn: news.deliveredOn, newsAt: news.at };
}

export const EMPTY_PARCEL: ParcelState = { status: "new", eta: null, etaTime: "", movedFrom: null, movedAt: null, deliveredOn: null, shipper: null, references: [], newsAt: null };

export type NamedProject = { id: string; number: string; open: boolean };

/**
 * The projects a supplier's letter or a UPS reference names. «R-261223-502» always counts; the short «502» counts only
 * after a word like project, job, PO or проект, and only for an open project. A number two projects share is not
 * guessed: it comes back as unclear and the owner is asked.
 */
export function projectsNamed(text: string, projects: NamedProject[]) {
  const ids = new Set<string>();
  let unclear = false;
  const take = (found: NamedProject[]) => {
    if (found.length === 1) ids.add(found[0].id);
    else if (found.length > 1) unclear = true;
  };
  const full = new Set<string>();
  for (const match of text.matchAll(/(?<![0-9A-Z])R[-\s]?(\d{6})[-\s](\d{3,4})(?![\d-])/gi)) full.add(`R-${match[1]}-${match[2]}`);
  for (const number of full) take(projects.filter((project) => project.number.toUpperCase() === number));
  const rest = text.replace(/(?<![0-9A-Z])R[-\s]?\d{6}[-\s]\d{3,4}(?![\d-])/gi, " ");
  const one = "(?:#|№|No\\.?\\s*)?\\d{3,4}(?![\\d-])";
  const list = new RegExp(`(?:\\bprojects?|\\bjobs?|\\bP\\.?O\\.?|\\breferences?|\\bref|проект[а-яё]*|заказ-?наряд[а-яё]*)(?:\\s+(?:numbers?|nos?|номер[а-яё]*))?[\\s:.#№-]*(${one}(?:\\s*(?:,|;|&|\\+|/|\\band\\b|и)\\s*${one})*)`, "gi");
  for (const match of rest.matchAll(list)) {
    for (const short of match[1].match(/\d{3,4}/g) ?? []) take(projects.filter((project) => project.open && project.number.split("-").pop() === short));
  }
  return { ids: [...ids], unclear };
}

/** Numbers the owner said himself («502», «R-261223-502»): a short one means an open project. What fits none or several is named back. */
export function projectsByNumber(numbers: string[], projects: NamedProject[]) {
  const ids = new Set<string>();
  const unknown: string[] = [];
  const several: string[] = [];
  for (const said of numbers) {
    const number = said.trim().replace(/^[#№]\s*/, "").toUpperCase();
    if (!number) continue;
    const found = /^\d{3,4}$/.test(number)
      ? projects.filter((project) => project.open && project.number.split("-").pop() === number)
      : projects.filter((project) => project.number.toUpperCase() === number);
    if (found.length === 1) ids.add(found[0].id);
    else (found.length ? several : unknown).push(said.trim());
  }
  return { ids: [...ids], unknown, several };
}

/** The line added to every order letter to a supplier, so the parcel finds its project by itself. */
export function shippingRequest(projectNumbers: string[], mailbox = "info@rolan-pro.com") {
  const numbers = [...new Set(projectNumbers.filter(Boolean))];
  return [
    numbers.length ? `Our project number${numbers.length > 1 ? "s" : ""}: ${numbers.join(", ")}` : "",
    `When the order ships, please put ${numbers.length ? "this project number" : "our project number"} in the UPS reference field and add ${mailbox} to the UPS delivery notifications.`,
    "Please also write the project number in the email with the tracking number.",
  ].filter(Boolean).join("\n");
}
