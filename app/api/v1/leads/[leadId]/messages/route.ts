import { NextRequest } from "next/server";

import { crmTestingModeOn } from "@/features/legacy-crm/testing-mode";
import { leadConversation } from "@/features/messenger/lead-conversation";
import { leadMessengerThreads } from "@/features/messenger/service";
import { buildLeadAccessWhere, getRecordManagerScope, isLeadUuid } from "@/features/sales/access";
import { MANAGER_ROLES } from "@/features/sales/api";
import { listSmsMessages } from "@/features/twilio/service";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { apiError, apiSuccess } from "@/lib/http/api-response";

type RouteContext = { params: Promise<{ leadId: string }> };

export const dynamic = "force-dynamic";

/** «Переписка» in the lead card: everything written with the client, in Messenger, Instagram, SMS and WhatsApp. */
export async function GET(request: NextRequest, context: RouteContext) {
  const auth = await requireRequestSession(request, MANAGER_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Lead messages denied.");
  const { leadId } = await context.params;
  if (!isLeadUuid(leadId)) return apiError(404, "not_found", "Лид не найден.");
  const scope = (await crmTestingModeOn()) ? undefined : getRecordManagerScope(auth.session);
  const lead = await prisma.lead.findFirst({ where: buildLeadAccessWhere(leadId, scope), select: { lead_id: true, phone: true } });
  if (!lead) return apiError(404, "not_found", "Лид не найден.");
  const [messenger, texts] = await Promise.all([leadMessengerThreads(lead.lead_id), listSmsMessages(lead.phone ?? "")]);
  return apiSuccess(leadConversation(lead.phone, messenger, texts));
}
