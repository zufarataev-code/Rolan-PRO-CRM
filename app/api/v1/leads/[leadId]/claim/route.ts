import type { Prisma } from "@prisma/client";
import { NextRequest } from "next/server";

import { buildLeadAccessWhere, getRecordManagerScope } from "@/features/sales/access";
import { MANAGER_ROLES, getPipelineStatusId } from "@/features/sales/api";
import { OPEN_LEAD_STATUS_CODES, claimAvailableAt } from "@/features/sales/lead-claim";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { enqueueLeadStage } from "@/features/meta-capi/events";
import { crmTestingModeOn } from "@/features/legacy-crm/testing-mode";
import { leadMeasureGaps, leadMeasureGapsMessage } from "@/features/sales/lead-measure-ready";

type RouteContext = { params: Promise<{ leadId: string }> };

/**
 * «Создать проект» from a shared-queue lead in three steps, so a lead never
 * disappears without a saved project and is never converted twice:
 *   claim    — reserve an open lead (it stays open and visible);
 *   complete — after the project is saved, mark PROJECT_CREATED and assign it;
 *   release  — give the reservation back when the project could not be saved.
 * Only the claimant can complete or release; a stale claim can be taken over.
 */
export async function POST(request: NextRequest, context: RouteContext) {
  const auth = await requireRequestSession(request, MANAGER_ROLES);
  if (!auth.ok) {
    return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Lead claim denied.");
  }

  const { leadId } = await context.params;
  const body = (await request.json().catch(() => null)) as { action?: string; confirmed_by_manager?: unknown } | null;
  const action = body?.action;
  if (action !== "claim" && action !== "complete" && action !== "release") {
    return apiError(400, "invalid_payload", "action must be claim, complete or release.");
  }

  const userId = auth.session.user.user_id;
  const managerId = getRecordManagerScope(auth.session);
  const now = new Date();
  // Old opened tabs no longer auto-convert their queued leads.
  if (action === "claim" && body?.confirmed_by_manager !== true) {
    return apiError(409, "lead_conversion_confirmation_required", "Оформление проекта требует подтверждения менеджера. Обновите CRM.");
  }
  const open: Prisma.LeadWhereInput = { pipeline_status: { status_code: { in: OPEN_LEAD_STATUS_CODES } } };
  // Режим наладки (Owner, 2026-11-30): a manager takes any open lead, another
  // manager's or one someone else just reserved; the project still gets his name.
  const testingMode = await crmTestingModeOn();
  const base = buildLeadAccessWhere(leadId, testingMode ? undefined : managerId);

  // Карточка лида перед замером (Owner, 2026-12-17): a project (and its measurement) starts only from a filled
  // card. This is his rule for the data, not an access block, so Режим наладки does not lift it.
  if (action === "claim") {
    const card = await prisma.lead.findFirst({
      where: base,
      select: { customer_type: true, first_name: true, last_name: true, email: true, company_name: true, site_address: true, legal_address: true, legal_address_same: true },
    });
    const gaps = card ? leadMeasureGaps(card) : [];
    if (gaps.length) return apiError(409, "lead_card_incomplete", leadMeasureGapsMessage(gaps));
  }

  let where: Prisma.LeadWhereInput;
  let data: Prisma.LeadUncheckedUpdateManyInput;
  if (action === "claim") {
    where = testingMode ? { AND: [base, open] } : { AND: [base, open, claimAvailableAt(now)] };
    data = { claimed_by_user_id: userId, claimed_at: now };
  } else if (action === "complete") {
    const contacted = await getPipelineStatusId("PROJECT_CREATED");
    if (!contacted) return apiError(500, "missing_pipeline_status", "PROJECT_CREATED pipeline status is not configured.");
    where = { AND: [base, open, { claimed_by_user_id: userId }] };
    data = {
      pipeline_status_id: contacted.pipeline_status_id,
      claimed_by_user_id: null,
      claimed_at: null,
      ...(managerId ? { assigned_manager_id: managerId } : {}),
    };
  } else {
    where = { AND: [base, { claimed_by_user_id: userId }] };
    data = { claimed_by_user_id: null, claimed_at: null };
  }

  const result = await prisma.$transaction(async tx => {
    // Historical CONTACTED leads may already own a saved or archived project.
    if (action !== "release" && await tx.lead.count({ where: base })) {
      const linked = await tx.$queryRaw<Array<{ found: number }>>`
        SELECT 1 AS found FROM legacy_workspaces,
        LATERAL jsonb_array_elements(
          (CASE WHEN jsonb_typeof(payload->'orders') = 'array' THEN payload->'orders' ELSE '[]'::jsonb END)
          || (CASE WHEN jsonb_typeof(payload->'archivedOrders') = 'array' THEN payload->'archivedOrders' ELSE '[]'::jsonb END)
        ) AS project
        WHERE workspace_id = 'primary' AND project->>'canonicalLeadId' = ${leadId}
        LIMIT 1`;
      if (action === "claim" && linked.length) return { count: 0, projectExists: true };
      if (action === "complete" && !linked.length) return { count: 0, projectMissing: true };
    }
    const changed = await tx.lead.updateMany({ where, data });
    if (changed.count === 1 && action === "complete") {
      const activity = await tx.activityLog.create({ data: {
        actor_user_id: userId, entity_type: "lead", entity_id: leadId,
        action_key: "lead.stage_changed", message: "По лиду создан проект. Это ещё не продажа.",
        metadata: { pipeline_status_code: "PROJECT_CREATED" },
      } });
      await enqueueLeadStage(tx, { leadId, stageCode: "PROJECT_CREATED", occurredAt: activity.created_at, eventId: activity.activity_id });
    }
    return changed;
  });
  if ("projectExists" in result) {
    return apiError(409, "lead_project_exists", "По этой заявке уже есть проект, в том числе он может быть в архиве. Откройте существующий проект.");
  }
  if ("projectMissing" in result) {
    return apiError(409, "lead_project_missing", "Проект ещё не сохранён на сервере. Заявка остаётся открытой.");
  }
  if (result.count !== 1) {
    const visible = await prisma.lead.count({ where: base });
    if (!visible) return apiError(404, "not_found", "Lead was not found.");
    return apiError(
      409,
      "lead_claim_conflict",
      action === "claim"
        ? "Эту заявку уже оформляет другой менеджер или она обработана — обновите список."
        : "Бронь заявки истекла или принадлежит другому менеджеру — обновите список.",
    );
  }
  return apiSuccess({ lead_id: leadId, action });
}
