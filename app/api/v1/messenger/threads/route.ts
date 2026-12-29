import { NextRequest } from "next/server";

import { listMessengerThreads, syncMessengerHistory } from "@/features/messenger/service";
import { MANAGER_ROLES } from "@/features/sales/api";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

/** Conversations of Messenger and Instagram for «Сообщения», newest first. */
export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, MANAGER_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Messenger denied.");
  // The page's history is read behind the screen: the next refresh shows what it brought.
  void syncMessengerHistory();
  return apiSuccess(await listMessengerThreads(auth.session));
}
