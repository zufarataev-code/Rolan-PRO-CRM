import { NextRequest, NextResponse } from "next/server";

import { primaryGmailConnection } from "@/features/gmail/service";
import { verifyMailflareSignature } from "@/features/mail/mailflare-core";
import { activeMailflare, syncMailflare } from "@/features/mail/mailflare";

/**
 * Mailflare calls this when a letter arrives (event message.inbound). The body is signed with the
 * shared secret; it carries no letter text, so the CRM pulls the newest letters itself with its key.
 * Public path (no session) under /api/webhooks/, like Twilio and the other providers.
 */
export async function POST(request: NextRequest) {
  const mailflare = activeMailflare();
  if (!mailflare) return NextResponse.json({ ok: false, error: "not_configured" }, { status: 503 });
  const rawBody = await request.text();
  if (rawBody.length > 64_000) return NextResponse.json({ ok: false, error: "too_large" }, { status: 413 });
  if (!verifyMailflareSignature(rawBody, request.headers.get("x-email-platform-signature"), mailflare.webhookSecret)) {
    return NextResponse.json({ ok: false, error: "invalid_signature" }, { status: 401 });
  }
  const event = request.headers.get("x-email-platform-event");
  if (event !== "message.inbound" && event !== "message.outbound") return NextResponse.json({ ok: true, ignored: true });
  const connection = await primaryGmailConnection();
  if (!connection) return NextResponse.json({ ok: false, error: "no_mailbox" }, { status: 503 });
  try {
    const result = await syncMailflare(mailflare, connection, 20);
    return NextResponse.json({ ok: true, synced: result.synced });
  } catch {
    // A failed pull answers 502 so Mailflare retries the delivery; no letter content is logged.
    console.error("mailflare_webhook_sync_failed");
    return NextResponse.json({ ok: false, error: "sync_failed" }, { status: 502 });
  }
}
