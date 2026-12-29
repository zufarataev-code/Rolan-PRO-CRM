import { ROLE_CODES } from "@/lib/auth/constants";

/**
 * Куда попадает пользователь сразу после входа.
 *
 * Владелец и менеджер входят в новый интерфейс /crm (владелец, 2026-11-21:
 * «Да всю СРМ» — вся CRM на одном шаблоне shadcn/ui, #578). Разделы, которые
 * ещё не перерисованы, /crm открывает внутри себя из рабочей CRM, поэтому
 * ничего не теряется; прежний интерфейс /legacy-crm остаётся по ссылке.
 *
 * Специалист по установке с 2026-12-28 тоже входит в /crm: у него один кабинет,
 * в той же CRM («удали старую, не делай задвоения»). Замерщик пока входит в
 * /legacy-crm, его кабинет переезжает следующим.
 */
export function destinationForRoles(roles: string[]) {
  if (roles.includes(ROLE_CODES.OWNER)) return "/crm";
  if (roles.includes(ROLE_CODES.MANAGER)) return "/crm";
  if (roles.includes(ROLE_CODES.INSTALLER)) return "/crm";
  if (roles.includes(ROLE_CODES.CONSULTANT)) return "/legacy-crm";
  return "/login";
}
