import type { NextRequest } from "next/server";

import { applyCalendarFilter, parseProjectFilter } from "@/features/crm-shell/project-filter";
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
  return apiSuccess(applyCalendarFilter(body.data, parseProjectFilter(params)));
}
