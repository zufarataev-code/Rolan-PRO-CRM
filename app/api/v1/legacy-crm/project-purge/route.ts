import type { Prisma } from "@prisma/client";
import type { NextRequest } from "next/server";

import { purgeProjectRows } from "@/features/legacy-crm/project-purge-db";
import { planProjectPurge } from "@/features/legacy-crm/project-purge";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

const WORKSPACE_ID = "primary";

/**
 * «Удалить навсегда» (Owner, 2026-12-18). Only the owner. `dryRun` answers what the delete
 * would take, for the confirmation; without it the project (and, as planned, the contact) is
 * erased in one transaction with an audit line that holds who, when and which project — no
 * client data.
 */
export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER]);
  if (!auth.ok) {
    return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Удалять навсегда может только владелец.");
  }
  const body = (await request.json().catch(() => null)) as { projectId?: unknown; withContact?: unknown; dryRun?: unknown } | null;
  const projectId = typeof body?.projectId === "string" ? body.projectId.trim() : "";
  if (!projectId) return apiError(400, "invalid_payload", "Не указан проект.");
  const withContact = body?.withContact === true;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: WORKSPACE_ID } });
    if (!workspace) return apiError(404, "workspace_not_initialized", "CRM workspace is not initialized.");
    const payload = workspace.payload as Record<string, unknown>;
    const result = planProjectPurge(payload, projectId, withContact);
    if (!result.ok) return apiError(404, result.code, result.message);
    const { plan } = result;
    const client = (Array.isArray(payload.clients) ? payload.clients as Array<Record<string, unknown>> : [])
      .find(item => String(item?.id ?? "") === plan.clientId);

    if (body?.dryRun === true) {
      return apiSuccess({
        project_numbers: plan.orderNumbers,
        client_name: plan.clientName,
        contact_removed: plan.contactRemoved,
        other_project_count: plan.otherProjectCount,
      });
    }

    const outcome = await prisma.$transaction(async (tx) => {
      const updated = await tx.legacyWorkspace.updateMany({
        where: { workspace_id: WORKSPACE_ID, revision: workspace.revision },
        data: { payload: result.payload as Prisma.InputJsonValue, revision: { increment: 1 }, updated_by: auth.session.user.user_id },
      });
      if (updated.count !== 1) return null;
      const rows = await purgeProjectRows(
        tx,
        plan,
        { phone: client?.phone as string | undefined, email: client?.email as string | undefined },
        Array.isArray(result.payload.clients) ? result.payload.clients as Array<Record<string, unknown>> : [],
      );
      // Who, when, which project. No name, phone, email or address of the client.
      await tx.activityLog.create({
        data: {
          actor_user_id: auth.session.user.user_id,
          entity_type: "legacy_project",
          action_key: "project.purged",
          message: `Проект ${plan.orderNumbers.join(", ") || "без номера"} удалён навсегда${plan.contactRemoved ? " вместе с контактом" : ""}.`,
          metadata: {
            legacy_order_ids: plan.orderIds,
            project_numbers: plan.orderNumbers,
            contact_removed: plan.contactRemoved,
            removed: plan.removed,
            rows,
          } as Prisma.InputJsonValue,
        },
      });
      return rows;
    }, { timeout: 20_000 });
    if (!outcome) continue;

    return apiSuccess({
      legacy_order_ids: plan.orderIds,
      legacy_client_id: plan.contactRemoved ? plan.clientId : null,
      project_numbers: plan.orderNumbers,
      contact_removed: plan.contactRemoved,
      removed: plan.removed,
      rows: outcome,
    });
  }
  return apiError(409, "revision_conflict", "CRM сейчас сохраняет другие изменения. Попробуйте ещё раз через минуту.");
}
