import { NextRequest } from "next/server";

import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { point, sitePoint } from "@/features/installer-operations/site-point";
import { applyGeofenceAction, geofenceSettings, outsideGeofence } from "@/features/installer-operations/geofence";
import { loadDirectoryMembers } from "@/features/team/directory";

export const dynamic = "force-dynamic";

type Row = Record<string, unknown>;

const ROLES = [ROLE_CODES.OWNER, ROLE_CODES.MANAGER, ROLE_CODES.INSTALLER] as const;

function records(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter((item): item is Row => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];
}

/** Start or finish on site. The server repeats the one-mile check. */
export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Доступ запрещён.");
  const body = (await request.json().catch(() => null)) as Row | null;
  const orderId = String(body?.orderId || "");
  const action = body?.action === "finish" || body?.action === "override" ? body.action : body?.action === "start" ? "start" : "";
  if (!orderId || !action) return apiError(400, "invalid_payload", "Нужны проект и действие.");

  // «Поехал» is still being saved when he presses «Приехал»: the workspace moves on between the read and the write.
  // The press is then repeated over the fresh state instead of being refused.
  const at = new Date().toISOString();
  for (let attempt = 0; attempt < 4; attempt++) {
    const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true, revision: true } });
    const payload = workspace?.payload && typeof workspace.payload === "object" && !Array.isArray(workspace.payload) ? structuredClone(workspace.payload) as Row : null;
    if (!workspace || !payload) return apiError(404, "not_found", "CRM сейчас недоступна.");
    const order = records(payload.orders).find((item) => String(item.id ?? "") === orderId);
    if (!order) return apiError(404, "not_found", "Проект не найден.");

    const manager = auth.session.roles.includes(ROLE_CODES.OWNER) || auth.session.roles.includes(ROLE_CODES.MANAGER);
    const members = await loadDirectoryMembers(payload.users ?? [], { persist: false });
    const legacyIds = members.find((member) => member.userId === auth.session.user.user_id)?.legacyUserIds ?? auth.session.user.legacy_user_ids ?? [];
    const assigned = Array.isArray(order.installerIds) ? order.installerIds.map(String) : [];
    const userId = legacyIds.find((id) => assigned.includes(id)) || (manager ? String(body?.userId || legacyIds[0] || "") : "");
    if (!userId || (!manager && !assigned.includes(userId))) return apiError(403, "forbidden", "Этот монтаж вам не назначен.");
    if (action === "override" && !manager) return apiError(403, "forbidden", "Закрыть вне объекта может менеджер или владелец.");
    if (action === "override" && !String(body?.reason || "").trim()) return apiError(400, "reason_required", "Укажите причину.");

    const settings = geofenceSettings(payload.settings);
    if (settings.enabled && action !== "override") {
      const site = await sitePoint(order, records(payload.clients));
      const here = point(body?.latitude, body?.longitude);
      if (outsideGeofence(payload.settings, site, here)) {
        return apiError(403, "outside_geofence", settings.radiusMiles === 1 ? "Вы дальше 1 мили от объекта" : `Вы дальше ${settings.radiusMiles} миль от объекта`);
      }
    }

    const result = applyGeofenceAction(order, {
      action,
      userId: action === "override" ? String(body?.userId || userId) : userId,
      at,
      reason: String(body?.reason || ""),
      actorId: auth.session.user.user_id,
    });
    if (result === "already_started") return apiError(409, result, "Работа уже начата.");
    if (result === "not_started") return apiError(409, result, "Сначала нажмите «Начать работу».");

    const saved = await prisma.legacyWorkspace.updateMany({
      where: { workspace_id: "primary", revision: workspace.revision },
      data: { payload: payload as object, revision: workspace.revision + 1, updated_by: auth.session.user.user_id },
    });
    if (!saved.count) continue;
    if (action === "override") {
      await prisma.activityLog.create({
        data: {
          actor_user_id: auth.session.user.user_id,
          entity_type: "order",
          action_key: "installer_geofence.override",
          message: `Геозона: закрыто вне объекта · ${String(body?.reason || "").trim()}`,
          metadata: { orderId, userId: String(body?.userId || userId) },
        },
      }).catch(() => null);
    }
    return apiSuccess({ orderId, action, laborHours: order.laborHours ?? {} });
  }
  return apiError(409, "revision_conflict", "CRM только что изменилась. Повторите.");
}
