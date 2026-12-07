import { NextRequest, NextResponse } from "next/server";

import { verifyAiGatewayKey } from "@/features/integrations/api-keys";
import { handleOperationsAgentAction, resolveOperationsAgentActor } from "@/lib/operations-agent";
import { handleMcpBody } from "@/lib/mcp/server";
import { allowMcpCall } from "@/lib/mcp/rate-limit";

/**
 * MCP connector for Claude and ChatGPT: https://<crm>/api/mcp/<key>.
 * The key is an owner-made «claude» or «chatgpt» integration key (Settings →
 * AI assistants). A wrong or revoked key looks like a missing page.
 */

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 512 * 1024;

type RouteContext = { params: Promise<{ token: string }> };

function notFound() {
  return new NextResponse(null, { status: 404 });
}

function keyFrom(request: NextRequest, token: string) {
  const bearer = request.headers.get("authorization")?.trim() ?? "";
  const fromHeader = /^bearer\s+(rpk_\S+)$/i.exec(bearer)?.[1];
  return fromHeader || token;
}

export async function POST(request: NextRequest, context: RouteContext) {
  const { token } = await context.params;
  let segment = "";
  try {
    segment = decodeURIComponent(token || "");
  } catch {
    return notFound();
  }
  const key = await verifyAiGatewayKey(keyFrom(request, segment));
  if (!key) return notFound();
  if (!allowMcpCall(key.integration)) {
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "Too many requests; slow down." } }, { status: 429 });
  }

  const rawBody = await request.text();
  if (rawBody.length > MAX_BODY_BYTES) {
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Request too large." } }, { status: 413 });
  }

  const answer = await handleMcpBody(rawBody, {
    integration: key.integration,
    allowWrites: key.allowWrites,
    run: async ({ action, args, idempotencyKey }) => {
      const actor = await resolveOperationsAgentActor();
      if (!actor) {
        return {
          ok: false,
          action,
          summary: "CRM service identity is missing; the owner must finish the gateway setup.",
          error: { code: "actor_not_configured", message: "CRM Operations Agent service identity is missing or inactive." },
        };
      }
      return handleOperationsAgentAction({
        action,
        args,
        idempotencyKey,
        requestId: null,
        initiator: `owner-via-${key.integration}`,
        actor,
      });
    },
  });

  if (answer === null) return new NextResponse(null, { status: 202 });
  return NextResponse.json(answer);
}

/** Stateless server: no server-to-client stream. */
export function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}

export function DELETE() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}
