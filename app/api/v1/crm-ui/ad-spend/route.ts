import type { NextRequest } from "next/server";

import { checkAdSpend } from "@/features/ad-spend/ad-spend";
import { readAdSpend, saveAdSpend } from "@/features/ad-spend/store";
import { clampPeriodOffset } from "@/features/crm-shell/project-period";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** «Расход на рекламу»: the owner reads and writes it, nobody else. */
export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER]);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Доступ запрещён.");
  try {
    const response = apiSuccess(await readAdSpend(clampPeriodOffset(Number(request.nextUrl.searchParams.get("shift")))));
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error) {
    console.error("[ad-spend] read failed", error);
    return apiError(500, "read_failed", "Расход на рекламу не загрузился.");
  }
}

export async function PUT(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER]);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Доступ запрещён.");
  const checked = checkAdSpend(await request.json().catch(() => null));
  if (!checked.ok) return apiError(400, "invalid_body", checked.message);
  try {
    await saveAdSpend(auth.session.user.user_id, checked.value);
    return apiSuccess({ saved: true });
  } catch (error) {
    console.error("[ad-spend] save failed", error);
    return apiError(500, "save_failed", "Не удалось сохранить. Попробуй ещё раз.");
  }
}
