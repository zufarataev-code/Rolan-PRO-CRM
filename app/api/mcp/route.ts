import { NextRequest, NextResponse } from "next/server";

import { aiAssistantEnabled, verifyAiBearer } from "@/features/ai-assistant/oauth";
import { handleOperationsAgentAction, resolveOperationsAgentActor } from "@/lib/operations-agent";
import { prisma } from "@/lib/db";
import { handleMcpBody } from "@/lib/mcp/server";
import { allowMcpCall } from "@/lib/mcp/rate-limit";

/** Stable MCP URL for ChatGPT, Claude, and bearer clients. Off until the owner turns it on. */

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 512 * 1024;

function unauthorized() {
  return NextResponse.json(
    { error: "invalid_token" },
    { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="rolanpro-crm", resource_metadata="/.well-known/oauth-protected-resource"' } },
  );
}

export async function POST(request: NextRequest) {
  if (!(await aiAssistantEnabled())) {
    return NextResponse.json({ error: "ai_assistant_off" }, { status: 503 });
  }
  const header = request.headers.get("authorization")?.trim() ?? "";
  const token = /^bearer\s+(\S+)$/i.exec(header)?.[1] ?? "";
  const client = await verifyAiBearer(token);
  if (!client) return unauthorized();
  if (!allowMcpCall(client.clientId)) {
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "Too many requests; slow down." } }, { status: 429 });
  }
  const rawBody = await request.text();
  if (rawBody.length > MAX_BODY_BYTES) {
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Request too large." } }, { status: 413 });
  }
  const allowWrites = client.scopes.includes("crm.write");
  const answer = await handleMcpBody(rawBody, {
    integration: client.clientName,
    allowWrites,
    run: async ({ action, args, idempotencyKey }) => {
      const actor = await resolveOperationsAgentActor();
      if (!actor) {
        return { ok: false, action, summary: "CRM service identity is missing.", error: { code: "actor_not_configured", message: "CRM Operations Agent service identity is missing or inactive." } };
      }
      const result = await handleOperationsAgentAction({
        action,
        args,
        idempotencyKey,
        requestId: null,
        initiator: "owner-via-ai",
        actor,
      });
      if (allowWrites && result.ok) {
        await prisma.activityLog.create({
          data: {
            actor_user_id: client.ownerUserId,
            entity_type: "ai_assistant",
            action_key: "ai_assistant.write",
            message: `AI-ассистент (от имени владельца): ${client.clientName} · ${action}`,
            metadata: { client: client.clientName, client_id: client.clientId, action },
          },
        }).catch(() => null);
      }
      return result;
    },
  });
  if (answer === null) return new NextResponse(null, { status: 202 });
  return NextResponse.json(answer);
}

export function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}
