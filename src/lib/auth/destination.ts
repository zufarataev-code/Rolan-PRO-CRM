import { calendarViewerKind } from "@/lib/auth/constants";

/**
 * Куда попадает пользователь сразу после входа.
 *
 * Владелец и менеджер входят в новый интерфейс /crm (владелец, 2026-11-21:
 * «Да всю СРМ» — вся CRM на одном шаблоне shadcn/ui, #578). Разделы, которые
 * ещё не перерисованы, /crm открывает внутри себя из рабочей CRM, поэтому
 * ничего не теряется; прежний интерфейс /legacy-crm остаётся по ссылке.
 *
 * Замерщик и специалист по установке тоже входят в пространство /legacy-crm,
 * но получают защищённый рабочий раздел без финансовых данных.
 *
 * Любой другой сотрудник, которого календарь считает офисом, тоже входит в
 * /crm: иначе вход с ролью вроде SALES_LEAD возвращал его на страницу входа.
 */
export function destinationForRoles(roles: string[]) {
  if (!roles.length) return "/login";
  const kind = calendarViewerKind(roles);
  if (kind === "installer" || kind === "measurer") return "/legacy-crm";
  return "/crm";
}
