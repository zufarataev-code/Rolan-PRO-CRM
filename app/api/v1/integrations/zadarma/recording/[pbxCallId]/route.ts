import { NextRequest } from "next/server";

import { LEGACY_WORKSPACE_ROLES } from "@/features/legacy-crm/api";
import { callMayHaveRecording, getZadarmaConfig, getZadarmaRecordingLink } from "@/features/zadarma/service";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { apiError, apiSuccess } from "@/lib/http/api-response";

type RouteContext = { params: Promise<{ pbxCallId: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  const auth = await requireRequestSession(request, LEGACY_WORKSPACE_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "CRM access is required.");
  if (!getZadarmaConfig().ready) return apiError(503, "zadarma_not_configured", "Zadarma keys are not set on the CRM server.");

  const { pbxCallId } = await context.params;
  const id = decodeURIComponent(pbxCallId || "").trim();
  const call = id ? await prisma.zadarmaCall.findUnique({
    where: { pbx_call_id: id },
    select: { pbx_call_id: true, recording_id: true, is_recorded: true, disposition: true, duration_seconds: true },
  }) : null;
  if (!call) return apiError(404, "call_not_found", "This call is not in the CRM.");
  if (!callMayHaveRecording(call)) return apiError(404, "recording_unavailable", "У этого звонка нет записи.");

  try {
    return apiSuccess(await getZadarmaRecordingLink(call.pbx_call_id, 1800, call.recording_id));
  } catch (error) {
    return apiError(404, "recording_unavailable", error instanceof Error ? error.message : "Recording is not available.");
  }
}
