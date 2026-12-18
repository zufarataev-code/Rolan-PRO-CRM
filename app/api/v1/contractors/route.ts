import { NextRequest } from "next/server";

import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { normalizeContractorInput, type ContractorInput } from "@/features/contractors/model";
import { CONTRACTOR_BULK_LIMIT, CONTRACTOR_ROLES, createContractors, listContractors } from "@/features/contractors/service";

export const dynamic = "force-dynamic";

/** «Подрядчики»: the whole directory (it is small) — the screen filters it on the device. */
export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, CONTRACTOR_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Contractor directory access denied.");
  const items = await listContractors().catch((error: unknown) => ({ error }));
  if (!Array.isArray(items)) return apiError(500, "contractors_unavailable", "Справочник подрядчиков сейчас недоступен.");
  return apiSuccess({ items });
}

/** One contractor ({ ...fields }) or a pasted list ({ items: [...] }). */
export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, CONTRACTOR_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Contractor directory access denied.");
  const body = (await request.json().catch(() => null)) as { items?: unknown } | null;
  const raw = Array.isArray(body?.items) ? body.items : [body];
  if (!raw.length) return apiError(400, "invalid_payload", "Список пуст.");
  if (raw.length > CONTRACTOR_BULK_LIMIT) return apiError(400, "too_many", `За один раз можно добавить до ${CONTRACTOR_BULK_LIMIT} подрядчиков.`);
  const items: ContractorInput[] = [];
  for (const [index, entry] of raw.entries()) {
    const checked = normalizeContractorInput(entry);
    if (!checked.ok) return apiError(400, "invalid_payload", raw.length > 1 ? `Строка ${index + 1}: ${checked.message}` : checked.message);
    items.push(checked.value);
  }
  const created = await createContractors(auth.session.user.user_id, items).catch((error: unknown) => ({ error }));
  if (!Array.isArray(created)) return apiError(500, "contractor_create_failed", "Не удалось сохранить подрядчика.");
  return apiSuccess({ items: created });
}
