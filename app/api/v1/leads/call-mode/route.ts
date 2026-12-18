import { NextRequest } from "next/server";

import { MANAGER_ROLES } from "@/features/sales/api";
import { leadCallMode } from "@/features/zadarma/lead-calls";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

/** How «Позвонить» goes for the signed-in user: through Zadarma (callback) or from the device (tel:). */
export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, MANAGER_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "CRM access is required.");
  return apiSuccess(await leadCallMode(auth.session));
}
