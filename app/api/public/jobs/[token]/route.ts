import { markPublicJob } from "@/features/contractor-jobs/service";
import { jobIdFromToken } from "@/features/contractor-jobs/token";
import { apiError, apiSuccess } from "@/lib/http/api-response";

type RouteContext = { params: Promise<{ token: string }> };

/** The contractor's page says it was opened, and later «Подтверждаю». Nothing else can be changed by the link. */
export async function POST(request: Request, context: RouteContext) {
  const jobId = jobIdFromToken((await context.params).token);
  if (!jobId) return apiError(404, "not_found", "Ссылка недействительна.");
  const body = (await request.json().catch(() => null)) as { action?: unknown; shown?: unknown } | null;
  if (body?.action !== "open" && body?.action !== "confirm") return apiError(400, "invalid_action", "Неизвестное действие.");
  const result = await markPublicJob(jobId, body.action, body.shown);
  return result ? apiSuccess(result) : apiError(410, "closed", "Ссылка закрыта. Позвоните в RolanPRO.");
}
