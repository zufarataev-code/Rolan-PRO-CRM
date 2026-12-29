import { ROLE_CODES } from "@/lib/auth/constants";
import type { requireRequestSession } from "@/lib/auth/server";
import { createFieldWorkspace, isPrivilegedLegacyWorkspaceRole } from "@/features/legacy-crm/field-workspace";
import { hidesOwnerMoney, withoutOwnerMoney } from "@/features/legacy-crm/owner-money";
import { serviceSolutionsForViewer } from "@/features/legacy-crm/service-solutions";
import { readWorkspaceShared, type WorkspaceRecord } from "@/features/legacy-crm/workspace-read";
import { applyEmployeeDirectory, loadDirectoryMembers } from "@/features/team/directory";

type Session = Extract<Awaited<ReturnType<typeof requireRequestSession>>, { ok: true }>["session"];

/**
 * What this employee may see of the workspace is decided here and nowhere else.
 *
 * Owner, 2026-12-28: «СРМ очень долго грузиться». The screens of /crm used to ask the working CRM's state
 * endpoint for it: the whole workspace with every stored photo was written into a JSON text and read back again
 * inside the same server, before each screen. Now the endpoint and the screens take it from this function as it is.
 *
 * READ ONLY: for the owner the result shares its records with every other request (workspace-read.ts).
 */
export async function viewerWorkspacePayload(workspace: WorkspaceRecord, session: Session): Promise<Record<string, unknown>> {
  // Employee cards always come from PostgreSQL (one employee directory).
  // During "view as employee" this read must not write anything.
  const members = await loadDirectoryMembers((workspace.payload as { users?: unknown }).users ?? [], {
    persist: !session.preview,
  });
  // A manager may also have a field role but normally has one manager card.
  // In a role preview, derive this employee's cards from the isolated session
  // roles, in memory only; the directory and production assignments stay intact.
  const viewerMembers = session.preview ? members.map(member => member.userId === session.user.user_id
    ? { ...member, roles: session.roles } : member) : members;
  const payload = applyEmployeeDirectory(workspace.payload as Record<string, unknown>, viewerMembers);
  const legacyUserIds =
    members.find((member) => member.userId === session.user.user_id)?.legacyUserIds ??
    session.user.legacy_user_ids;
  const responsePayload = isPrivilegedLegacyWorkspaceRole(session.roles)
    // Owner, 2026-12-11: a manager does not see company finances or anyone else's pay.
    ? (hidesOwnerMoney(session.roles) ? withoutOwnerMoney(payload, legacyUserIds) : payload)
    : createFieldWorkspace(payload, session.roles, legacyUserIds);

  return serviceSolutionsForViewer(responsePayload, session.roles.includes(ROLE_CODES.OWNER),
    session.roles.includes(ROLE_CODES.INSTALLER) ? legacyUserIds : [], legacyUserIds);
}

/** The signed-in employee's workspace for the server's own screens, or null before the CRM is set up. READ ONLY. */
export async function readViewerWorkspace(session: Session) {
  const workspace = await readWorkspaceShared();
  return workspace ? viewerWorkspacePayload(workspace, session) : null;
}
