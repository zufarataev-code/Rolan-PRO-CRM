import { NextRequest } from "next/server";

import { isGmailMessageId, parseGmailMessageMutation } from "@/features/gmail/labels";
import { updatePrimaryGmailMessage } from "@/features/gmail/service";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export async function PATCH(request: NextRequest, context: { params: Promise<{ messageId: string }> }) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER, ROLE_CODES.MANAGER]);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Gmail update denied.");
  const { messageId } = await context.params;
  const mutation = parseGmailMessageMutation(await request.json().catch(() => null));
  if (!isGmailMessageId(messageId) || !mutation) {
    return apiError(400, "invalid_payload", "Invalid Gmail message update.");
  }
  try {
    const updated = await updatePrimaryGmailMessage(messageId, mutation);
    return apiSuccess({ message_id: messageId, is_unread: updated.is_unread, label_ids: updated.label_ids });
  } catch (error) {
    return apiError(502, "gmail_update_failed", error instanceof Error ? error.message : "Gmail update failed.");
  }
}
