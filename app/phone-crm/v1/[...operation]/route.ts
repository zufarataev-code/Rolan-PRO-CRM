import { NextRequest, NextResponse } from "next/server";

import { integrationKeyFromHeaders, pinIntegrationKeyOrganization, verifyIntegrationKey } from "@/features/integrations/api-keys";
import { readRequest } from "@/features/pwi-phone/core";
import { answerPwiPhone, BadCursor } from "@/features/pwi-phone/service";

export const dynamic = "force-dynamic";

/**
 * PWI Phone's published CRM API. Only the pwi_phone key opens it, and that key opens nothing else. Errors carry
 * a code only: no names, numbers or database messages leave or reach the log.
 */
type RouteContext = { params: Promise<{ operation: string[] }> };

const MAX_BODY = 16 * 1024;
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function handle(request: NextRequest, context: RouteContext, method: "GET" | "POST") {
  try {
    const key = integrationKeyFromHeaders(request.headers);
    if (!key || !(await verifyIntegrationKey("pwi_phone", key))) return reply({ error: "unauthorized" }, 401);
    const operation = (await context.params).operation.join("/");

    if (method === "GET") {
      if (operation !== "capabilities") return reply({ error: "not_found" }, 404);
      if (request.nextUrl.search) return reply({ error: "invalid_request" }, 400);
      return reply({
        protocolVersion: "v1",
        provider: "rolanpro-crm",
        // Never change the id: PWI Phone treats another id as another CRM and forgets its links.
        workspace: { id: "rolanpro", name: "Rolan PRO" },
        capabilities: { contacts: true, dncPolicy: true, callLogging: true, messageLogging: false, estimates: false },
      });
    }

    const raw = await request.text();
    if (raw.length > MAX_BODY) return reply({ error: "too_large" }, 413);
    let body: unknown = null;
    try { body = JSON.parse(raw); } catch { /* answered as an invalid request below */ }
    const parsed = readRequest(operation, body);
    if (!parsed) return reply({ error: "invalid_request" }, 400);
    if (!(await pinIntegrationKeyOrganization(key, parsed.organizationId))) return reply({ error: "forbidden" }, 403);
    const answer = await answerPwiPhone(operation, parsed.input);
    return answer ? reply(answer) : reply({ error: "not_found" }, 404);
  } catch (error) {
    if (error instanceof BadCursor) return reply({ error: "invalid_cursor" }, 400);
    console.error("[pwi-phone] request failed", error instanceof Error ? error.name : "unknown");
    return reply({ error: "unavailable" }, 503);
  }
}

export const GET = (request: NextRequest, context: RouteContext) => handle(request, context, "GET");
export const POST = (request: NextRequest, context: RouteContext) => handle(request, context, "POST");
