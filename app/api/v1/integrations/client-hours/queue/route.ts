import { NextRequest } from "next/server";

import { cancelClientMessage, listClientMessageQueue } from "@/features/client-hours/queue";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

// Owner, 2026-12-17: messages to clients written outside client hours wait for 8:00.
// Owner and managers see what waits (and what failed) and can take a message back before it goes.
const ROLES = [ROLE_CODES.OWNER, ROLE_CODES.MANAGER] as const;

export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Queue access denied.");
  const orderId = request.nextUrl.searchParams.get("order_id")?.trim() || null;
  return apiSuccess({ messages: await listClientMessageQueue({ orderId }) });
}

export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Queue access denied.");
  const body = (await request.json().catch(() => null)) as { action?: string; id?: string } | null;
  if (body?.action !== "cancel" || typeof body.id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.id)) {
    return apiError(400, "invalid_payload", "action \"cancel\" and the message id are required.");
  }
  const cancelled = await cancelClientMessage(body.id);
  if (!cancelled) return apiError(409, "not_waiting", "This message is no longer waiting: it was sent or cancelled.");
  return apiSuccess({ cancelled: true });
}
