import { metaChallenge, signedMetaBody } from "@/features/integrations/meta-webhook";
import { whatsappMessages } from "@/features/integrations/whatsapp-cloud";
import { receiveWhatsApp } from "@/features/sales/whatsapp-bot";

export const runtime = "nodejs";

export function GET(request: Request) {
  return metaChallenge(request, process.env.WHATSAPP_CLOUD_VERIFY_TOKEN?.trim());
}

export async function POST(request: Request) {
  const secret = process.env.WHATSAPP_CLOUD_APP_SECRET?.trim();
  const waba = process.env.WHATSAPP_CLOUD_ACCOUNT_ID?.trim();
  const phone = process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID?.trim();
  if (!secret || !process.env.WHATSAPP_CLOUD_VERIFY_TOKEN?.trim() || !waba || !phone || !/^\d{1,32}$/.test(waba) || !/^\d{1,32}$/.test(phone)) {
    return new Response(null, { status: 503 });
  }
  const body = await signedMetaBody(request, secret, 3 * 1024 * 1024);
  if (body instanceof Response) return body;
  const messages = whatsappMessages(body.input, waba, phone);
  if (!messages) return new Response(null, { status: 400 });
  try {
    for (const message of messages) await receiveWhatsApp(message);
    return Response.json({ ok: true });
  } catch {
    // Meta retries the entire batch. Committed message IDs are safe to replay.
    console.error("whatsapp_cloud_ingest_failed");
    return new Response(null, { status: 503 });
  }
}
