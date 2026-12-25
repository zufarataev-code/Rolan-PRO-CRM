import type { NextRequest } from "next/server";

import { crmShellResponse } from "@/features/crm-shell/server";
import type { CrmCalendar } from "@/features/crm-shell/types";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const response = await crmShellResponse(request, { model: "calendar", from: params.get("from") ?? "", to: params.get("to") ?? "" });
  if (!response.ok) return response;
  const body = (await response.json()) as { data?: CrmCalendar };
  if (!body.data) return apiError(500, "calculation_failed", "Не удалось посчитать данные.");
  // The calendar is filtered only by its own day / week / month and kind tiles.
  // Leftover projects query params such as tags= or stages= must not hide visits.
  return apiSuccess(body.data);
}
