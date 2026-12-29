import { NextRequest } from "next/server";

import { issueWorkOrders } from "@/features/work-orders/issue";
import { sendWorkOrderToInstallers } from "@/features/work-orders/send";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { apiError, apiSuccess } from "@/lib/http/api-response";

/** Owner or manager sends the issued work order to the assigned installers. */
export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER, ROLE_CODES.MANAGER]);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Отправить заказ-наряд может владелец или менеджер.");
  if (auth.session.preview) return apiError(403, "preview_read_only", "Просмотр глазами сотрудника — только чтение.");
  const body = (await request.json().catch(() => null)) as { order_id?: unknown } | null;
  const orderId = typeof body?.order_id === "string" ? body.order_id.trim() : "";
  if (!orderId) return apiError(400, "invalid_payload", "Нужен проект.");

  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true, revision: true } });
  const payload = workspace?.payload && typeof workspace.payload === "object" && !Array.isArray(workspace.payload)
    ? structuredClone(workspace.payload) as Record<string, unknown>
    : null;
  if (!payload) return apiError(404, "not_found", "Рабочее пространство не найдено.");
  issueWorkOrders(payload, payload);
  await prisma.legacyWorkspace.update({
    where: { workspace_id: "primary" },
    data: { payload: payload as object, revision: { increment: 1 } },
  });
  const result = await sendWorkOrderToInstallers(orderId);
  return result.ok ? apiSuccess(result) : apiError(409, "work_order_not_sent", result.message);
}
