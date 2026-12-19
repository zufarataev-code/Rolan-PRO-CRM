/**
 * Карточка лида перед замером (Owner, 2026-12-17): «лид приходит ужатый», на первом звонке менеджер
 * дозаполняет карточку, иначе замер не назначить. Обязательно: имя, email, адрес объекта.
 * Owner, 2026-12-18: фамилия не обязательна — «пока просто у нас имя»; карточка заводится по одному имени.
 * Для компании ещё название и юридический адрес — он может совпадать с адресом объекта или быть другим.
 * The same check runs in the lead card (to show what is missing) and on the server before «Создать проект».
 */

export type LeadMeasureInput = {
  customer_type?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  email?: string | null;
  company_name?: string | null;
  site_address?: string | null;
  legal_address?: string | null;
  legal_address_same?: boolean | null;
};

const filled = (value: unknown) => typeof value === "string" && value.trim().length > 0;

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isCompanyLead(lead: Pick<LeadMeasureInput, "customer_type" | "company_name">) {
  return String(lead.customer_type ?? "").toUpperCase() === "B2B" || filled(lead.company_name);
}

/** What is still missing before a measurement can be set, in the words the manager sees; [] = ready. */
export function leadMeasureGaps(lead: LeadMeasureInput): string[] {
  const gaps: string[] = [];
  if (!filled(lead.first_name)) gaps.push("имя");
  if (!filled(lead.email)) gaps.push("email");
  else if (!EMAIL_PATTERN.test(String(lead.email).trim())) gaps.push("правильный email");
  if (!filled(lead.site_address)) gaps.push("адрес объекта");
  if (isCompanyLead(lead)) {
    if (!filled(lead.company_name)) gaps.push("название компании");
    if (lead.legal_address_same === false && !filled(lead.legal_address)) gaps.push("юридический адрес");
  }
  return gaps;
}

export function leadMeasureGapsMessage(gaps: string[]) {
  return gaps.length ? `Чтобы назначить замер, дозаполните карточку лида: ${gaps.join(", ")}.` : "";
}
