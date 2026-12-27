import type { NextRequest } from "next/server";

import { loadManagerOps } from "@/features/manager-ops/service";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Owner-only live board of managers: status now and period stats from existing CRM rows. */
export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER]);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Доступ запрещён.");
  try {
    const params = request.nextUrl.searchParams;
    const data = await loadManagerOps({
      unit: params.get("unit"),
      offset: Number(params.get("offset") || 0),
      from: params.get("from"),
      to: params.get("to"),
    });
    const response = apiSuccess(data);
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error) {
    console.error("[manager-ops] calculation failed", error);
    return apiError(500, "calculation_failed", "Не удалось посчитать работу менеджеров.");
  }
}
