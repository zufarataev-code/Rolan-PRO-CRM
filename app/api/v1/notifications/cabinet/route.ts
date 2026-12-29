import { NextRequest } from "next/server";

import { setActiveCabinet } from "@/features/notifications/staff-prefs";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

const CABINET_ROLES = [ROLE_CODES.OWNER, ROLE_CODES.MANAGER, ROLE_CODES.CONSULTANT, ROLE_CODES.INSTALLER] as const;

/** Records which cabinet is open so lead notices follow that context. Preview does not write. */
export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, CABINET_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Cabinet notice context is not available.");
  if (auth.session.preview) return apiSuccess({ saved: false, preview: true });
  const body = (await request.json().catch(() => null)) as { cabinet?: unknown } | null;
  const cabinet = await setActiveCabinet(auth.session.user.user_id, body?.cabinet);
  if (!cabinet) return apiError(400, "invalid_payload", "Укажите кабинет.");
  return apiSuccess({ saved: true, cabinet });
}
