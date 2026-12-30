import { NextRequest } from "next/server";

import { crmTestingModeOn } from "@/features/legacy-crm/testing-mode";
import { leadConversation } from "@/features/messenger/lead-conversation";
import { leadMessengerThreads } from "@/features/messenger/service";
import { buildLeadAccessWhere, getRecordManagerScope, isLeadUuid } from "@/features/sales/access";
import { MANAGER_ROLES } from "@/features/sales/api";
import { LeadSmsError, leadSmsSelect, readLeadTexts, sendLeadSms } from "@/features/sales/lead-sms";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { apiError, apiSuccess } from "@/lib/http/api-response";

type RouteContext = { params: Promise<{ leadId: string }> };

export const dynamic = "force-dynamic";

async function openLead(request: NextRequest, context: RouteContext) {
  const auth = await requireRequestSession(request, MANAGER_ROLES);
  if (!auth.ok) return { ok: false as const, response: apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Lead messages denied.") };
  const { leadId } = await context.params;
  if (!isLeadUuid(leadId)) return { ok: false as const, response: apiError(404, "not_found", "Лид не найден.") };
  const scope = (await crmTestingModeOn()) ? undefined : getRecordManagerScope(auth.session);
  const lead = await prisma.lead.findFirst({ where: buildLeadAccessWhere(leadId, scope), select: leadSmsSelect });
  return lead
    ? { ok: true as const, lead, userId: auth.session.user.user_id }
    : { ok: false as const, response: apiError(404, "not_found", "Лид не найден.") };
}

/** «Переписка» in the lead card: everything written with the client, in Messenger, Instagram, SMS and WhatsApp. */
export async function GET(request: NextRequest, context: RouteContext) {
  const opened = await openLead(request, context);
  if (!opened.ok) return opened.response;
  const { lead } = opened;
  const [messenger, { texts, info }] = await Promise.all([leadMessengerThreads(lead.lead_id), readLeadTexts(lead)]);
  return apiSuccess(leadConversation(lead.phone, messenger, texts, info));
}

/** An SMS the manager writes to the lead, the first one included. */
export async function POST(request: NextRequest, context: RouteContext) {
  const opened = await openLead(request, context);
  if (!opened.ok) return opened.response;
  const body = (await request.json().catch(() => null)) as { text?: unknown; clientRef?: unknown } | null;
  try {
    return apiSuccess(await sendLeadSms(opened.userId, opened.lead, body ?? {}));
  } catch (error) {
    if (error instanceof LeadSmsError) return apiError(error.httpStatus, error.code, error.message);
    throw error;
  }
}
