import { ROLE_CODES } from "@/lib/auth/constants";

/**
 * Куда попадает пользователь сразу после входа.
 *
 * Владелец и менеджер входят в новый интерфейс /crm (владелец, 2026-11-21:
 * «Да всю СРМ» — вся CRM на одном шаблоне shadcn/ui, #578). Разделы, которые
 * ещё не перерисованы, /crm открывает внутри себя из рабочей CRM, поэтому
 * ничего не теряется; прежний интерфейс /legacy-crm остаётся по ссылке.
 *
 * Специалист по установке и замерщик с 2026-12-28 тоже входят в /crm: у каждого
 * один кабинет, в той же CRM («удали старую, не делай задвоения»).
 */
export function destinationForRoles(roles: string[]) {
  if (roles.includes(ROLE_CODES.OWNER)) return "/crm";
  if (roles.includes(ROLE_CODES.MANAGER)) return "/crm";
  if (roles.includes(ROLE_CODES.INSTALLER)) return "/crm";
  if (roles.includes(ROLE_CODES.CONSULTANT)) return "/crm";
  return "/login";
}
