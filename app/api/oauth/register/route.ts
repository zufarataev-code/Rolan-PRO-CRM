import { NextRequest, NextResponse } from "next/server";

import { registerAiClient } from "@/features/ai-assistant/oauth";
import { allowMcpCall } from "@/lib/mcp/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (!allowMcpCall("oauth-register")) return NextResponse.json({ error: "slow_down" }, { status: 429 });
  const body = (await request.json().catch(() => null)) as { client_name?: unknown; redirect_uris?: unknown } | null;
  const redirectUris = Array.isArray(body?.redirect_uris) ? body.redirect_uris.filter((item): item is string => typeof item === "string") : [];
  const client = await registerAiClient({ clientName: typeof body?.client_name === "string" ? body.client_name : "AI client", redirectUris });
  if (!client) return NextResponse.json({ error: "invalid_redirect_uri" }, { status: 400 });
  return NextResponse.json({
    client_id: client.client_id,
    client_name: client.client_name,
    redirect_uris: client.redirect_uris,
    token_endpoint_auth_method: "none",
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
  }, { status: 201 });
}
