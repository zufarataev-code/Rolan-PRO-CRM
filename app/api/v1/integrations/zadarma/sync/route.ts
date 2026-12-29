import { NextRequest } from "next/server";

import { runZadarmaHistorySync, zadarmaSyncState } from "@/features/zadarma/history-sync";
import { getZadarmaConfig } from "@/features/zadarma/service";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

const OWNER_ONLY = [ROLE_CODES.OWNER] as const;

/** The owner's «Обновить из Zadarma» on «Звонки команды»: reads the newest calls now instead of on the schedule. */
export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, OWNER_ONLY);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Only the owner reads the team's calls.");
  if (!getZadarmaConfig().ready) return apiError(409, "zadarma_not_configured", "Zadarma keys are not on the CRM server.");
  const result = await runZadarmaHistorySync({ recentOnly: true });
  if (result.error) return apiError(502, "zadarma_sync_failed", result.error);
  return apiSuccess({ ...result, sync: zadarmaSyncState() });
}
