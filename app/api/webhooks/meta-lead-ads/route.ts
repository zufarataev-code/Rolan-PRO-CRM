import { metaChallenge, signedMetaBody } from "@/features/integrations/meta-webhook";
import { NextResponse } from "next/server";
import { MetaLeadError, metaId, metaLeadNotifications } from "@/features/integrations/meta-lead-ads-core";
import { importMetaLead } from "@/features/integrations/meta-lead-ads";

export const runtime = "nodejs";
export async function GET(request: Request) {
  const token = process.env.META_LEAD_ADS_VERIFY_TOKEN?.trim();
  return metaChallenge(request, token);
}
export async function POST(request: Request) {
  const secret = process.env.META_LEAD_ADS_APP_SECRET?.trim();
  const token = process.env.META_LEAD_ADS_PAGE_ACCESS_TOKEN?.trim();
  const pageId = process.env.META_LEAD_ADS_PAGE_ID?.trim();
  const forms = process.env.META_LEAD_ADS_FORM_IDS?.split(",").map(value => value.trim()).filter(Boolean);
  if (!secret || !token || !pageId || !forms?.length) return NextResponse.json({ ok: false, error: "integration_not_configured" }, { status: 503 });
  const body = await signedMetaBody(request, secret);
  if (body instanceof Response) return body;
  const { input } = body;
  try {
    metaId(pageId); forms.forEach(metaId);
    const notifications = metaLeadNotifications(input, pageId, forms);
    // shortcut: synchronous reads; use a durable queue if batches exceed Meta's response window.
    for (const notification of notifications) await importMetaLead(notification, token, secret);
    // Acknowledge only after every scoped lead commits; Meta can retry partial batches safely.
    return NextResponse.json({ ok: true, received: notifications.length });
  } catch (cause) {
    console.error("meta_lead_ads_ingest_failed");
    return NextResponse.json({ ok: false, error: cause instanceof MetaLeadError ? cause.code : "lead_ingest_failed" }, { status: cause instanceof MetaLeadError ? cause.status : 503 });
  }
}
