import { Prisma } from "@prisma/client";
import type { NextRequest } from "next/server";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { historySameOrigin } from "@/lib/http/history-origin";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { applyTintWizAppointmentHistory, planTintWizAppointmentHistory, tintWizAppointmentPreviewToken } from "@/features/legacy-crm/tintwiz-appointment-history";

type Row = Record<string, unknown>;
export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER]);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Требуется доступ владельца.");
  if (auth.session.preview || ("viaApiKey" in auth.session && auth.session.viaApiKey) || !historySameOrigin(request)) return apiError(403, "forbidden", "Откройте импорт визитов из кабинета владельца.");
  if (Number(request.headers.get("content-length") ?? 0) > 1_000_000) return apiError(413, "payload_too_large", "Файл слишком большой.");
  const input = await request.json().catch(() => null) as Row | null;
  if (!input || !["preview", "apply"].includes(String(input.action))) return apiError(400, "invalid_action", "Нужен предпросмотр визитов.");
  try {
    return await prisma.$transaction(async tx => {
      const workspace = await tx.legacyWorkspace.findUnique({ where: { workspace_id: "primary" } });
      if (!workspace) return apiError(404, "workspace_not_initialized", "Рабочая база не найдена.");
      const payload = workspace.payload as Row;
      const now = new Date();
      const plan = planTintWizAppointmentHistory(payload, input.projects, now);
      if (plan.error || !plan.changes) return apiError(409, plan.error || "invalid_plan", "Не удалось безопасно сопоставить визиты. Проверьте исходные данные.", { project_id: plan.orderId ?? "" });
      const token = tintWizAppointmentPreviewToken(workspace.revision, plan);
      const changes = plan.changes.map(({previous: _previous, ...item}) => item);
      if (input.action === "preview") return apiSuccess({ revision: workspace.revision, token, changes });
      if (input.revision !== workspace.revision || input.token !== token || input.confirmation !== "SCHEDULE_HISTORY_ONLY") return apiError(409, "revision_conflict", "Данные изменились или нет подтверждения. Повторите проверку.");
      const changed = changes.filter(item => !item.unchanged).length;
      if (!changed) return apiSuccess({ changed: 0, revision: workspace.revision });
      // Only historical appointment provenance; no existing workflow, payment, payroll, stock or notification hooks.
      const next = applyTintWizAppointmentHistory(payload, plan.changes, now.toISOString(), auth.session.user.user_id);
      const result = await tx.legacyWorkspace.updateMany({
        where: { workspace_id: "primary", revision: workspace.revision },
        data: { payload: next as Prisma.InputJsonValue, revision: { increment: 1 }, updated_by: auth.session.user.user_id },
      });
      if (result.count !== 1) return apiError(409, "revision_conflict", "Рабочие данные изменились. Повторите проверку.");
      return apiSuccess({ changed, revision: workspace.revision + 1 });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return apiError(409, "revision_conflict", "Рабочие данные изменились. Повторите проверку.");
    throw error;
  }
}
