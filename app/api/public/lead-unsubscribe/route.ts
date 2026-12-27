import { NextRequest } from "next/server";

import { recordLeadEmailUnsubscribe } from "@/features/sales/lead-touch-chain";
import { verifyUnsubscribeToken } from "@/features/sales/lead-touch-chain-core";
import { getEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

// «Unsubscribe» at the foot of every email to a lead («15 касаний», Owner-approved 2026-12-23). The link is signed,
// not stored. Opening it only asks; the click on the button unsubscribes, so a mail scanner that opens links
// cannot unsubscribe a client by itself.

function page(title: string, body: string, status = 200) {
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${title} · RolanPRO</title>
<style>body{margin:0;font-family:-apple-system,Segoe UI,Roboto,sans-serif;background:#f4f7f6;color:#0f2a26;display:flex;min-height:100vh;align-items:center;justify-content:center}
main{background:#fff;border-radius:16px;padding:32px;max-width:420px;margin:16px;box-shadow:0 8px 30px rgba(0,40,36,.08)}
h1{font-size:20px;margin:0 0 12px;color:#00614f}p{line-height:1.5;margin:0 0 16px}
button{background:#00614f;color:#fff;border:0;border-radius:10px;padding:12px 20px;font-size:16px;cursor:pointer}</style></head>
<body><main><h1>${title}</h1>${body}</main></body></html>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

function tokenOf(request: NextRequest) {
  return request.nextUrl.searchParams.get("t") ?? "";
}

export async function GET(request: NextRequest) {
  const token = tokenOf(request);
  if (!verifyUnsubscribeToken(token, getEnv().authSecret)) return page("Link not valid", "<p>This unsubscribe link is broken. Reply to our email with “unsubscribe” and we will stop writing.</p>", 400);
  return page(
    "Unsubscribe from RolanPRO emails",
    `<p>Press the button and we will stop emailing you about your window film request.</p>
<form method="post" action="?t=${encodeURIComponent(token)}"><button type="submit">Unsubscribe</button></form>`,
  );
}

export async function POST(request: NextRequest) {
  const leadId = verifyUnsubscribeToken(tokenOf(request), getEnv().authSecret);
  if (!leadId) return page("Link not valid", "<p>This unsubscribe link is broken. Reply to our email with “unsubscribe” and we will stop writing.</p>", 400);
  await recordLeadEmailUnsubscribe(leadId);
  return page("You are unsubscribed", "<p>Sorry for the bother. We won’t email you again.<br>RolanPRO</p>");
}
