import { NextRequest } from "next/server";

import { requireRequestSession } from "@/lib/auth/server";
import { CONTRACTOR_ROLES } from "@/features/contractors/service";
import { normalizeJobDraft } from "@/features/contractor-jobs/model";
import { previewContractorJob } from "@/features/contractor-jobs/service";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

/** «Посмотреть перед отправкой»: the exact SMS and the contractor's page. Saves nothing, sends nothing. */
export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, CONTRACTOR_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Owner or manager session required.");
  const draft = normalizeJobDraft(await request.json().catch(() => null));
  if (!draft.ok) return apiError(400, "invalid_job", draft.message);
  const result = await previewContractorJob(draft.value);
  return result.ok ? apiSuccess(result.data) : apiError(result.status, result.code, result.message);
}
