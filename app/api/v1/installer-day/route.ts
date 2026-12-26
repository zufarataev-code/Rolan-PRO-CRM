import type { NextRequest } from "next/server";

import { cabinetPart, dayPart, ownWorkspace, placesOf, readTeamWorkspace } from "@/features/installer-day/cabinet";
import type { DayRange } from "@/features/installer-day/ledger";
import { pressDay, reviewDay } from "@/features/installer-day/press";
import { pressSiteStep } from "@/features/installer-day/site-store";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const privateAnswer = <T>(data: T) => {
  const response = apiSuccess(data);
  response.headers.set("Cache-Control", "no-store");
  return response;
};

/** The installer's own cabinet. The person is always the signed-in one: no id is taken from the request. */
export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.INSTALLER]);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Доступ запрещён.");
  const userId = auth.session.user.user_id;
  const query = request.nextUrl.searchParams;
  const day = await dayPart(userId);
  if (query.get("part") === "day") return privateAnswer({ day });
  const team = await readTeamWorkspace(Boolean(auth.session.preview));
  if (!team) return apiError(404, "workspace_not_initialized", "CRM ещё не готова.");
  const range = (["day", "week", "month", "year", "all"].includes(query.get("range") ?? "") ? query.get("range") : "week") as DayRange;
  const step = Math.trunc(Number(query.get("offset")));
  const offset = Number.isFinite(step) ? Math.max(-240, Math.min(240, step)) : 0;
  let cabinet;
  try {
    cabinet = await cabinetPart(ownWorkspace(team.payload, team.members, userId), userId, { week: query.get("week"), range, offset });
  } catch (error) {
    console.error("[installer-day] cabinet calculation failed", error);
    return apiError(500, "calculation_failed", "Не удалось посчитать зарплату.");
  }
  if ("error" in cabinet) return apiError(409, String(cabinet.error), "К твоему входу не привязана карточка монтажника.");
  return privateAnswer({ day, cabinet });
}

export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.INSTALLER]);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Доступ запрещён.");
  const userId = auth.session.user.user_id;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return apiError(400, "invalid_body", "Пустой запрос.");
  let result;
  if (body.action === "review") {
    result = await reviewDay({ userId, actorId: userId, byOwner: false, date: body.date, kind: body.kind, at: body.at, until: body.until, reason: body.reason });
  } else {
    const team = await readTeamWorkspace();
    if (!team) return apiError(404, "workspace_not_initialized", "CRM ещё не готова.");
    const own = ownWorkspace(team.payload, team.members, userId);
    result = body.action === "site" ? await pressSiteStep(userId, body, placesOf(own), own.siteLead) : await pressDay(userId, body, placesOf(own));
  }
  if (!result.ok) return apiError(result.status, result.code, result.message);
  return privateAnswer({ day: await dayPart(userId) });
}
