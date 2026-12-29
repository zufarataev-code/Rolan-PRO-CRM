import { NextRequest } from "next/server";

import {
  linkMessengerLead,
  markMessengerThreadRead,
  MessengerInboxError,
  readMessengerThread,
  returnMessengerBot,
  sendMessengerReply,
} from "@/features/messenger/service";
import { MANAGER_ROLES } from "@/features/sales/api";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

type RouteContext = { params: Promise<{ contactId: string }> };

export const dynamic = "force-dynamic";

function failure(error: unknown) {
  if (error instanceof MessengerInboxError) return apiError(error.status, error.code, error.message);
  console.error("messenger thread", error);
  return apiError(500, "messenger_failed", "Переписка сейчас недоступна. Попробуйте ещё раз.");
}

export async function GET(request: NextRequest, context: RouteContext) {
  const auth = await requireRequestSession(request, MANAGER_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Messenger denied.");
  try {
    return apiSuccess(await readMessengerThread((await context.params).contactId, auth.session));
  } catch (error) {
    return failure(error);
  }
}

/** `send` an answer, mark the conversation `read`, give it back to the bot (`return_bot`), or tie it to a lead (`link_lead`). */
export async function POST(request: NextRequest, context: RouteContext) {
  const auth = await requireRequestSession(request, MANAGER_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Messenger denied.");
  const { contactId } = await context.params;
  const body = (await request.json().catch(() => null)) as { action?: unknown; text?: unknown; files?: unknown; lead_id?: unknown } | null;
  try {
    if (body?.action === "send") return apiSuccess(await sendMessengerReply(contactId, body, auth.session));
    if (body?.action === "read") return apiSuccess(await markMessengerThreadRead(contactId, auth.session));
    if (body?.action === "return_bot") return apiSuccess(await returnMessengerBot(contactId, auth.session));
    if (body?.action === "link_lead") return apiSuccess(await linkMessengerLead(contactId, body.lead_id, auth.session));
    return apiError(400, "unknown_action", "Unknown action.");
  } catch (error) {
    return failure(error);
  }
}
