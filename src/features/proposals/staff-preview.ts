import { isCrmEmployeeViewing } from "@/features/proposals/viewer";
import { apiError } from "@/lib/http/api-response";

/**
 * A signed-in CRM employee opening the client link is previewing, not the client.
 * Approve, sign, selection changes and payment must not run from that session.
 */
export async function staffPreviewBlocksClientAction(action: string, accessToken: string) {
  if (!(await isCrmEmployeeViewing())) return null;
  console.warn("[proposals] staff preview denied", { action, token_suffix: accessToken.slice(-6) });
  return apiError(403, "staff_preview_read_only", "Предпросмотр — так увидит клиент. Согласовать, подписать или оплатить может только клиент.");
}
