import { NextRequest } from "next/server";

import { LEGACY_WORKSPACE_ROLES } from "@/features/legacy-crm/api";
import { ChaseLinkError, getProposalChaseLinkState, saveProposalChaseLink } from "@/features/payments/chase-link-server";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

function failure(error: unknown) {
  if (error instanceof ChaseLinkError) return apiError(error.status, "chase_link_failed", error.message);
  return apiError(500, "chase_link_failed", "Не удалось сохранить ссылку Chase. Попробуйте ещё раз.");
}

/** The exact sum to enter in Chase, and the link already saved for this КП. */
export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, LEGACY_WORKSPACE_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Chase link denied.");
  try {
    return apiSuccess({ chase: await getProposalChaseLinkState(auth.session, request.nextUrl.searchParams.get("token")) });
  } catch (error) {
    return failure(error);
  }
}

/** Body: { token, url } — url null or "" removes the link. */
export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, LEGACY_WORKSPACE_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Chase link denied.");
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return apiError(400, "invalid_payload", "Вставьте ссылку Chase.");
  try {
    return apiSuccess({ chase: await saveProposalChaseLink(auth.session, body as { token?: unknown; url?: unknown }) });
  } catch (error) {
    return failure(error);
  }
}
