import { NextRequest } from "next/server";

import { MANAGER_ROLES } from "@/features/sales/api";
import { LeadCardLinkError, sendLeadCardLink } from "@/features/sales/lead-card-link";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

type RouteContext = { params: Promise<{ leadId: string }> };

export const dynamic = "force-dynamic";

/**
 * «Отправить анкету» in the lead card (Owner, 2026-12-19): an SMS with the link to a short form where the client
 * types the first and last name, email and the site address. Goes only on the manager's tap, inside client hours
 * (otherwise it waits for 8:00), never to a number that sent STOP.
 */
export async function POST(request: NextRequest, context: RouteContext) {
  const auth = await requireRequestSession(request, MANAGER_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Lead card link denied.");
  const { leadId } = await context.params;
  try {
    const result = await sendLeadCardLink(auth.session, leadId);
    if (!result) return apiError(404, "not_found", "Лид не найден.");
    return apiSuccess(result);
  } catch (error) {
    if (error instanceof LeadCardLinkError) return apiError(error.httpStatus, error.code, error.message);
    return apiError(502, "sms_failed", error instanceof Error ? `SMS не ушло: ${error.message}` : "SMS не ушло.");
  }
}
