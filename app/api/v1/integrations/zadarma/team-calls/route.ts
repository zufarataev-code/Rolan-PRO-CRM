import { NextRequest } from "next/server";

import { teamCallExtension, teamCallRange } from "@/features/zadarma/team-calls-core";
import { listTeamCalls } from "@/features/zadarma/team-calls";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

// «Звонки команды» show the owner how every employee talks to clients, so only the owner reads them.
const OWNER_ONLY = [ROLE_CODES.OWNER] as const;

export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, OWNER_ONLY);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Only the owner reads the team's calls.");
  const params = request.nextUrl.searchParams;
  return apiSuccess(await listTeamCalls({ ...teamCallRange(params.get("from"), params.get("to")), extension: teamCallExtension(params.get("extension")) }));
}
