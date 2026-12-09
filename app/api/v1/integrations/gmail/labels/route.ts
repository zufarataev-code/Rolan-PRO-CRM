import { NextRequest } from "next/server";

import { cleanGmailLabelName } from "@/features/gmail/labels";
import { createPrimaryGmailLabel, listPrimaryGmailLabels } from "@/features/gmail/service";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

const ROLES = [ROLE_CODES.OWNER, ROLE_CODES.MANAGER] as const;

export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Gmail access denied.");
  try {
    return apiSuccess({ labels: await listPrimaryGmailLabels() });
  } catch (error) {
    return apiError(502, "gmail_labels_failed", error instanceof Error ? error.message : "Gmail labels unavailable.");
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Gmail access denied.");
  const payload = await request.json().catch(() => null) as { name?: unknown } | null;
  const name = cleanGmailLabelName(payload?.name);
  if (!name) return apiError(400, "invalid_payload", "Введите название ярлыка (до 225 символов).");
  try {
    return apiSuccess({ label: await createPrimaryGmailLabel(name) });
  } catch (error) {
    return apiError(502, "gmail_labels_failed", error instanceof Error ? error.message : "Gmail could not create a label.");
  }
}
