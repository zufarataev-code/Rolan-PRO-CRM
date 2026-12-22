import { NextRequest } from "next/server";

import { aiAssistantEnabled, createStaticAiToken, listAiClients, normalizeScopes, revokeAiClient, setAiAssistantEnabled } from "@/features/ai-assistant/oauth";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

async function owner(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER]);
  if (!auth.ok) return { error: apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "AI assistant settings are the owner's.") };
  if ("viaApiKey" in auth.session && auth.session.viaApiKey) return { error: apiError(403, "forbidden", "An API key cannot manage assistant clients.") };
  return { userId: auth.session.user.user_id };
}

export async function GET(request: NextRequest) {
  const auth = await owner(request);
  if ("error" in auth) return auth.error;
  return apiSuccess({ enabled: await aiAssistantEnabled(), clients: await listAiClients() });
}

export async function PATCH(request: NextRequest) {
  const auth = await owner(request);
  if ("error" in auth) return auth.error;
  const body = (await request.json().catch(() => null)) as { enabled?: unknown } | null;
  if (typeof body?.enabled !== "boolean") return apiError(400, "invalid_payload", "enabled must be true or false.");
  await setAiAssistantEnabled(body.enabled, auth.userId);
  return apiSuccess({ enabled: body.enabled });
}

export async function POST(request: NextRequest) {
  const auth = await owner(request);
  if ("error" in auth) return auth.error;
  const body = (await request.json().catch(() => null)) as { client_name?: unknown; allow_writes?: unknown } | null;
  const created = await createStaticAiToken(typeof body?.client_name === "string" ? body.client_name : "Grok Bot", normalizeScopes(["crm.read", "crm.write"], body?.allow_writes === true), auth.userId);
  return apiSuccess(created);
}

export async function DELETE(request: NextRequest) {
  const auth = await owner(request);
  if ("error" in auth) return auth.error;
  const clientId = request.nextUrl.searchParams.get("client_id") || "";
  if (!clientId) return apiError(400, "invalid_payload", "client_id is required.");
  return apiSuccess({ revoked: await revokeAiClient(clientId) });
}
