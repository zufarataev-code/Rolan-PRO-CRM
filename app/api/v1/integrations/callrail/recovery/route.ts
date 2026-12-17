import type { NextRequest } from "next/server";
import { callrailRecoveryReport } from "@/features/integrations/callrail-report";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER]);
  const response = auth.ok
    ? apiSuccess(await callrailRecoveryReport())
    : apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Owner access required.");
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
