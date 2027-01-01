import { Prisma } from "@prisma/client";
import { NextRequest } from "next/server";

import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import {
  sanitizeLegacyPayload,
  validateLegacyPayload,
} from "@/features/legacy-crm/sanitize";
import { LEGACY_WORKSPACE_VIEW_ROLES } from "@/features/legacy-crm/api";
import { enforceProjectArchive, legacyProjectsIncludingArchive } from "@/features/legacy-crm/project-archive";
import { enforcePurgeTombstones } from "@/features/legacy-crm/project-purge";
import { applyEmployeeDirectory, loadDirectoryMembers } from "@/features/team/directory";
import {
  createFieldWorkspace,
  fieldActSignatureResults,
  hasFieldWorkspaceRole,
  isPrivilegedLegacyWorkspaceRole,
  mergeFieldWorkspace,
} from "@/features/legacy-crm/field-workspace";
import {
  findIntroducedClientIdentityDuplicate,
} from "@/features/sales/client-identity";

import { prepareServiceSolutions, serviceSolutionsForViewer } from "@/features/legacy-crm/service-solutions";
import { protectFilmOrigin } from "@/features/legacy-crm/film-origin";
import { protectTintWizAppointmentHistory } from "@/features/legacy-crm/tintwiz-appointment-history";
import { protectSmartFilmPurchase } from "@/features/legacy-crm/smart-film-purchase";
import { keepGeofenceSessions } from "@/features/installer-operations/geofence";
import { bankExistingPaymentValidation } from "@/features/legacy-crm/bank-existing-payment";
import { validateProjectDirectExpenses } from "@/features/legacy-crm/project-direct-expenses";
import { protectManagerPay, protectStaffRecords } from "@/features/legacy-crm/manager-pay-protection";
import { installerAdjustmentChangeAllowed } from "@/features/legacy-crm/installer-adjustment-gate";
import { prepareProductionStages, settleProductionProject } from "@/features/legacy-crm/production-stages";
import { prepareServiceScopeApprovals, protectServiceApprovedAmounts, type ScopeApprovalRefusal } from "@/features/legacy-crm/service-scope-approvals";
import { findRefusedProject, refusalNamingProject } from "@/features/legacy-crm/refused-project";
import { refuseManualProposalAcceptance } from "@/features/legacy-crm/client-accepts-proposal";
import { dedupePendingEditRequests, editRequestUpdates } from "@/features/legacy-crm/project-edit-requests";
import { buildLeadScopeWhere } from "@/features/sales/access";
import { pushAfterLegacySave } from "@/features/push/dispatcher";
import { jsonWithEtag } from "@/features/legacy-crm/json-etag";
import { hidesOwnerMoney, keepOwnerMoney, withoutOwnerMoney } from "@/features/legacy-crm/owner-money";
import { restoreWorkspaceThumbs, stubWorkspaceThumbs, thumbIndex } from "@/features/legacy-crm/photo-thumbs";
import { applyWorkspacePatch } from "@/features/legacy-crm/workspace-patch";
import { projectScopedWorkspace } from "@/features/legacy-crm/project-scope";
import { readWorkspaceShared } from "@/features/legacy-crm/workspace-read";

import { businessRules, contactFieldRules, requiredFieldRules, rulesAudit } from "@/features/crm-shell/contact-field-rules";

const WORKSPACE_ID = "primary";

function workspaceClients(payload: unknown) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return [];
  const clients = (payload as Record<string, unknown>).clients;
  if (!Array.isArray(clients)) return [];
  return clients.filter(
    (client): client is { id?: string; phone?: string | null; email?: string | null } =>
      Boolean(client && typeof client === "object" && !Array.isArray(client)),
  );
}

function duplicateClientError(duplicate: {
  existingClientId: string;
  duplicateClientId: string;
  matchedBy: "email" | "phone";
}) {
  return apiError(409, "duplicate_client", "Клиент с таким телефоном или email уже существует.", {
    existing_client_id: duplicate.existingClientId,
    duplicate_client_id: duplicate.duplicateClientId,
    matched_by: duplicate.matchedBy,
  });
}

