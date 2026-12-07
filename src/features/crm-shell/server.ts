import type { NextRequest } from "next/server";

import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { getEnv } from "@/lib/env";
import { createHash } from "node:crypto";

import { resolveTimeZone, runCrmEngine, type EngineRequest } from "@/features/crm-shell/engine";
// What this employee may see is decided in one place, shared with the working
// CRM's state endpoint. The new interface reads through it and never around it.
import { loadWorkspaceView, sharedCache } from "@/features/legacy-crm/workspace-view";
import { GET as readConsultations } from "../../../app/api/v1/consultations/route";

/** The new interface opens for the office first; field roles keep their working screens. */
export const CRM_SHELL_ROLES = [ROLE_CODES.OWNER, ROLE_CODES.MANAGER] as const;

/**
 * Owner, 2026-12-07: «CRM почему-то подтормаживает». Each screen of the new
 * interface runs the whole CRM calculation over the whole workspace (about
 * 0.15 s per 300 projects, 0.7 s per 1,500, and the server does nothing else
 * meanwhile). The answer only changes when the workspace, the employee
 * directory, the viewer or the requested model changes, so the ready model is
 * kept for a few minutes: «installs in the next hours» may lag that long.
 */
export const CRM_SHELL_CACHE_MS = 5 * 60_000;
const models = sharedCache<Record<string, unknown>>("crmShellModels", 120, CRM_SHELL_CACHE_MS);

export async function crmShellResponse(request: NextRequest, model: EngineRequest) {
  const auth = await requireRequestSession(request, CRM_SHELL_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "CRM access denied.");
  const view = await loadWorkspaceView(auth.session);
  const payload = view?.data.payload;
  if (!view || !payload) return apiError(404, "workspace_not_initialized", "CRM workspace is not initialized.");
  const timeZone = resolveTimeZone(request.nextUrl.searchParams.get("tz"));

  // The calendar also shows consultations booked from leads; the working CRM
  // loads them from the same endpoint. Without them the calendar still opens.
  let consultations: unknown[] | undefined;
  if (model.model === "calendar") {
    const response = await readConsultations(request).catch(() => null);
    const items = response?.ok ? ((await response.json()) as { data?: { items?: unknown[] } }).data?.items : undefined;
    consultations = Array.isArray(items) ? items : undefined;
  }

  const viewer = {
    legacyUserIds: auth.session.user.legacy_user_ids ?? [],
    role: auth.session.roles.includes(ROLE_CODES.OWNER) ? ("owner" as const) : ("manager" as const),
    timeZone,
  };
  const key = crmShellCacheKey(view.key, viewer, model, consultations);
  let result = models.get(key);
  if (!result) {
    try {
      result = runCrmEngine<Record<string, unknown>>(payload, viewer, model, undefined, { consultations });
    } catch (error) {
      console.error("[crm-shell] calculation failed", error);
      return apiError(500, "calculation_failed", "Не удалось посчитать данные. Откройте рабочую CRM.");
    }
    if (!result.error) models.set(key, result);
  }
  if (result.error === "no_card") return apiError(409, "no_card", "К вашему входу не привязана карточка сотрудника CRM.");
  if (result.error) return apiError(500, String(result.error), "Не удалось посчитать данные.");
  // The calendar map uses the same browser key the working CRM page already receives.
  // The kept model is shared, so the answer gets its own copy of the map.
  if (model.model === "calendar" && result.map && typeof result.map === "object") {
    return apiSuccess({ ...result, map: { ...(result.map as Record<string, unknown>), key: getEnv().googleMapsApiKey } });
  }
  return apiSuccess(result);
}

export function crmShellCacheKey(viewKey: string, viewer: { legacyUserIds: string[]; role: string; timeZone: string }, model: EngineRequest, consultations?: unknown[]) {
  return createHash("sha1")
    .update(JSON.stringify([viewKey, viewer.legacyUserIds, viewer.role, viewer.timeZone, model, consultations ?? null]))
    .digest("base64url");
}
