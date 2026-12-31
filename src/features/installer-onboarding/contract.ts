import { createHash } from "node:crypto";

export const CONTRACT_BODY_MAX = 120_000;

const line = (value: unknown, max: number) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** A typed signature: a name and a surname, not initials or a dash. */
export function signatureName(value: unknown) {
  const name = line(value, 160);
  return name.split(" ").filter((part) => (part.match(/\p{L}/gu) ?? []).length >= 2).length >= 2 ? name : null;
}

export function contractTitle(value: unknown) {
  return line(value, 200);
}

export function contractBody(value: unknown) {
  return String(value ?? "").replace(/\r\n?/g, "\n").trim();
}

/** The installer signs exactly the text that was on the screen: the page sends this hash back. */
export function contractHash(title: string, body: string) {
  return createHash("sha256").update(title).update("\0").update(body).digest("hex");
}

/** Places left to fill in («[дата]», «____»): such a text is not given for a signature. */
export function unfilledPlaces(body: string) {
  return [...new Set(body.match(/\[[^\]\n]{1,80}\]|_{3,}/g) ?? [])];
}

const escape = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

const stamp = (value: Date) =>
  new Intl.DateTimeFormat("ru-RU", { dateStyle: "long", timeStyle: "short", timeZone: "America/Los_Angeles" }).format(value);

export type PrintableContract = {
  title: string;
  body: string;
  bodyHash: string;
  companySigner: string;
  offeredAt: Date;
  signedName: string | null;
  signedAt: Date | null;
};

/** The copy both sides keep: a plain page to read, print or save as PDF. */
export function contractPage(contract: PrintableContract) {
  const signed = contract.signedName && contract.signedAt;
  return `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${escape(contract.title)}</title>
<style>
  body { margin: 0; background: #ffffff; color: #10312b; font: 16px/1.55 "Wix Madefor Display", system-ui, sans-serif; }
  main { max-width: 760px; margin: 0 auto; padding: 24px 20px 48px; }
  img { width: 190px; height: auto; }
  h1 { font-size: 24px; line-height: 1.25; margin: 20px 0; }
  .text { white-space: pre-wrap; overflow-wrap: anywhere; }
  .sign { margin-top: 32px; border-top: 1px solid #9fc9b6; padding-top: 16px; break-inside: avoid; }
  .sign p { margin: 6px 0; } .hash { font-size: 12px; color: #35544e; overflow-wrap: anywhere; }
  button { min-height: 48px; padding: 0 20px; border: 0; border-radius: 12px; background: #0b6b4e; color: #ffffff; font: inherit; font-weight: 700; }
  @media print { button { display: none; } main { padding: 0; } }
</style></head><body><main>
<img src="/brand/rolan-pro-logo-dark.svg" alt="RolanPRO">
<h1>${escape(contract.title)}</h1>
<div class="text">${escape(contract.body)}</div>
<section class="sign">
<p><b>Компания:</b> ${escape(contract.companySigner)}, ${escape(stamp(contract.offeredAt))}</p>
<p><b>Сотрудник:</b> ${signed ? `${escape(contract.signedName!)}, ${escape(stamp(contract.signedAt!))}` : "ещё не подписано"}</p>
<p class="hash">Время Лос-Анджелеса. Отпечаток текста: ${escape(contract.bodyHash)}</p>
</section>
<p><button type="button" onclick="window.print()">Распечатать или сохранить PDF</button></p>
</main></body></html>`;
}
