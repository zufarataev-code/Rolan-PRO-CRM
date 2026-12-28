// «Написать SMS» in the lead card (Owner, 2026-12-28): the rules, without the database and Twilio.

type TextLine = { channel: string; direction: string; body: string; at: string };

export const LEAD_MANAGER_SMS_ACTION = "lead.manager_sms";
export const SMS_STOPPED = "Клиент отписался от SMS (ответил STOP). Написать ему SMS нельзя, можно позвонить или отправить письмо.";

const STOP_WORDS = new Set(["STOP", "STOPALL", "CANCEL", "END", "QUIT", "UNSUBSCRIBE", "REVOKE", "OPTOUT"]);
const START_WORDS = new Set(["START", "UNSTOP"]);
const command = (body: string) => body.trim().toUpperCase();
const digits = (phone: string | null | undefined) => (phone ?? "").replace(/\D/g, "").slice(-10);

/**
 * STOP said to any of our numbers, unless START came later. Twilio keeps STOP for each number apart: when SMS move
 * from the 833 number to 424, a client who said STOP to 833 must stay silent for the new number too.
 */
export function stoppedInTexts(texts: TextLine[]) {
  const last = texts
    .filter((text) => text.direction === "in" && text.channel === "sms" && (STOP_WORDS.has(command(text.body)) || START_WORDS.has(command(text.body))))
    .sort((left, right) => right.at.localeCompare(left.at))[0];
  return Boolean(last && STOP_WORDS.has(command(last.body)));
}

/** Is it on record that the client agreed to SMS: the tick in our form for this phone, or their own SMS to us. */
export function smsConsentRecorded(input: { phone: string | null; consentPhone: string | null; notes: string | null; texts: TextLine[] }) {
  if (input.consentPhone && digits(input.consentPhone) === digits(input.phone)) return true;
  if (/^\s*SMS consent: yes\b/im.test(input.notes ?? "")) return true;
  return input.texts.some((text) => text.direction === "in" && text.channel === "sms" && !STOP_WORDS.has(command(text.body)));
}

/** Twilio answers in English; the manager reads what to do. */
export function smsRefusalRu(message: string) {
  if (/unsubscribed|21610/i.test(message)) return SMS_STOPPED;
  if (/international format|not a valid|invalid.*(phone|number|'To')/i.test(message)) return "Номер клиента записан неверно. Проверьте телефон в карточке.";
  if (/not a mobile|landline/i.test(message)) return "Это городской номер, SMS он не принимает. Позвоните клиенту.";
  return `SMS не отправлено, текст остался в поле. Ответ сервиса SMS: ${message}`;
}

/** «+1 833 754-6657» for the person who writes; null when the sender is a pool without one number. */
export function senderLabel(sender: string) {
  const match = sender.replace(/[^\d+]/g, "").match(/^\+1(\d{3})(\d{3})(\d{4})$/);
  return match ? `+1 ${match[1]} ${match[2]}-${match[3]}` : /^\+\d{8,15}$/.test(sender) ? sender : null;
}