export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, LEGACY_WORKSPACE_VIEW_ROLES);

  if (!auth.ok) {
    return apiError(
      auth.reason === "forbidden" ? 403 : 401,
      auth.reason,
      "Legacy CRM workspace access denied.",
    );
  }

  // Shared between requests and read only (workspace-read.ts): nothing below may change it.
  const workspace = await readWorkspaceShared();

  if (!workspace) {
    return apiError(404, "workspace_not_initialized", "CRM workspace is not initialized.");
  }

  // Employee cards always come from PostgreSQL (one employee directory).
  // During "view as employee" this read must not write anything.
  const members = await loadDirectoryMembers((workspace.payload as { users?: unknown }).users ?? [], {
    persist: !auth.session.preview,
  });
  // A manager may also have a field role but normally has one manager card.
  // In a role preview, derive this employee's cards from the isolated session
  // roles, in memory only; the directory and production assignments stay intact.
  const viewerMembers = auth.session.preview ? members.map(member => member.userId === auth.session.user.user_id
    ? { ...member, roles: auth.session.roles } : member) : members;
  const payload = applyEmployeeDirectory(workspace.payload as Record<string, unknown>, viewerMembers);
  const legacyUserIds =
    members.find((member) => member.userId === auth.session.user.user_id)?.legacyUserIds ??
    auth.session.user.legacy_user_ids;
  const responsePayload = isPrivilegedLegacyWorkspaceRole(auth.session.roles)
    // Owner, 2026-12-11: a manager does not see company finances or anyone else's pay.
    ? (hidesOwnerMoney(auth.session.roles) ? withoutOwnerMoney(payload, legacyUserIds) : payload)
    : createFieldWorkspace(payload, auth.session.roles, legacyUserIds);

  const data = {
    payload: serviceSolutionsForViewer(responsePayload, auth.session.roles.includes(ROLE_CODES.OWNER),
      auth.session.roles.includes(ROLE_CODES.INSTALLER) ? legacyUserIds : [], legacyUserIds),
    revision: workspace.revision,
    updated_at: workspace.updated_at,
  };
  // Owner, 2026-12-18 («Делай все»): a project opened by its link is shown first from the
  // viewer's own workspace cut to that project (project-scope.ts); never cached, never saved.
  const scopedProjectId = request.nextUrl.searchParams.get("order");
  if (scopedProjectId !== null && request.nextUrl.pathname === "/api/v1/legacy-crm/state") {
    const scoped = projectScopedWorkspace(stubWorkspaceThumbs(data.payload, thumbIndex(workspace.payload, workspace.revision)), scopedProjectId);
    if (!scoped) return apiError(404, "project_not_found", "This project is not in your CRM workspace.");
    const response = apiSuccess({ ...data, payload: scoped, scoped_project_id: scopedProjectId });
    response.headers.set("Cache-Control", "no-store");
    return response;
  }
  // The browser's own request for the workspace may be answered «not modified»
  // (304). Server-side readers (the new interface, the field screens) call this
  // handler with their own request and always get the full body.
  if (request.nextUrl.pathname === "/api/v1/legacy-crm/state") {
    // Owner, 2026-12-18 («СРМ тормозит»): the browser gets previews of stored photos as short
    // addresses, not as pictures inside the workspace (src/features/legacy-crm/photo-thumbs.ts).
    const index = thumbIndex(workspace.payload, workspace.revision);
    const browserData = { ...data, payload: stubWorkspaceThumbs(data.payload, index) };
    return jsonWithEtag({ data: browserData, meta: {}, errors: [] }, request.headers.get("if-none-match"));
  }
  return apiSuccess(data);
}

