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
