import { NextRequest } from "next/server";

import { updateLeadNote } from "@/features/staff-notes/lead-notes";
import { MANAGER_ROLES } from "@/features/sales/api";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

type RouteContext = { params: Promise<{ leadId: string; noteId: string }> };

export const dynamic = "force-dynamic";

export async function PATCH(request: NextRequest, context: RouteContext) {
  const auth = await requireRequestSession(request, MANAGER_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Заметку изменить нельзя.");
  const { leadId, noteId } = await context.params;
  const body = (await request.json().catch(() => null)) as { text?: unknown; pinned?: unknown; archived?: unknown } | null;
  if (!body) return apiError(400, "invalid_payload", "Нет данных заметки.");
  const result = await updateLeadNote({
    leadId,
    noteId,
    actorUserId: auth.session.user.user_id,
    owner: auth.session.roles.includes(ROLE_CODES.OWNER),
    text: typeof body.text === "string" ? body.text : undefined,
    pinned: typeof body.pinned === "boolean" ? body.pinned : undefined,
    archived: typeof body.archived === "boolean" ? body.archived : undefined,
  });
  if (!result.note) return apiError(result.error === "Заметка не найдена." ? 404 : 403, "note_denied", result.error || "Заметка не найдена.");
  return apiSuccess({ note: result.note });
}
