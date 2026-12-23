import { handleLeadSmsReply } from "@/features/sales/lead-first-touch";
import { messagingReferral } from "@/features/integrations/messaging-referral";
import { handleInboundWhatsApp, receiveWhatsApp } from "@/features/sales/whatsapp-bot";
import { detectTwilioChannel, getTwilioConfig, recordIncomingSms, validateTwilioWebhook } from "@/features/twilio/service";

export async function POST(request: Request) {
  const form = await request.formData();
  const params = Object.fromEntries(Array.from(form.entries()).map(([key, value]) => [key, String(value)]));
  if (!validateTwilioWebhook(request, params)) return new Response("Invalid signature", { status: 403 });
  const { sent_at: receivedAt } = await recordIncomingSms(params);
  const messageSid = params.MessageSid || params.SmsSid || "";
  if (detectTwilioChannel(params.From) === "whatsapp") {
    const { accountSid, whatsappFrom } = getTwilioConfig();
    const scoped = accountSid && params.AccountSid === accountSid && whatsappFrom && params.To === "whatsapp:" + whatsappFrom;
    const received = await receiveWhatsApp({
      provider: "twilio_whatsapp",
      referral: scoped ? messagingReferral("twilio_whatsapp", params.ReferralSourceType, params.ReferralSourceId, receivedAt) : null,
      from: params.From || "",
      body: params.Body || "",
      messageSid,
      profileName: params.ProfileName || null,
      numMedia: Number(params.NumMedia ?? 0),
    });
    if (received) void handleInboundWhatsApp(received, messageSid);
  } else {
    await handleLeadSmsReply({ from: params.From || "", body: params.Body || "", messageSid });
  }
  return new Response("<?xml version=\"1.0\" encoding=\"UTF-8\"?><Response></Response>", {
    headers: { "Content-Type": "text/xml; charset=utf-8" },
  });
}
