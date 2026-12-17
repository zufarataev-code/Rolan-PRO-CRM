import { getAppSession } from "@/lib/auth/app-session";

/**
 * True when the browser opening a client link is signed in to the CRM: the
 * manager or owner checking the КП, not the client. Such a visit is not a
 * client view. Any doubt (no cookie, bad cookie, an error) counts as the client.
 */
export async function isCrmEmployeeViewing() {
  try {
    return Boolean(await getAppSession());
  } catch {
    return false;
  }
}

/**
 * Owner, 2026-12-17: «я за клиента апрувнул… Я не могу за клиента аппрув
 * делать». The client's own actions on the client link (choose services,
 * approve and sign, pay, move or cancel a visit) count only when the client
 * does them. A browser signed in to the CRM is the manager checking the КП, so
 * these requests are refused for it and nothing is written or announced.
 * The message is for the manager, so it is in Russian.
 */
export const CRM_PREVIEW_ERROR = {
  status: 403,
  code: "crm_preview",
  message: "Это предпросмотр из CRM: выбор, одобрение, подпись и оплату засчитываем только клиенту по его ссылке.",
} as const;

export async function refuseCrmEmployeeAction() {
  return (await isCrmEmployeeViewing()) ? CRM_PREVIEW_ERROR : null;
}
