import type { Prisma } from "@prisma/client";
import type { NextRequest } from "next/server";

import { buildQuickProject } from "@/features/crm-shell/quick-project";
import { CRM_SHELL_ROLES, crmShellResponse } from "@/features/crm-shell/server";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

export function GET(request: NextRequest) {
  return crmShellResponse(request, { model: "projects" });
}

/** The short form in the shell. One new project is added; the rest of the workspace is left as it is. */
export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, CRM_SHELL_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "CRM access denied.");
  const legacyUserId = auth.session.user.legacy_user_ids?.[0];
  if (!legacyUserId) return apiError(409, "no_card", "К вашему входу не привязана карточка сотрудника.");
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return apiError(400, "invalid_payload", "Нужны имя, телефон, адрес и услуга.");

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" } });
    if (!workspace) return apiError(404, "workspace_not_initialized", "CRM workspace is not initialized.");
    const payload = workspace.payload as { clients?: Array<Record<string, unknown>>; orders?: Array<Record<string, unknown>>; settings?: { pricePerM2?: number } };
    let draft;
    try {
      const contacts = Array.isArray(body.contacts) ? body.contacts as Array<{ name?: string; role?: string; decisionMaker?: boolean }> : [];
      const objectAddresses = Array.isArray(body.objectAddresses) ? body.objectAddresses.map((item) => String(item ?? "")) : [];
      draft = buildQuickProject(payload, {
        clientId: String(body.clientId ?? ""),
        firstName: String(body.firstName ?? body.name ?? ""),
        lastName: String(body.lastName ?? ""),
        phone: String(body.phone ?? ""),
        address: String(body.address ?? ""),
        email: String(body.email ?? ""),
        source: String(body.source ?? "direct"),
        serviceId: String(body.serviceId ?? ""),
        accountType: body.accountType === "b2b" ? "b2b" : "b2c",
        relationship: body.relationship === "regular" ? "regular" : "one_time",
        companyName: String(body.companyName ?? ""),
        companyType: String(body.companyType ?? ""),
        legalAddress: String(body.legalAddress ?? ""),
        mailingAddress: String(body.mailingAddress ?? ""),
        whatsapp: String(body.whatsapp ?? ""),
        telegram: String(body.telegram ?? ""),
        instagram: String(body.instagram ?? ""),
        facebook: String(body.facebook ?? ""),
        preferredChannel: String(body.preferredChannel ?? "phone"),
        language: String(body.language ?? "en"),
        smsConsent: Boolean(body.smsConsent),
        emailOptOut: Boolean(body.emailOptOut),
        whatsappConsent: Boolean(body.whatsappConsent),
        birthday: String(body.birthday ?? ""),
        notes: String(body.notes ?? ""),
        siteType: body.siteType === "COMMERCIAL" ? "COMMERCIAL" : "RESIDENTIAL",
        contacts: contacts.map((item) => ({ name: String(item?.name ?? ""), role: String(item?.role ?? ""), decisionMaker: Boolean(item?.decisionMaker) })),
        objectAddresses,
      }, { legacyUserId });
    } catch (error) {
      return apiError(400, "invalid_payload", error instanceof Error ? error.message : "Проверьте поля");
    }
    const next = structuredClone(payload) as typeof payload & Record<string, unknown>;
    next.clients = [...(next.clients ?? [])];
    next.orders = [...(next.orders ?? [])];
    if (draft.client) next.clients.push(draft.client);
    if (draft.updatedClient) {
      const index = next.clients.findIndex((item) => item.id === draft.updatedClient?.id);
      if (index >= 0) next.clients[index] = draft.updatedClient;
    }
    next.orders.push(draft.order);
    const updated = await prisma.legacyWorkspace.updateMany({
      where: { workspace_id: "primary", revision: workspace.revision },
      data: {
        payload: next as Prisma.InputJsonValue,
        revision: { increment: 1 },
        updated_by: auth.session.user.user_id,
      },
    });
    if (updated.count === 1) return apiSuccess({ id: draft.order.id, number: draft.order.number });
  }
  return apiError(409, "revision_conflict", "Данные CRM только что изменились. Нажмите «Создать» ещё раз.");
}
