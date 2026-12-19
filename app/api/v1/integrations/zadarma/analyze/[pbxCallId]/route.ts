import { NextRequest } from "next/server";

import { CallAnalysisError, analyzeZadarmaCall, getStoredCallAnalysis } from "@/features/zadarma/call-analysis";
import { normalizeAnalysisTags } from "@/features/zadarma/call-analysis-core";
import { AnthropicRequestError } from "@/lib/anthropic/client";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

// Call review shows the owner how a manager talks, so only the owner can run or read it.
const REVIEW_ROLES = [ROLE_CODES.OWNER] as const;

type RouteContext = { params: Promise<{ pbxCallId: string }> };

async function callId(context: RouteContext) {
  const { pbxCallId } = await context.params;
  return decodeURIComponent(pbxCallId || "").trim();
}

export async function GET(request: NextRequest, context: RouteContext) {
  const auth = await requireRequestSession(request, REVIEW_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Разбор звонков доступен только владельцу.");
  const stored = await getStoredCallAnalysis(await callId(context));
  if (!stored) return apiError(404, "call_not_found", "Этого звонка нет в CRM.");
  return apiSuccess(stored);
}

export async function POST(request: NextRequest, context: RouteContext) {
  const auth = await requireRequestSession(request, REVIEW_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Разбор звонков доступен только владельцу.");
  const id = await callId(context);
  if (!id) return apiError(400, "call_id_required", "Не указан звонок.");

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  try {
    const result = await analyzeZadarmaCall(id, {
      tags: normalizeAnalysisTags(body?.tags),
      force: body?.force === true,
    });
    return apiSuccess(result);
  } catch (error) {
    if (error instanceof CallAnalysisError || error instanceof AnthropicRequestError) {
      return apiError(error.status, error.code, error.message);
    }
    if (error instanceof Error && /JSON|summary/.test(error.message)) {
      return apiError(502, "analysis_unreadable", "ИИ вернул нечитаемый разбор. Попробуй ещё раз.");
    }
    return apiError(502, "analysis_failed", "Разбор не получился. Попробуй позже.");
  }
}
