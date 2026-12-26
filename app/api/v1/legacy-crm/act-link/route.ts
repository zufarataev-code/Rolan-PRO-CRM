import { NextRequest } from "next/server";

import { actUrl } from "@/features/acts/act-token";
import { requireRequestSession } from "@/lib/auth/server";
import { ROLE_CODES } from "@/lib/auth/constants";
import { apiError, apiSuccess } from "@/lib/http/api-response";

/** The client's act link for a project (Owner, 2026-12-20): only the client signs the act. */
export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request);
  if (!auth.ok) return apiError(401, auth.reason, "Sign in required.");
  if (!auth.session.roles.some(role => role === ROLE_CODES.OWNER || role === ROLE_CODES.MANAGER)) {
    return apiError(403, "forbidden", "Only the owner or a manager sends the act to the client.");
  }
  const orderId = request.nextUrl.searchParams.get("order") || "";
  if (!/^[A-Za-z0-9_-]{2,80}$/.test(orderId)) return apiError(400, "invalid_order", "Unknown project.");
  return apiSuccess({ url: actUrl(orderId) });
}
