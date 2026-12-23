import type { NextRequest } from "next/server";

import { createContactFillLink } from "@/features/crm-shell/contact-fill-server";
import { CRM_SHELL_ROLES } from "@/features/crm-shell/server";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

/** Creates a link. The manager copies it. This route does not send SMS or email. */
export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, CRM_SHELL_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "CRM access denied.");
  const body = await request.json().catch(() => null) as { clientId?: string } | null;
  const clientId = String(body?.clientId ?? "").trim();
  if (!clientId) return apiError(400, "invalid_payload", "Укажите клиента.");
  const created = await createContactFillLink(clientId, auth.session.user.legacy_user_ids?.[0] || auth.session.user.user_id);
  if (!created) return apiError(404, "not_found", "Клиент не найден.");
  return apiSuccess(created);
}
