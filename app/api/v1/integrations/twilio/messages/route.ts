import { NextRequest } from "next/server";

import { holdForClientHours, listScheduledChatMessages } from "@/features/client-hours/queue";
import { MANAGER_ROLES } from "@/features/sales/api";
import { CLIENT_MESSAGE_READER_ROLES } from "@/features/twilio/access";
import { listSmsMessages, sendSms, sendWhatsApp, sentWithClientRef, websiteServiceSmsBlocked } from "@/features/twilio/service";
import { hasAnyRole } from "@/lib/auth/rbac";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

// Reading the history: owner, managers, measurer (see src/features/twilio/access.ts).
export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, CLIENT_MESSAGE_READER_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Client message history access denied.");
  // Texts that wait for client hours are not in Twilio yet: the dialog shows them as «not sent yet».
  const office = hasAnyRole(auth.session.roles, MANAGER_ROLES);
  const [messages, scheduled] = await Promise.all([listSmsMessages(), office ? listScheduledChatMessages() : []]);
  if (office) return apiSuccess({ messages, scheduled });
  // A measurer reads only the conversations of their own assigned visits, never a new lead with no project.
  const { readWorkspaceShared } = await import("@/features/legacy-crm/workspace-read");
  const workspace = await readWorkspaceShared();
  const payload = workspace?.payload && typeof workspace.payload === "object" && !Array.isArray(workspace.payload) ? (workspace.payload as { orders?: Array<{ id?: string; clientId?: string; measurerId?: string }> }) : null;
  const legacyIds = new Set(auth.session.user.legacy_user_ids ?? []);
  const ownOrders = new Set((payload?.orders ?? []).filter((order) => order.measurerId && legacyIds.has(order.measurerId)).map((order) => String(order.id)));
  const ownClients = new Set((payload?.orders ?? []).filter((order) => order.measurerId && legacyIds.has(order.measurerId)).map((order) => String(order.clientId || "")).filter(Boolean));
  const visible = messages.filter((message) => (message.orderId && ownOrders.has(message.orderId)) || (message.clientId && ownClients.has(message.clientId)));
  return apiSuccess({ messages: visible, scheduled: [] });
}

export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request);
  if (!auth.ok) return apiError(401, "unauthorized", "Authentication is required.");
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.to !== "string" || typeof body.body !== "string") {
    return apiError(400, "invalid_payload", "Phone and message text are required.");
  }
  try {
    const channel = body.channel === "whatsapp" ? "whatsapp" : "sms";
    const orderId = typeof body.orderId === "string" ? body.orderId : null;
    const clientId = typeof body.clientId === "string" ? body.clientId : null;
    const media = attachedMedia(body.media);
    const clientRef = typeof body.clientRef === "string" ? body.clientRef.slice(0, 200) : "";
    // Before the client-hours gate: a message that went at 17:59 must not be queued again at 18:01.
    const already = clientRef ? await sentWithClientRef(body.to, clientRef) : null;
    if (already) return apiSuccess(already);
    // A client who answered STOP gets no SMS and none is queued; the manager sees the reason at once.
    if (channel === "sms" && body.audience !== "staff" && await websiteServiceSmsBlocked(body.to)) {
      return apiError(409, "opted_out", "Клиент отписался от SMS (ответил STOP). Написать ему SMS нельзя, можно позвонить или отправить письмо.");
    }
    // Owner, 2026-12-17: a client gets texts only in client hours (8:00–18:00 LA). Outside them the
    // text waits in the queue and goes at the next 8:00. Team notices (audience "staff") are not held.
    const held = await holdForClientHours(
      {
        channel,
        to: body.to,
        body: body.body.trim(),
        kind: channel === "whatsapp" ? "manual_whatsapp" : "manual_sms",
        legacyOrderId: orderId,
        legacyClientId: clientId,
        actorUserId: auth.session.user.user_id,
        meta: media.length ? { media } : null,
      },
      { audience: body.audience === "staff" ? "staff" : "client" },
    );
    if (held) return apiSuccess({ ...held, to: body.to });
    const send = channel === "whatsapp" ? sendWhatsApp : sendSms;
    const result = await send({
      to: body.to,
      body: body.body,
      orderId,
      clientId,
      actorUserId: auth.session.user.user_id,
      media,
      ...(clientRef ? { rawPayload: { client_ref: clientRef } } : {}),
    });
    return apiSuccess(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Twilio request failed.";
    return apiError(502, "twilio_send_failed", message);
  }
}

/** Files attached in the CRM: storage keys from /api/v1/files/upload-url. */
function attachedMedia(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (item && typeof item === "object" ? (item as Record<string, unknown>) : null))
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item.key === "string"))
    .map((item) => ({ key: String(item.key), contentType: String(item.contentType || "application/octet-stream") }))
    .slice(0, 10);
}
