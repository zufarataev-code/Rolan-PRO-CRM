import { NextRequest } from "next/server";

import { MANAGER_ROLES } from "@/features/sales/api";
import { listLeadCalls } from "@/features/zadarma/lead-calls";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

type RouteContext = { params: Promise<{ leadId: string }> };

export const dynamic = "force-dynamic";

/** Calls of one lead for its card: who called, when, how long, recording. */
export async function GET(request: NextRequest, context: RouteContext) {
  const auth = await requireRequestSession(request, MANAGER_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Lead calls denied.");
  const { leadId } = await context.params;
  const calls = await listLeadCalls(auth.session, leadId);
  if (!calls) return apiError(404, "not_found", "Лид не найден.");
  return apiSuccess(calls);
}
