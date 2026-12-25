import type { NextRequest } from "next/server";

import { crmShellResponse } from "@/features/crm-shell/server";
import { crmTestingModeOn } from "@/features/legacy-crm/testing-mode";
import { toE164 } from "@/features/pwi-phone/core";
import { clientPhones } from "@/features/pwi-phone/service";
import { buildLeadScopeWhere, getRecordManagerScope } from "@/features/sales/access";
import { prisma } from "@/lib/db";

/** The clients this employee sees in «Клиенты», with every number of each; the refusal when they may not open it. */
export async function visibleClients(request: NextRequest) {
  const response = await crmShellResponse(request, { model: "clients" });
  if (!response.ok) return { refused: response, cards: [] };
  const { data } = (await response.json()) as { data: { clients: { id: string }[] } };
  const phones = await clientPhones();
  return { refused: null, cards: data.clients.map(({ id }) => ({ id: String(id), phones: phones.get(String(id)) ?? [] })) };
}

/** The leads this employee sees in «Лиды»: all of them, or one by id. */
export async function visibleLeads(session: Parameters<typeof getRecordManagerScope>[0], leadId?: string) {
  const scope = (await crmTestingModeOn()) ? undefined : getRecordManagerScope(session);
  const leads = await prisma.lead.findMany({ where: { ...buildLeadScopeWhere(scope), ...(leadId ? { lead_id: leadId } : {}) }, select: { lead_id: true, phone: true } });
  return leads.map((lead) => { const phone = toE164(lead.phone); return { id: lead.lead_id, phones: phone ? [phone] : [] }; });
}
