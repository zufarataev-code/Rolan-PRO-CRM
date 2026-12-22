import { NextRequest, NextResponse } from "next/server";

import { exchangeAiCode, refreshAiToken } from "@/features/ai-assistant/oauth";
import { allowMcpCall } from "@/lib/mcp/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (!allowMcpCall("oauth-token")) return NextResponse.json({ error: "slow_down" }, { status: 429 });
  const form = await request.formData().catch(() => null);
  const grant = String(form?.get("grant_type") || "");
  const clientId = String(form?.get("client_id") || "");
  if (grant === "authorization_code") {
    const issued = await exchangeAiCode({
      code: String(form?.get("code") || ""),
      verifier: String(form?.get("code_verifier") || ""),
      clientId,
      redirectUri: String(form?.get("redirect_uri") || ""),
    });
    if (!issued) return NextResponse.json({ error: "invalid_grant" }, { status: 400 });
    return NextResponse.json(issued);
  }
  if (grant === "refresh_token") {
    const issued = await refreshAiToken(String(form?.get("refresh_token") || ""), clientId);
    if (!issued) return NextResponse.json({ error: "invalid_grant" }, { status: 400 });
    return NextResponse.json(issued);
  }
  return NextResponse.json({ error: "unsupported_grant_type" }, { status: 400 });
}
