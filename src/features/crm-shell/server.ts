import type { NextRequest } from "next/server";

import { FIELD_CARD_COOKIE, fieldCabinet } from "@/features/crm-shell/field-cabinet";
import { ROLE_CODES, calendarViewerKind } from "@/lib/auth/constants";
import { applyEmployeeDirectory, loadDirectoryMembers } from "@/features/team/directory";
import { requireRequestSession } from "@/lib/auth/server";
import { createFieldWorkspace } from "@/features/legacy-crm/field-workspace";
import { withoutOwnerMoney } from "@/features/legacy-crm/owner-money";
import { serviceSolutionsForViewer } from "@/features/legacy-crm/service-solutions";
import { readCalendarWorkspace } from "@/features/legacy-crm/workspace-read";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { getEnv } from "@/lib/env";
import { runCrmEngine, type EngineRequest } from "@/features/crm-shell/engine";
// What this employee may see is decided in one place — the working CRM's state
// endpoint. The new interface reads through it and never around it.
import { GET as readLegacyState } from "../../../app/api/v1/legacy-crm/state/route";
import { listConsultationsForCalendar } from "@/features/consultations/service";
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
  return calendarViewerKind(roles);
}

/** The company's money is the owner's alone: a manager never gets these models. */
const OWNER_MODELS: ReadonlySet<EngineRequest["model"]> = new Set(["money", "analytics", "ownerDynamics"]);
/** These count by the working week and day of Los Angeles, whatever the phone is set to. */
const LOS_ANGELES_MODELS: ReadonlySet<EngineRequest["model"]> = new Set(["overview", "calendar", "money", "analytics", "ownerDynamics"]);

export async function crmShellResponse(request: NextRequest, model: EngineRequest) {
  // The calendar is open to every signed-in employee. Other screens keep their role gate.
  const auth = await requireRequestSession(request, model.model === "calendar" ? undefined : OWNER_MODELS.has(model.model) ? [ROLE_CODES.OWNER] : CRM_SHELL_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "CRM access denied.");
  const defaultKind = calendarViewerKind(auth.session.roles);
  const viewerKind = defaultKind === "installer" || defaultKind === "measurer" ? fieldCabinet(auth.session.roles, request.cookies.get(FIELD_CARD_COOKIE)?.value) ?? defaultKind : defaultKind;
  let payload: Record<string, unknown> | undefined;
  let legacyUserIds: string[] = auth.session.user.legacy_user_ids ?? [];
  if (model.model === "calendar") {
    // Do not go through the workspace role gate: a staff login whose role is not
    // one of the four canonical codes must still receive the office calendar.
    const calendarRoles = viewerKind === "installer" ? [ROLE_CODES.INSTALLER] : viewerKind === "measurer" ? [ROLE_CODES.CONSULTANT] : auth.session.roles;
    const loaded = await calendarWorkspace(auth.session.user.user_id, calendarRoles, Boolean(auth.session.preview));
    if (!loaded) return apiError(404, "workspace_not_initialized", "CRM workspace is not initialized.");
    payload = loaded.payload;
    legacyUserIds = loaded.legacyUserIds;
  } else {
    const state = await readLegacyState(request);
    if (!state.ok) return state;
    const body = (await state.json()) as { data?: { payload?: Record<string, unknown> } };
    payload = body.data?.payload;
    if (!payload) return apiError(404, "workspace_not_initialized", "CRM workspace is not initialized.");
    const members = await loadDirectoryMembers(payload.users ?? [], { persist: false });
    legacyUserIds =
      members.find((member) => member.userId === auth.session.user.user_id)?.legacyUserIds ??
      auth.session.user.legacy_user_ids ??
      [];
  }

  // The calendar also shows consultations booked from leads; the working CRM
  // loads them from the same endpoint. Without them the calendar still opens.
  let consultations: unknown[] | undefined;
  if (model.model === "calendar") {
    // The consultations list keeps a manager on his own bookings. The shared
    // calendar must still show every employee's visits, including another
    // manager's lead consultation and another measurer's measurement.
    consultations = await listConsultationsForCalendar(auth.session).catch(() => undefined);
  }

  let result: Record<string, unknown>;
  try {
    result = runCrmEngine<Record<string, unknown>>(
      payload,
      {
        legacyUserIds,
        role: viewerKind,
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
  if (model.model === "analytics") result = await withAnalyticsMoney(result, payload);
  return apiSuccess(result);
}

/** Workspace for the shared calendar. Field-only logins get their own orders; everyone else gets the office schedule. */
async function calendarWorkspace(userId: string, roles: readonly string[], preview: boolean) {
  const workspace = await readCalendarWorkspace();
  if (!workspace) return null;
  const members = await loadDirectoryMembers((workspace.payload as { users?: unknown }).users ?? [], { persist: !preview });
  const payload = applyEmployeeDirectory(workspace.payload as Record<string, unknown>, members);
  const legacyUserIds = members.find((member) => member.userId === userId)?.legacyUserIds ?? [];
  const kind = calendarViewerKind(roles);
  const fieldOnly = kind === "installer" || kind === "measurer";
  const visible = fieldOnly
    ? createFieldWorkspace(payload, roles, legacyUserIds)
    : kind === "owner" ? payload : withoutOwnerMoney(payload, legacyUserIds);
  const owner = kind === "owner";
  return {
    legacyUserIds,
    payload: serviceSolutionsForViewer(visible, owner, kind === "installer" ? legacyUserIds : [], legacyUserIds) as Record<string, unknown>,
  };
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