export async function PUT(request: NextRequest) {
  const auth = await requireRequestSession(request, LEGACY_WORKSPACE_VIEW_ROLES);

  if (!auth.ok) {
    return apiError(
      auth.reason === "forbidden" ? 403 : 401,
      auth.reason,
      "Legacy CRM workspace update denied.",
    );
  }

  const body = (await request.json().catch(() => null)) as
    | { payload?: unknown; patch?: unknown; revision?: number }
    | null;
  // Owner, 2026-12-18 («Делай все»): a save may send only its changes (workspace-patch.ts).
  const isPatch = Boolean(body && body.payload === undefined && body.patch !== undefined);

  if (!body || !Number.isInteger(body.revision) || (!isPatch && !validateLegacyPayload(body.payload))) {
    return apiError(400, "invalid_payload", "A valid CRM payload and revision are required.");
  }

  const isPrivileged = isPrivilegedLegacyWorkspaceRole(auth.session.roles);

  if (!isPrivileged && !hasFieldWorkspaceRole(auth.session.roles)) {
    return apiError(403, "forbidden", "Legacy CRM workspace update denied.");
  }

  // Field employees see only their projects and «view as employee» a derived copy: they keep
  // sending the whole workspace, so the merge rules below see exactly what they always saw.
  if (isPatch && (!isPrivileged || auth.session.preview || body.revision === 0)) {
    return apiError(422, "patch_unavailable", "Send the whole CRM workspace for this save.");
  }

  if (body.revision === 0) {
    if (!validateLegacyPayload(body.payload)) {
      return apiError(400, "invalid_payload", "A valid CRM payload and revision are required.");
    }
    const payload = sanitizeLegacyPayload(body.payload);
    if (!auth.session.roles.includes(ROLE_CODES.OWNER)) {
      return apiError(403, "forbidden", "Only the owner can initialize CRM data.");
    }

    // The first snapshot is the baseline: historical duplicates it contains
    // are preserved (restore/migration must not require merging customers).
    // Only duplicates introduced by later saves are rejected.

    try {
      const workspace = await prisma.legacyWorkspace.create({
        data: {
          workspace_id: WORKSPACE_ID,
          payload,
          revision: 1,
          updated_by: auth.session.user.user_id,
        },
      });

      return apiSuccess({ revision: workspace.revision, updated_at: workspace.updated_at });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return apiError(409, "workspace_exists", "CRM workspace is already initialized.");
      }
      throw error;
    }
  }

  const currentWorkspace = await prisma.legacyWorkspace.findUnique({
    where: { workspace_id: WORKSPACE_ID },
  });

  if (!currentWorkspace || currentWorkspace.revision !== body.revision) {
    return apiError(409, "revision_conflict", "CRM data changed in another browser.", {
      current_revision: currentWorkspace?.revision ?? null,
      updated_at: currentWorkspace?.updated_at ?? null,
    });
  }

  if (isPatch) {
    // The browser's changes go onto the workspace as GET gave it at this revision (a copy: the
    // checks below still compare with the stored workspace as it is).
    const stored = structuredClone(currentWorkspace.payload) as Record<string, unknown>;
    const members = await loadDirectoryMembers((stored as { users?: unknown }).users ?? [], { persist: false });
    const viewerLegacyIds = members.find((member) => member.userId === auth.session.user.user_id)?.legacyUserIds
      ?? auth.session.user.legacy_user_ids;
    const directoryView = applyEmployeeDirectory(stored, members);
    // A manager's browser got the workspace without company money (see GET): the same view here,
    // and keepOwnerMoney below keeps the server's values whatever the patch says.
    const roleView = hidesOwnerMoney(auth.session.roles)
      ? withoutOwnerMoney(directoryView, viewerLegacyIds)
      : directoryView;
    const view = stubWorkspaceThumbs(serviceSolutionsForViewer(roleView,
      auth.session.roles.includes(ROLE_CODES.OWNER),
      auth.session.roles.includes(ROLE_CODES.INSTALLER) ? viewerLegacyIds : [], viewerLegacyIds),
    thumbIndex(currentWorkspace.payload, currentWorkspace.revision)) as Record<string, unknown>;
    const patched = applyWorkspacePatch(view, body.patch);
    if (!patched.ok) {
      return apiError(422, "patch_base_mismatch", "Send the whole CRM workspace for this save.", { reason: patched.reason });
    }
    body.payload = patched.payload;
  }

  // The browser holds previews of stored photos as addresses (see GET): each is put back to the
  // preview stored on the server before anything else reads the save.
  body.payload = restoreWorkspaceThumbs(body.payload, thumbIndex(currentWorkspace.payload, currentWorkspace.revision)).payload;
  if (!validateLegacyPayload(body.payload)) {
    return apiError(400, "invalid_payload", "A valid CRM payload and revision are required.");
  }
  const payload = sanitizeLegacyPayload(body.payload);

  // P0 review #2: the field employee's cards are resolved by the server directory, as GET does
  // (a shared legacy id in the session is not the employee's own card). Read-only here. The
  // same ids decide the act signature, project access in the merge and the result visibility.
  const actSignerLegacyIds = isPrivileged ? [] : (
    (await loadDirectoryMembers((currentWorkspace.payload as { users?: unknown }).users ?? [], { persist: false }))
      .find((member) => member.userId === auth.session.user.user_id)?.legacyUserIds ?? auth.session.user.legacy_user_ids);
  const mergedPayload = isPrivileged
    ? enforceProjectArchive(
        currentWorkspace.payload as Record<string, unknown>,
        payload as Record<string, unknown>,
        auth.session.roles.includes(ROLE_CODES.OWNER),
      ) as Prisma.InputJsonValue
    : sanitizeLegacyPayload(
        mergeFieldWorkspace(
          currentWorkspace.payload as Record<string, unknown>,
          body.payload,
          auth.session.roles,
          actSignerLegacyIds,
          { actSignerLegacyIds },
        ),
      );
  // Owner, 2026-12-11: a manager's browser no longer has company finances or other people's
  // pay (see GET), so its save keeps the server's values for them.
  if (isPrivileged && hidesOwnerMoney(auth.session.roles)) {
    keepOwnerMoney(currentWorkspace.payload as Record<string, unknown>, mergedPayload as Record<string, unknown>);
  }
  // A browser's signing attempt is a request, never stored data.
  for (const order of ((mergedPayload as Record<string, any>).orders || []) as Record<string, any>[]) {
    if (order && typeof order === "object" && "actSignatureAttempt" in order) delete order.actSignatureAttempt;
  }
  // A browser can edit phone, photo or pay settings on a card, but never the
  // employee's name, email, role or access — those are re-applied from PostgreSQL.
  // Owner, 2026-12-18: a project or contact deleted for good never comes back from a stale
  // browser, and only the delete itself changes the list of deleted ids.
  const nextPayload = enforcePurgeTombstones(
    currentWorkspace.payload as Record<string, unknown>,
    applyEmployeeDirectory(
      mergedPayload as Record<string, unknown>,
      await loadDirectoryMembers((mergedPayload as { users?: unknown }).users ?? []),
    ),
  ) as typeof mergedPayload;
  keepGeofenceSessions(
    currentWorkspace.payload as Record<string, unknown>,
    nextPayload as Record<string, unknown>,
    auth.session.roles.includes(ROLE_CODES.OWNER),
  );
  // P0 review #8: one waiting owner request per project and manager.
  dedupePendingEditRequests(currentWorkspace.payload as Record<string, unknown>, nextPayload as Record<string, unknown>);

  // Owner, 2026-11-27: «пока тестируем — сними все ограничения». Only the owner turns
  // the testing mode on or off; while it is on (as saved before this request), a save is
  // not rejected by the business-rule checks below. Sign-in, roles and money visibility stay.
  const isOwner = auth.session.roles.includes(ROLE_CODES.OWNER);
  const currentSettings = ((currentWorkspace.payload as Record<string, any>).settings ?? {}) as Record<string, unknown>;
  const nextSettings = (nextPayload as Record<string, any>).settings as Record<string, unknown> | undefined;
  if (!isOwner && nextSettings && JSON.stringify(nextSettings.testingMode ?? null) !== JSON.stringify(currentSettings.testingMode ?? null)) {
    if (currentSettings.testingMode === undefined) delete nextSettings.testingMode;
    else nextSettings.testingMode = currentSettings.testingMode;
  }
  if (nextSettings) {
    if (!isOwner && currentSettings.contactFieldRules === undefined) delete nextSettings.contactFieldRules;
    else if (!isOwner) nextSettings.contactFieldRules = currentSettings.contactFieldRules;
    else if (nextSettings.contactFieldRules !== undefined) nextSettings.contactFieldRules = contactFieldRules(nextSettings.contactFieldRules);
    for (const key of ["requiredFieldRules", "businessRules", "rulesAudit"] as const) {
      if (!isOwner && currentSettings[key] === undefined) delete nextSettings[key];
      else if (!isOwner) nextSettings[key] = currentSettings[key];
    }
    if (isOwner && nextSettings.requiredFieldRules !== undefined) {
      nextSettings.requiredFieldRules = requiredFieldRules({ requiredFieldRules: nextSettings.requiredFieldRules, contactFieldRules: nextSettings.contactFieldRules });
    }
    if (isOwner && nextSettings.businessRules !== undefined) nextSettings.businessRules = businessRules(nextSettings.businessRules);
    if (isOwner && nextSettings.rulesAudit !== undefined) nextSettings.rulesAudit = rulesAudit(nextSettings.rulesAudit);
  }
  // Owner, 2026-12-03: the bonus «сверх сделки» is the owner's own decision. A save from anyone
  // else keeps the bonuses as they are on the server.
  const currentBonuses = (currentWorkspace.payload as Record<string, any>).payrollBonuses;
  if (!isOwner && JSON.stringify((nextPayload as Record<string, any>).payrollBonuses ?? null) !== JSON.stringify(currentBonuses ?? null)) {
    if (currentBonuses === undefined) delete (nextPayload as Record<string, any>).payrollBonuses;
    else (nextPayload as Record<string, any>).payrollBonuses = currentBonuses;
  }
  // Owner, 2026-12-22: the manager keeps the CRM himself and is paid from it, so what decides his pay
  // (the terms, «Чья ошибка», «Проверено») keeps the server's value in a save from anyone but the owner.
  protectManagerPay(currentWorkspace.payload as Record<string, unknown>, nextPayload as Record<string, unknown>, isOwner,
    auth.session.roles.includes(ROLE_CODES.MANAGER) ? auth.session.user.legacy_user_ids : []);
  if (isPrivileged && !isOwner) protectStaffRecords(currentWorkspace.payload as Record<string, unknown>, nextPayload as Record<string, unknown>, auth.session.user.legacy_user_ids);
  // Owner, 2026-12-22: the smart film purchase under a project is entered by the owner only
  // (smart-film-purchase.ts); a save from anyone else keeps the stored one.
  protectSmartFilmPurchase(currentWorkspace.payload as Record<string, unknown>, nextPayload as Record<string, unknown>, isOwner);
  // Owner, 2026-12-28: nor does a save from anyone else change where the film comes from (film-origin.ts).
  protectFilmOrigin(currentWorkspace.payload as Record<string, unknown>, nextPayload as Record<string, unknown>, isOwner);
  protectTintWizAppointmentHistory(currentWorkspace.payload as Record<string, unknown>, nextPayload as Record<string, unknown>);
  const testingMode = (currentSettings.testingMode as { on?: unknown } | undefined)?.on === true;
  const rule = (error: string | null) => (testingMode ? null : error);

  const managerLegacyIds = auth.session.roles.includes(ROLE_CODES.MANAGER) ? auth.session.user.legacy_user_ids : [];
  const sessionUserId = auth.session.user.user_id;
  // The same checks, in the same order, as below; used only after a refusal to find
  // the one project it is about (see refused-project.ts).
  const validateProjects = (current: Record<string, unknown>, candidate: Record<string, unknown>): string | null =>
    refuseManualProposalAcceptance(current, candidate)
    ?? prepareServiceScopeApprovals(current, candidate, isOwner, managerLegacyIds, sessionUserId)
    ?? prepareProductionStages(current, candidate, isOwner, managerLegacyIds, !isPrivileged, sessionUserId)
    ?? prepareServiceSolutions(current, candidate, isOwner, managerLegacyIds, !isPrivileged)
    ?? validateProjectDirectExpenses(current, candidate, isOwner, managerLegacyIds);
  // Owner, 2026-11-27: one refused project must not block every other save from the
  // device. Name the project, so the browser sets only its change aside.
  const refuseSave = (code: string, message: string) => {
    const project = findRefusedProject(
      currentWorkspace.payload as Record<string, unknown>, nextPayload as Record<string, unknown>, validateProjects);
    return apiError(400, code, refusalNamingProject(message, project),
      project ? { refused_project_id: project.id, refused_project_number: project.number } : {});
  };

  // Owner, 2026-12-26: only the client accepts a funnel project's KP (his signature or his payment). For every
  // role, the owner included, and in «Режим наладки» too; a project entered after the fact keeps the manual step.
  const acceptanceError = refuseManualProposalAcceptance(currentWorkspace.payload as Record<string, unknown>, nextPayload as Record<string, unknown>);
  if (acceptanceError) return refuseSave("client_must_accept_proposal", acceptanceError);

  const service_approval_refusals: ScopeApprovalRefusal[] = [];
  const scopeError = prepareServiceScopeApprovals(currentWorkspace.payload as Record<string, unknown>,nextPayload as Record<string, unknown>,
    isOwner, managerLegacyIds, sessionUserId, service_approval_refusals);
  if (rule(scopeError)) return refuseSave("invalid_service_approval", scopeError as string);
  // P0 round 8: the frozen approved amounts keep the server's value unless the owner or the
  // responsible manager records an approval or a confirmed calculation (not a business rule:
  // applied in the testing mode too).
  protectServiceApprovedAmounts(currentWorkspace.payload as Record<string, unknown>, nextPayload as Record<string, unknown>, isOwner, managerLegacyIds);
  const stageError = prepareProductionStages(currentWorkspace.payload as Record<string, unknown>,
    nextPayload as Record<string, unknown>, isOwner, managerLegacyIds, !isPrivileged, sessionUserId);
  if (rule(stageError)) return refuseSave("invalid_production_stage", stageError as string);

  const solutionError = prepareServiceSolutions(
    currentWorkspace.payload as Record<string, unknown>,
    nextPayload as Record<string, unknown>,
    isOwner,
    managerLegacyIds,
    !isPrivileged,
  );
  if (rule(solutionError)) return refuseSave("invalid_service_solution", solutionError as string);
  for (const order of (nextPayload as Record<string, any>).orders || []) {
    const previous = ((currentWorkspace.payload as Record<string, any>).orders || []).find((item: Record<string, any>) => item.id === order.id) || {};
    if (!testingMode && !auth.session.roles.includes(ROLE_CODES.OWNER) && (JSON.stringify(order.googleAdsCostsReview) !== JSON.stringify(previous.googleAdsCostsReview) || JSON.stringify(order.googleAdsPayrollReview) !== JSON.stringify(previous.googleAdsPayrollReview))) {
      return apiError(403, "owner_cost_review_required", "Only the owner can confirm actual project costs.",
        { refused_project_id: String(order.id ?? ''), refused_project_number: String(order.number ?? '') });
    }
    if (!testingMode && !auth.session.roles.includes(ROLE_CODES.OWNER) && (order.canonicalLeadId ?? null) !== (previous.canonicalLeadId ?? null)) {
      if (previous.id || !auth.session.roles.includes(ROLE_CODES.MANAGER) || typeof order.canonicalLeadId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(order.canonicalLeadId)
        || [...legacyProjectsIncludingArchive(currentWorkspace.payload as Record<string, unknown>), ...legacyProjectsIncludingArchive(nextPayload as Record<string, unknown>)].some(other => other.id !== order.id && other.canonicalLeadId === order.canonicalLeadId)
        || !await prisma.lead.findFirst({ where: { lead_id: order.canonicalLeadId, ...buildLeadScopeWhere(auth.session.user.user_id) }, select: { lead_id: true } })) {
        return apiError(403, "original_lead_protected", "The original project lead cannot be replaced; new projects require an accessible lead.",
          { refused_project_id: String(order.id ?? ''), refused_project_number: String(order.number ?? '') });
      }
    }
    settleProductionProject(previous, order, nextPayload as Record<string, any>, auth.session.user.user_id, { canAlreadySettle: !isPrivileged });
    // Check after server settlement. Existing historical adjustments are preserved, even on a reopened project.
    const adjustmentBefore = previous.id ? previous : legacyProjectsIncludingArchive(currentWorkspace.payload as Record<string, unknown>).find(other => other.id === order.id);
    if (isOwner && !installerAdjustmentChangeAllowed(adjustmentBefore, order)) {
      return apiError(400, "installation_not_completed", "Доплата монтажнику доступна после завершения монтажа.",
        { refused_project_id: String(order.id ?? ''), refused_project_number: String(order.number ?? '') });
    }
  }

  const expenseError = validateProjectDirectExpenses(
    currentWorkspace.payload as Record<string, unknown>, nextPayload as Record<string, unknown>,
    auth.session.roles.includes(ROLE_CODES.OWNER),
    auth.session.roles.includes(ROLE_CODES.MANAGER) ? auth.session.user.legacy_user_ids : [],
  );
  if (rule(expenseError)) return refuseSave("invalid_project_expense", expenseError as string);

  const bankReconcile = bankExistingPaymentValidation(currentWorkspace.payload as Record<string, unknown>, nextPayload as Record<string, unknown>, isOwner);
  if (bankReconcile.error) return apiError(400, "bank_payment_reconciliation_invalid", bankReconcile.error);
  if (bankReconcile.evidence.length) {
    const bankRows = await prisma.bankTransaction.findMany({
      where: { transaction_id: { in: bankReconcile.evidence.map(item => item.transactionId) }, pending: false, removed_at: null },
      select: { transaction_id: true, amount: true, date: true, iso_currency: true },
    });
    if (bankReconcile.evidence.some(item => !bankRows.some(row =>
      row.transaction_id === item.transactionId && row.iso_currency === "USD" &&
      Math.abs(Number(row.amount) + item.amount) <= 0.000001 && row.date.toISOString().slice(0, 10) === item.day))) {
      return apiError(400, "bank_payment_evidence_missing", "Банковская операция не подтверждена, изменилась или не совпадает по сумме/дате.");
    }
  }

  const introducedDuplicate = findIntroducedClientIdentityDuplicate(
    workspaceClients(currentWorkspace.payload),
    workspaceClients(nextPayload),
  );
  // Owner, 2026-11-30: режим наладки lets a save with a repeated phone or email through too.
  if (introducedDuplicate && !testingMode) return duplicateClientError(introducedDuplicate);

  const updated = await prisma.legacyWorkspace.updateMany({
    where: {
      workspace_id: WORKSPACE_ID,
      revision: body.revision,
    },
    data: {
      payload: nextPayload,
      revision: { increment: 1 },
      updated_by: auth.session.user.user_id,
    },
  });

  if (updated.count !== 1) {
    const current = await prisma.legacyWorkspace.findUnique({
      where: { workspace_id: WORKSPACE_ID },
      select: { revision: true, updated_at: true },
    });

    return apiError(409, "revision_conflict", "CRM data changed in another browser.", {
      current_revision: current?.revision ?? null,
      updated_at: current?.updated_at ?? null,
    });
  }

  // Phone pushes for new assignments, measurements and accepted proposals.
  pushAfterLegacySave(currentWorkspace.payload, nextPayload, auth.session.user.user_id);

  const workspace = await prisma.legacyWorkspace.findUniqueOrThrow({
    where: { workspace_id: WORKSPACE_ID },
    select: { revision: true, updated_at: true },
  });

  const stagePayload = serviceSolutionsForViewer(isPrivileged ? nextPayload as Record<string, any>
    : createFieldWorkspace(nextPayload as Record<string, unknown>, auth.session.roles, actSignerLegacyIds) as Record<string, any>,
    auth.session.roles.includes(ROLE_CODES.OWNER)) as Record<string, any>;
  // P0, 2026-12-06 (review #1): each field signing attempt gets the server's explicit answer
  // for that project and attempt id (accepted, or refused with a reason). The saved act is
  // returned only for a project this employee still sees.
  const act_signature_results = isPrivileged ? [] : fieldActSignatureResults(body.payload,
    nextPayload as Record<string, unknown>,
    new Set(((stagePayload.orders || []) as Record<string, any>[]).map((order) => String(order?.id ?? ""))));
  const actSignatureAttempts = new Set(act_signature_results.filter((result) => result.accepted || result.reason === "already_signed").map((result) => result.id));
  // P0 review #8 (round 5): the stored edit requests (owner and manager only — field roles do
  // not make them), so the browser confirms a request from the server's answer.
  const edit_request_updates = isPrivileged
    ? editRequestUpdates(body.payload as Record<string, unknown>, nextPayload as Record<string, unknown>)
    : [];
  return apiSuccess({ ...workspace, act_signature_results, service_approval_refusals, edit_request_updates, production_stage_updates: (stagePayload.orders || [])
    .filter((order: Record<string, any>) => Array.isArray(order.serviceScopeApprovals) || Array.isArray(order.productionStages) || actSignatureAttempts.has(String(order.id)))
    .map((order: Record<string, any>) => ({ id: order.id,
      productionStages: order.productionStages || (Array.isArray(order.serviceScopeApprovals) ? [] : undefined), serviceScopeApprovals: order.serviceScopeApprovals,
      // Round 10 (Codex review 9, blocker 5): the amounts the server stored beside the approvals.
      ...(isPrivileged ? { serviceApprovedAmounts: order.serviceApprovedAmounts ?? null } : {}), status: order.status, installationDoneAt: order.installationDoneAt, serviceProgress: order.serviceProgress, serviceSchedules: order.serviceSchedules, installerIds: order.installerIds, installationAt: order.installationAt, servicesClosedNotice: order.servicesClosedNotice, timeline: order.timeline,
      stageExpenses: (order.extraExpenses || []).filter((expense: Record<string, any>) => expense.stageDerived === true) })) });
}
