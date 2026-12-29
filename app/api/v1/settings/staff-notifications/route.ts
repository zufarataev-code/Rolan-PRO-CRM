import { NextRequest } from "next/server";

import { loadStaffNoticePeople, readLeadNoticeRules, saveLeadNoticePrefs } from "@/features/notifications/staff-prefs";
import { notifyNewLeadsChecked, roleLeadNoticeDefault } from "@/features/notifications/staff-routing";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER]);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Only the owner sets staff notification rules.");
  const [rules, people, users] = await Promise.all([
    readLeadNoticeRules(),
    loadStaffNoticePeople(),
    prisma.user.findMany({ where: { is_active: true }, select: { user_id: true, full_name: true, email: true }, orderBy: { full_name: "asc" } }),
  ]);
  const names = new Map(users.map((user) => [user.user_id, user]));
  return apiSuccess({
    rules,
    people: people.map((person) => ({
      user_id: person.userId,
      full_name: names.get(person.userId)?.full_name ?? "",
      email: names.get(person.userId)?.email ?? "",
      roles: person.roles,
      notify_new_leads: notifyNewLeadsChecked(person, rules),
      field_role: !person.roles.includes("OWNER") && !person.roles.includes("MANAGER"),
      default_on: roleLeadNoticeDefault(person.roles, rules),
    })),
  });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER]);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Only the owner sets staff notification rules.");
  if (auth.session.preview) return apiError(403, "preview_read_only", "Просмотр глазами сотрудника — только чтение.");
  const body = (await request.json().catch(() => null)) as {
    rules?: unknown;
    people?: Array<{ user_id?: string; notify_new_leads?: boolean }>;
  } | null;
  const saved = await saveLeadNoticePrefs({
    rules: body?.rules,
    people: (body?.people ?? [])
      .filter((row) => typeof row.user_id === "string")
      .map((row) => ({ userId: String(row.user_id), notifyNewLeads: row.notify_new_leads === true })),
  });
  if (body?.rules && typeof body.rules === "object") {
    const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true, revision: true } });
    const payload = workspace?.payload && typeof workspace.payload === "object" && !Array.isArray(workspace.payload) ? { ...(workspace.payload as Record<string, unknown>) } : null;
    if (workspace && payload) {
      const settings = payload.settings && typeof payload.settings === "object" && !Array.isArray(payload.settings) ? { ...(payload.settings as Record<string, unknown>) } : {};
      settings.staffNotifications = saved.rules;
      payload.settings = settings;
      await prisma.legacyWorkspace.updateMany({
        where: { workspace_id: "primary", revision: workspace.revision },
        data: { payload: payload as object, revision: { increment: 1 } },
      });
    }
  }
  return apiSuccess(saved);
}
