import { ROLE_CODES } from "@/lib/auth/constants";

/** The mail screen's way back: the owner and managers work in the new interface /crm. */
export const MAIL_HOME_HREF = "/crm";

/** Mail settings: the owner connects Gmail in «Настройки» of the CRM; a manager goes back to the CRM. */
export function getMailSettingsHref(roles: readonly string[]): "/crm/section/settings" | "/crm" {
  return roles.includes(ROLE_CODES.OWNER) ? "/crm/section/settings" : MAIL_HOME_HREF;
}
