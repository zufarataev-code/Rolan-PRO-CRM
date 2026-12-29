import { NextRequest } from "next/server";

import { ownerParcels, ParcelError, placeParcel } from "@/features/film-parcels/service";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ parcelId: string }> }) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER]);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Посылки видит только владелец.");
  if (auth.session.preview) return apiError(403, "forbidden", "Посылки видит только владелец.");
  const { parcelId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(parcelId)) return apiError(404, "not_found", "Посылка не найдена. Обновите страницу.");
  const body = (await request.json().catch(() => null)) as { place?: unknown; projects?: unknown } | null;
  try {
    await placeParcel(parcelId, body ?? {});
    return apiSuccess(await ownerParcels());
  } catch (failure) {
    if (failure instanceof ParcelError) return apiError(400, "invalid_payload", failure.message);
    throw failure;
  }
}
