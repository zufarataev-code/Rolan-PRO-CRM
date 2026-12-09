/**
 * Chase QuickAccept payment links (Owner, 2026-12-08: «Давай подключим чейз
 * для приема платежей»). Chase has no API for QuickAccept, so the manager makes
 * the link in the Chase app for the exact sum the CRM shows and pastes it into
 * the КП. Only links on Chase's own domain are accepted, so a typo or a pasted
 * look-alike never reaches the client.
 */
export const CHASE_LINK_MAX_LENGTH = 2000;

export type ChaseLinkCheck = { ok: true; url: string } | { ok: false; error: string };

export function isChaseHost(host: string) {
  const name = host.toLowerCase().replace(/\.$/, "");
  return name === "chase.com" || name.endsWith(".chase.com");
}

export function normalizeChasePaymentLink(raw: unknown): ChaseLinkCheck {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) return { ok: false, error: "Вставьте ссылку на оплату из приложения Chase." };
  if (text.length > CHASE_LINK_MAX_LENGTH) return { ok: false, error: "Ссылка слишком длинная. Скопируйте её из Chase ещё раз." };
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { ok: false, error: "Это не похоже на ссылку. Скопируйте ссылку на оплату из Chase целиком." };
  }
  if (url.protocol !== "https:") return { ok: false, error: "Ссылка Chase должна начинаться с https://." };
  if (url.username || url.password) return { ok: false, error: "Эта ссылка не подходит. Скопируйте ссылку на оплату из Chase ещё раз." };
  if (url.port) return { ok: false, error: "Эта ссылка не подходит. Скопируйте ссылку на оплату из Chase ещё раз." };
  if (!isChaseHost(url.hostname)) {
    return { ok: false, error: "Принимаются только ссылки Chase (адрес на chase.com). Создайте ссылку в приложении Chase → QuickAccept." };
  }
  return { ok: true, url: url.toString() };
}
