import { NextRequest } from "next/server";

import { runGmailLeadCycle } from "@/features/gmail/mail-leads";
import { syncPrimaryGmail } from "@/features/gmail/service";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER, ROLE_CODES.MANAGER]);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Gmail sync denied.");
  try {
    const result = await syncPrimaryGmail();
    // Clients' letters among the new ones become leads and tasks at once, not at the next round.
    await runGmailLeadCycle().catch((error) => console.error("[gmail-leads] cycle failed", error instanceof Error ? error.message : error));
    return apiSuccess(result);
  } catch (error) {
    return apiError(502, "gmail_sync_failed", error instanceof Error ? error.message : "Gmail sync failed.");
  }
}
