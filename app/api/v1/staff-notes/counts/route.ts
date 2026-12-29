import { NextRequest } from "next/server";

import { countLeadNotes } from "@/features/staff-notes/lead-notes";
import { MANAGER_ROLES } from "@/features/sales/api";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

/** Notes counts for the lead list. Project counts come from the order timeline on the board. */
export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, MANAGER_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Счётчик заметок недоступен.");
  const ids = (request.nextUrl.searchParams.get("leads") || "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => /^[0-9a-f-]{36}$/i.test(id))
    .slice(0, 200);
  return apiSuccess({ counts: await countLeadNotes(ids) });
}
