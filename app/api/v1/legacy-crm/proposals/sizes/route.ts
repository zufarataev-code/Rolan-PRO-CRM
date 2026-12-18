import { NextRequest } from "next/server";

import { LEGACY_WORKSPACE_ROLES } from "@/features/legacy-crm/api";
import { setLegacyProposalHideSizes } from "@/features/legacy-crm/publish-proposal";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

/** Owner, 2026-12-18: «Скрыть размеры в коммерческом предложении» — the КП window's switch. */
export async function PATCH(request: NextRequest) {
  const auth = await requireRequestSession(request, LEGACY_WORKSPACE_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Proposal editing denied.");
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return apiError(400, "invalid_payload", "Не указано КП.");
  try {
    return apiSuccess({ proposal: await setLegacyProposalHideSizes(auth.session, body) });
  } catch (error) {
    const message = error instanceof Error && error.message.match(/[А-Яа-я]/) ? error.message : "Не удалось сохранить.";
    return apiError(400, "proposal_hide_sizes_failed", message);
  }
}
