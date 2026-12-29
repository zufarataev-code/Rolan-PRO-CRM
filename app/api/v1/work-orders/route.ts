import { NextRequest } from "next/server";

import { LEGACY_WORKSPACE_ROLES } from "@/features/legacy-crm/api";
import { listWorkOrderPerformers, sendWorkOrder } from "@/features/work-orders/service";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

const ID = /^[A-Za-z0-9_-]{1,120}$/;

/** Who works on the project, each with their own services, dates and link. */
export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, LEGACY_WORKSPACE_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Owner or manager session required.");
  const orderId = new URL(request.url).searchParams.get("order") ?? "";
  const list = ID.test(orderId) ? await listWorkOrderPerformers(orderId) : null;
  return list ? apiSuccess(list) : apiError(404, "order_not_found", "Проект не найден. Сохраните его и попробуйте снова.");
}

/** «Отправить в бот»: this person's own sheet, once more. */
export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, LEGACY_WORKSPACE_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Owner or manager session required.");
  if (auth.session.preview) return apiError(403, "preview_read_only", "Просмотр глазами сотрудника — только чтение.");
  const body = (await request.json().catch(() => null)) as { order?: unknown; performer?: unknown } | null;
  const orderId = String(body?.order ?? ""), performer = String(body?.performer ?? "");
  if (!ID.test(orderId) || !ID.test(performer)) return apiError(400, "invalid_payload", "Не выбран проект или исполнитель.");
  const result = await sendWorkOrder(orderId, performer);
  return result.ok ? apiSuccess({ sent: true }) : apiError(409, "not_sent", result.message);
}
