import { NextRequest } from "next/server";

import { LEGACY_WORKSPACE_VIEW_ROLES } from "@/features/legacy-crm/api";
import { getTelegramSummary } from "@/features/telegram/service";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

/** Is the team's Telegram bot connected, and its name — for everyone in the CRM. The token is never here. */
export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, LEGACY_WORKSPACE_VIEW_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Telegram status is for the team.");
  return apiSuccess(await getTelegramSummary(auth.session.user.legacy_user_ids));
}
