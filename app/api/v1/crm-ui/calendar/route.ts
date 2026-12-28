import type { NextRequest } from "next/server";

import { ownEventRange, withOwnEvents } from "@/features/crm-shell/own-events";
import { CRM_SHELL_ROLES, crmShellResponse } from "@/features/crm-shell/server";
import type { CrmCalendar } from "@/features/crm-shell/types";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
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
  return apiSuccess({ ...body.data, events: await withPersonalEvents(request, body.data) });
}

/** The office person's own events («Создать событие» without a project). Nobody else's are ever read. */
async function withPersonalEvents(request: NextRequest, calendar: CrmCalendar) {
  const range = ownEventRange(calendar.from, calendar.to);
  const auth = await requireRequestSession(request, CRM_SHELL_ROLES);
  if (!auth.ok || !range) return calendar.events;
  const rows = await prisma.personalCalendarEvent.findMany({ where: { user_id: auth.session.user.user_id, starts_at: range }, orderBy: { starts_at: "asc" }, take: 500 });
  return withOwnEvents(calendar.events, rows);
}
