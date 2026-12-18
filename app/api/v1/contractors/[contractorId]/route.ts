import { NextRequest } from "next/server";

import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { normalizeContractorInput } from "@/features/contractors/model";
import { CONTRACTOR_ROLES, deleteContractor, updateContractor } from "@/features/contractors/service";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ contractorId: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PATCH(request: NextRequest, context: Context) {
  const auth = await requireRequestSession(request, CONTRACTOR_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Contractor directory access denied.");
  const { contractorId } = await context.params;
  if (!UUID.test(contractorId)) return apiError(404, "not_found", "Подрядчик не найден.");
  const checked = normalizeContractorInput(await request.json().catch(() => null));
  if (!checked.ok) return apiError(400, "invalid_payload", checked.message);
  const item = await updateContractor(contractorId, checked.value);
  if (!item) return apiError(404, "not_found", "Подрядчик не найден.");
  return apiSuccess({ item });
}

export async function DELETE(request: NextRequest, context: Context) {
  const auth = await requireRequestSession(request, CONTRACTOR_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Contractor directory access denied.");
  const { contractorId } = await context.params;
  if (!UUID.test(contractorId)) return apiError(404, "not_found", "Подрядчик не найден.");
  const removed = await deleteContractor(contractorId).catch(() => false);
  if (!removed) return apiError(404, "not_found", "Подрядчик не найден.");
  return apiSuccess({ removed: true });
}
