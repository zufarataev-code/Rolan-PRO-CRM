import type { NextRequest } from "next/server";

import { ownerAct, teamDays } from "@/features/installer-day/owner";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The crew's days. A manager sees only who is where; hours, pay and papers are for the owner. */
export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER, ROLE_CODES.MANAGER]);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Доступ запрещён.");
  const owner = auth.session.roles.includes(ROLE_CODES.OWNER);
  try {
    const team = await teamDays({ owner, week: request.nextUrl.searchParams.get("week"), preview: Boolean(auth.session.preview) });
    if (!team) return apiError(404, "workspace_not_initialized", "CRM ещё не готова.");
    const response = apiSuccess(team);
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error) {
    console.error("[installer-day] team calculation failed", error);
    return apiError(500, "calculation_failed", "Не удалось посчитать дни монтажников.");
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER]);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Доступ запрещён.");
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return apiError(400, "invalid_body", "Пустой запрос.");
  const result = await ownerAct(auth.session.user.user_id, body);
  return result.ok ? apiSuccess({ saved: true }) : apiError(result.status, result.code, result.message);
}
