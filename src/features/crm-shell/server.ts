import type { NextRequest } from "next/server";

import { ROLE_CODES, normalizeRoleCodes } from "@/lib/auth/constants";
import { loadDirectoryMembers } from "@/features/team/directory";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { getEnv } from "@/lib/env";
import { runCrmEngine, type EngineRequest } from "@/features/crm-shell/engine";
// What this employee may see is decided in one place — the working CRM's state
// endpoint. The new interface reads through it and never around it.
import { GET as readLegacyState } from "../../../app/api/v1/legacy-crm/state/route";
import { GET as readConsultations } from "../../../app/api/v1/consultations/route";
import { prisma } from "@/lib/db";
import { withAnalyticsMoney, withBankMoney, withOverviewMoney } from "@/features/crm-shell/money-server";
import { fillLeadPhones, leadIdsWithoutPhone } from "@/features/crm-shell/task-links";
import type { CrmTaskRow } from "@/features/crm-shell/types";

/** The new interface opens for the office first; field roles keep their working screens. */
export const CRM_SHELL_ROLES = [ROLE_CODES.OWNER, ROLE_CODES.MANAGER] as const;
/** Installers and measurers open the same calendar. Other new-interface models stay with the office. */
export const CRM_CALENDAR_ROLES = [ROLE_CODES.OWNER, ROLE_CODES.MANAGER, ROLE_CODES.INSTALLER, ROLE_CODES.CONSULTANT] as const;

/** The CRM role of a session, as the working CRM names it (a consultant is the measurer there). */
export function crmViewerRole(roles: readonly string[]): "owner" | "manager" | "installer" | "measurer" {
  const normalized = normalizeRoleCodes(roles);
  if (normalized.includes(ROLE_CODES.OWNER)) return "owner";
  if (normalized.includes(ROLE_CODES.MANAGER)) return "manager";
  if (normalized.includes(ROLE_CODES.INSTALLER)) return "installer";
  return "measurer";
}

/** The company's money is the owner's alone: a manager never gets these models. */
const OWNER_MODELS: ReadonlySet<EngineRequest["model"]> = new Set(["money", "analytics", "ownerDynamics"]);
/** These count by the working week and day of Los Angeles, whatever the phone is set to. */
const LOS_ANGELES_MODELS: ReadonlySet<EngineRequest["model"]> = new Set(["overview", "calendar", "money", "analytics", "ownerDynamics"]);

export async function crmShellResponse(request: NextRequest, model: EngineRequest) {
  const auth = await requireRequestSession(request, model.model === "calendar" ? CRM_CALENDAR_ROLES : OWNER_MODELS.has(model.model) ? [ROLE_CODES.OWNER] : CRM_SHELL_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "CRM access denied.");
  const state = await readLegacyState(request);
  if (!state.ok) return state;
  const body = (await state.json()) as { data?: { payload?: Record<string, unknown> } };
  const payload = body.data?.payload;
  if (!payload) return apiError(404, "workspace_not_initialized", "CRM workspace is not initialized.");
  // The workspace read may link a staff card during this same request. The session
  // was loaded before that write, so the calendar must use the directory ids,
  // not the empty link the login still carries. Otherwise a manager gets «no card»
  // and the calendar stays empty.
  const members = await loadDirectoryMembers(payload.users ?? [], { persist: false });
  const legacyUserIds =
    members.find((member) => member.userId === auth.session.user.user_id)?.legacyUserIds ??
    auth.session.user.legacy_user_ids ??
    [];

  // The calendar also shows consultations booked from leads; the working CRM
  // loads them from the same endpoint. Without them the calendar still opens.
  let consultations: unknown[] | undefined;
  if (model.model === "calendar") {
    const response = await readConsultations(request).catch(() => null);
    const items = response?.ok ? ((await response.json()) as { data?: { items?: unknown[] } }).data?.items : undefined;
    consultations = Array.isArray(items) ? items : undefined;
  }

  let result: Record<string, unknown>;
  try {
    result = runCrmEngine<Record<string, unknown>>(
      payload,
      {
        legacyUserIds,
        role: crmViewerRole(auth.session.roles),
        // The owner pulse week is the payroll week: Monday–Sunday in Los Angeles.
        // The office calendar and the owner pulse stay on Los Angeles time, even if the phone is set to UTC.
        timeZone: LOS_ANGELES_MODELS.has(model.model) ? "America/Los_Angeles" : (request.nextUrl.searchParams.get("tz") ?? undefined),
      },
      model,
      undefined,
      { consultations },
    );
  } catch (error) {
    console.error("[crm-shell] calculation failed", error);
    return apiError(500, "calculation_failed", "Не удалось посчитать данные. Откройте рабочую CRM.");
  }
  if (result.error === "no_card") return apiError(409, "no_card", "К вашему входу не привязана карточка сотрудника CRM.");
  if (result.error) return apiError(500, String(result.error), "Не удалось посчитать данные.");
  // The calendar map uses the same browser key the working CRM page already receives.
  if (model.model === "calendar" && result.map && typeof result.map === "object") {
    result.map = { ...(result.map as Record<string, unknown>), key: getEnv().googleMapsApiKey };
  }
  // A lead's task keeps the lead, not always its phone; the lead itself has it, so «Позвонить» works on old tasks too.
  if (model.model === "tasks") result = await withLeadPhones(result);
  if (model.model === "overview") result = await withOverviewMoney(result, { owner: auth.session.roles.includes(ROLE_CODES.OWNER), userId: auth.session.user.user_id });
  if (model.model === "money") result = await withBankMoney(result);
  if (model.model === "analytics") result = await withAnalyticsMoney(result);
  return apiSuccess(result);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function withLeadPhones(result: Record<string, unknown>) {
  const groups = ["open", "done"] as const;
  const all = groups.flatMap((key) => (Array.isArray(result[key]) ? (result[key] as CrmTaskRow[]) : []));
  const ids = leadIdsWithoutPhone(all).filter((id) => UUID.test(id));
  if (!ids.length) return result;
  const leads = await prisma.lead
    .findMany({ where: { lead_id: { in: ids } }, select: { lead_id: true, name: true, phone: true } })
    .catch((error: unknown) => {
      console.error("[crm-shell] lead phones for tasks", error);
      return [];
    });
  if (!leads.length) return result;
  const found = leads.map((lead) => ({ id: lead.lead_id, name: lead.name, phone: lead.phone }));
  const next = { ...result };
  for (const key of groups) if (Array.isArray(result[key])) next[key] = fillLeadPhones(result[key] as CrmTaskRow[], found);
  return next;
}
