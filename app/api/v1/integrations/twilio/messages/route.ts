import { NextRequest } from "next/server";

import { holdForClientHours, listScheduledChatMessages } from "@/features/client-hours/queue";
import { MANAGER_ROLES } from "@/features/sales/api";
import {
  isMeasurerMessageScoped,
  loadMeasurerMessageScope,
  loadTwilioMessageForScope,
  measurerMaySendTo,
  measurerMessageQuery,
  messageVisibleToMeasurer,
} from "@/features/twilio/measurer-message-scope";
import { listSmsMessages, sendSms, sendWhatsApp, websiteServiceSmsBlocked } from "@/features/twilio/service";
import { hasAnyRole } from "@/lib/auth/rbac";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

function viewerIds(session: { user: { legacy_user_ids?: string[] | null } }) {
  return Array.isArray(session.user.legacy_user_ids) ? session.user.legacy_user_ids : [];
}

export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request);
  if (!auth.ok) return apiError(401, "unauthorized", "Authentication is required.");
  // Texts that wait for client hours are not in Twilio yet: the dialog shows them as «not sent yet».
  const office = hasAnyRole(auth.session.roles, MANAGER_ROLES);
  const measurerScope = isMeasurerMessageScoped(auth.session.roles)
    ? await loadMeasurerMessageScope({ roles: auth.session.roles, legacyUserIds: viewerIds(auth.session) })
    : null;
  const params = request.nextUrl.searchParams;
  const orderId = params.get("orderId")?.trim() || params.get("order_id")?.trim() || "";
  const clientId = params.get("clientId")?.trim() || params.get("client_id")?.trim() || "";
  const messageId = (params.get("id") || params.get("sid") || "").trim().replace(/^msg_/, "");

  if (measurerScope) {
    if (orderId && !measurerScope.orderIds.has(orderId)) {
      return apiError(403, "forbidden", "This conversation is not assigned to you.");
    }
    if (clientId && !measurerScope.clientIds.has(clientId)) {
      return apiError(403, "forbidden", "This conversation is not assigned to you.");
    }
    if (messageId) {
      const row = await loadTwilioMessageForScope(messageId);
      if (!row || !messageVisibleToMeasurer(row, measurerScope)) {
        return apiError(403, "forbidden", "This conversation is not assigned to you.");
      }
    }
  }

  const query = measurerScope ? { OR: measurerMessageQuery(measurerScope) as never } : null;
  const [messages, scheduled] = await Promise.all([
    listSmsMessages(query),
    office ? listScheduledChatMessages() : [],
  ]);
  const visible = measurerScope
    ? messages.filter((message) => messageVisibleToMeasurer(message, measurerScope))
    : messages;
  const scoped = visible.filter((message) => {
    if (orderId && message.orderId !== orderId) return false;
    if (clientId && message.clientId !== clientId) return false;
    if (messageId && message.meta?.twilioSid !== messageId && message.id !== `msg_${messageId}`) return false;
    return true;
  });
  return apiSuccess({ messages: scoped, scheduled });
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
    const media = channel === "whatsapp" ? whatsappMedia(body.media) : [];
    if (isMeasurerMessageScoped(auth.session.roles) && body.audience !== "staff") {
      const scope = await loadMeasurerMessageScope({
        roles: auth.session.roles,
        legacyUserIds: viewerIds(auth.session),
      });
      if (!scope || !measurerMaySendTo({ orderId, clientId, to: body.to }, scope)) {
        return apiError(403, "forbidden", "This conversation is not assigned to you.");
      }
    }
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
      ...(channel === "whatsapp" ? { media } : {}),
    });
    return apiSuccess(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Twilio request failed.";
    return apiError(502, "twilio_send_failed", message);
  }
}

/** Files attached in the CRM: storage keys from /api/v1/files/upload-url. */
function whatsappMedia(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (item && typeof item === "object" ? (item as Record<string, unknown>) : null))
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item.key === "string"))
    .map((item) => ({ key: String(item.key), contentType: String(item.contentType || "application/octet-stream") }))
    .slice(0, 10);
}
