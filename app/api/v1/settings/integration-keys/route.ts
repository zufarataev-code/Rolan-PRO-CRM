import { NextRequest } from "next/server";

import { createIntegrationKey, integrationKeySummary, isAiGatewayIntegration, isIntegrationName, revokeIntegrationKeys, setAiGatewayWrites } from "@/features/integrations/api-keys";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { resolveOperationsAgentActor } from "@/lib/operations-agent";

/** Owner only: whether a key is active (never the key itself). */
export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER]);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Integration keys are the owner's.");
  if ("viaApiKey" in auth.session && auth.session.viaApiKey) return apiError(403, "forbidden", "An API key cannot manage keys.");
  const integration = request.nextUrl.searchParams.get("integration") ?? "google_ads";
  if (!isIntegrationName(integration)) return apiError(400, "unknown_integration", "Unknown integration.");
  const summary = await integrationKeySummary(integration);
  // The connector acts as the CRM service user; tell the owner when it is missing.
  if (isAiGatewayIntegration(integration)) return apiSuccess({ ...summary, service_actor_ready: Boolean(await resolveOperationsAgentActor()) });
  return apiSuccess(summary);
}

/** Owner only: a new key (shown once); the previous one stops working. */
export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER]);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Integration keys are the owner's.");
  if ("viaApiKey" in auth.session && auth.session.viaApiKey) return apiError(403, "forbidden", "An API key cannot manage keys.");
  const body = (await request.json().catch(() => null)) as { integration?: unknown; allow_writes?: unknown } | null;
  const integration = body?.integration ?? "google_ads";
  if (!isIntegrationName(integration)) return apiError(400, "unknown_integration", "Unknown integration.");
  return apiSuccess(await createIntegrationKey(integration, auth.session.user.user_id, { allowWrites: body?.allow_writes === true }));
}

/** Owner only: let an AI gateway key (claude / chatgpt) write into the CRM, or read only. */
export async function PATCH(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER]);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Integration keys are the owner's.");
  if ("viaApiKey" in auth.session && auth.session.viaApiKey) return apiError(403, "forbidden", "An API key cannot manage keys.");
  const body = (await request.json().catch(() => null)) as { integration?: unknown; allow_writes?: unknown } | null;
  if (!isAiGatewayIntegration(body?.integration)) return apiError(400, "unknown_integration", "Only an AI gateway key has a write switch.");
  if (typeof body?.allow_writes !== "boolean") return apiError(400, "invalid_payload", "allow_writes must be true or false.");
  return apiSuccess(await setAiGatewayWrites(body.integration, body.allow_writes));
}

/** Owner only: switch the key off. */
export async function DELETE(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER]);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Integration keys are the owner's.");
  if ("viaApiKey" in auth.session && auth.session.viaApiKey) return apiError(403, "forbidden", "An API key cannot manage keys.");
  const integration = request.nextUrl.searchParams.get("integration") ?? "google_ads";
  if (!isIntegrationName(integration)) return apiError(400, "unknown_integration", "Unknown integration.");
  return apiSuccess(await revokeIntegrationKeys(integration));
}
