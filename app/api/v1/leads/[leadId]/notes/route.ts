import { NextRequest } from "next/server";

import { addLeadNote, listLeadNotes } from "@/features/staff-notes/lead-notes";
import { visibleStaffNotes } from "@/features/staff-notes/model";
import { MANAGER_ROLES } from "@/features/sales/api";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { ROLE_CODES } from "@/lib/auth/constants";

type RouteContext = { params: Promise<{ leadId: string }> };

export const dynamic = "force-dynamic";

async function leadExists(leadId: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(leadId)) return null;
  return prisma.lead.findUnique({ where: { lead_id: leadId }, select: { lead_id: true } });
}

/** Staff notes of one lead. Owner and managers read every lead; field roles do not open lead cards. */
export async function GET(request: NextRequest, context: RouteContext) {
  const auth = await requireRequestSession(request, MANAGER_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Заметки лида недоступны.");
  const { leadId } = await context.params;
  if (!(await leadExists(leadId))) return apiError(404, "not_found", "Лид не найден.");
  const owner = auth.session.roles.includes(ROLE_CODES.OWNER);
  const showArchived = owner && request.nextUrl.searchParams.get("archived") === "1";
  const notes = visibleStaffNotes(await listLeadNotes(leadId), showArchived);
  return apiSuccess({ notes, canWrite: true, canSeeArchived: owner, viewerId: auth.session.user.user_id });
}

export async function POST(request: NextRequest, context: RouteContext) {
  const auth = await requireRequestSession(request, MANAGER_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Заметку сохранить нельзя.");
  const { leadId } = await context.params;
  if (!(await leadExists(leadId))) return apiError(404, "not_found", "Лид не найден.");
  const body = (await request.json().catch(() => null)) as { text?: unknown } | null;
  const note = await addLeadNote({
    leadId,
    actorUserId: auth.session.user.user_id,
    authorName: auth.session.user.full_name,
    text: typeof body?.text === "string" ? body.text : "",
  });
  if (!note) return apiError(400, "invalid_note", "Напишите текст заметки.");
  return apiSuccess({ note });
}
