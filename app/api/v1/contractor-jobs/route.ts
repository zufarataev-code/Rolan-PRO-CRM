import { NextRequest } from "next/server";

import { requireRequestSession } from "@/lib/auth/server";
import { CONTRACTOR_ROLES } from "@/features/contractors/service";
import { normalizeJobDraft } from "@/features/contractor-jobs/model";
import { listContractorJobs, sendContractorJob } from "@/features/contractor-jobs/service";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

/** What was sent to contractors for one project, with the real delivery of each SMS. */
export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, CONTRACTOR_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Owner or manager session required.");
  const orderId = new URL(request.url).searchParams.get("order") ?? "";
  if (!/^[A-Za-z0-9_-]{2,120}$/.test(orderId)) return apiError(400, "invalid_order", "Проект не найден.");
  return apiSuccess(await listContractorJobs(orderId));
}

/** «Отправить SMS»: only what the preview showed, only once. */
export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, CONTRACTOR_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Owner or manager session required.");
  const body = (await request.json().catch(() => null)) as { jobId?: unknown; phone?: unknown; text?: unknown; draft?: unknown } | null;
  const draft = normalizeJobDraft(body?.draft);
  if (!draft.ok) return apiError(400, "invalid_job", draft.message);
  const result = await sendContractorJob({ jobId: body?.jobId, phone: body?.phone, text: body?.text, draft: draft.value, userId: auth.session.user.user_id });
  return result.ok ? apiSuccess(result.data) : apiError(result.status, result.code, result.message);
}
