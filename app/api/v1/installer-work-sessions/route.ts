import { NextRequest } from "next/server";

import { INSTALLER_ONLY_ROLES } from "@/features/projects/api";
import { INSTALLER_GEOFENCE_ENABLED } from "@/features/installer-operations/geofence";
import {
  getInstallerOperationsDashboard,
  startInstallerWorkSession,
  stopInstallerWorkSession,
} from "@/features/installer-operations/service";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, INSTALLER_ONLY_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Доступ запрещён.");
  return apiSuccess(await getInstallerOperationsDashboard(auth.session));
}

export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, INSTALLER_ONLY_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Доступ запрещён.");

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const payload = body ?? {};
  const action = payload.action;

  if (action === "start") {
    const result = await startInstallerWorkSession(auth.session, {
      installer_job_id: typeof payload.installer_job_id === "string" ? payload.installer_job_id : null,
      start_odometer_miles: typeof payload.start_odometer_miles === "number" ? payload.start_odometer_miles : null,
      tracking_enabled: payload.tracking_enabled === true,
      geofence_enabled: INSTALLER_GEOFENCE_ENABLED,
      latitude: typeof payload.latitude === "number" ? payload.latitude : null,
      longitude: typeof payload.longitude === "number" ? payload.longitude : null,
      site_latitude: typeof payload.site_latitude === "number" ? payload.site_latitude : null,
      site_longitude: typeof payload.site_longitude === "number" ? payload.site_longitude : null,
      local_hour: typeof payload.local_hour === "number" ? payload.local_hour : null,
      owner_override: payload.owner_override === true,
    });
    if (result === "already_active") return apiError(409, result, "Смена уже начата.");
    if (result === "job_not_found") return apiError(404, result, "Монтаж не найден.");
    if (result === "outside_geofence") return apiError(409, result, "Начать работу можно только в пределах 1 мили от объекта.");
    if (result === "site_not_geocoded") return apiError(409, result, "У объекта нет координат.");
    if (result === "shift_not_open") return apiError(409, result, "Смена открывается в 7 или 8.");
    return apiSuccess({ session: result });
  }

  if (action === "stop") {
    const result = await stopInstallerWorkSession(auth.session, {
      end_odometer_miles: typeof payload.end_odometer_miles === "number" ? payload.end_odometer_miles : null,
      miles_driven: typeof payload.miles_driven === "number" ? payload.miles_driven : null,
      notes: typeof payload.notes === "string" ? payload.notes : null,
      geofence_enabled: INSTALLER_GEOFENCE_ENABLED,
      latitude: typeof payload.latitude === "number" ? payload.latitude : null,
      longitude: typeof payload.longitude === "number" ? payload.longitude : null,
      site_latitude: typeof payload.site_latitude === "number" ? payload.site_latitude : null,
      site_longitude: typeof payload.site_longitude === "number" ? payload.site_longitude : null,
      owner_override: payload.owner_override === true,
    });
    if (result === "outside_geofence") return apiError(409, result, "Закончить работу можно только в пределах 1 мили от объекта.");
    if (result === "site_not_geocoded") return apiError(409, result, "У объекта нет координат.");
    if (!result) return apiError(404, "no_active_session", "Активная смена не найдена.");
    return apiSuccess({ session: result });
  }

  return apiError(400, "invalid_action", "Укажите действие start или stop.");
}
