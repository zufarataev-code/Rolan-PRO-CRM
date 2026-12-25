import { NextRequest } from "next/server";

import {
  isMeasurerAgentRole,
  loadMeasurerAgentScope,
  measurerAgentRefusal,
  measurerAgentScopedAnswer,
  measurerAgentSystemPrompt,
} from "@/features/ai-assistant/measurer-agent-scope";
import {
  AnthropicRequestError,
  parseAnthropicRequest,
  requestAnthropicMessage,
  resolveAnthropicModel,
} from "@/lib/anthropic/client";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

const AI_ROLES = [ROLE_CODES.OWNER, ROLE_CODES.MANAGER, ROLE_CODES.CONSULTANT] as const;

function serverConfig() {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim() ?? "";
  const model = resolveAnthropicModel(process.env.ANTHROPIC_DEFAULT_MODEL);
  return { apiKey, model, configured: apiKey.startsWith("sk-ant-") };
}

function legacyIds(session: { user: { legacy_user_ids?: string[] | null } }) {
  return Array.isArray(session.user.legacy_user_ids) ? session.user.legacy_user_ids : [];
}

export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, AI_ROLES);
  if (!auth.ok) {
    return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "AI assistant access is denied.");
  }

  const config = serverConfig();
  return apiSuccess({ configured: config.configured, model: config.model });
}

export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, AI_ROLES);
  if (!auth.ok) {
    return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "AI assistant access is denied.");
  }

  const config = serverConfig();
  const measurer = isMeasurerAgentRole(auth.session.roles);

  try {
    const rawBody = await request.json();
    const aiRequest = parseAnthropicRequest({
      ...(rawBody && typeof rawBody === "object" ? rawBody : {}),
      model:
        rawBody && typeof rawBody === "object" && "model" in rawBody
          ? (rawBody as Record<string, unknown>).model
          : config.model,
    });
    if (measurer) {
      const question = [...aiRequest.messages].reverse().find((message) => message.role === "user")?.content || "";
      const refusal = measurerAgentRefusal(question);
      if (refusal) return apiSuccess({ text: refusal, model: aiRequest.model });
      const scope = await loadMeasurerAgentScope(legacyIds(auth.session));
      // The browser must not supply the measurer's CRM context. The server builds it
      // from assigned measurements only, and drops any client-written system prompt.
      aiRequest.system = measurerAgentSystemPrompt(scope);
      if (!config.configured) {
        return apiSuccess({ text: measurerAgentScopedAnswer(question, scope), model: aiRequest.model });
      }
    }
    if (!config.configured) {
      return apiError(503, "ai_not_configured", "AI assistant is not configured on the CRM server.");
    }
    const text = await requestAnthropicMessage(config.apiKey, aiRequest);
    return apiSuccess({ text, model: aiRequest.model });
  } catch (error) {
    if (error instanceof AnthropicRequestError) {
      return apiError(error.status, error.code, error.message);
    }
    if (error instanceof SyntaxError) {
      return apiError(400, "invalid_json", "Request body must be valid JSON.");
    }
    return apiError(502, "ai_unavailable", "AI assistant is temporarily unavailable.");
  }
}
