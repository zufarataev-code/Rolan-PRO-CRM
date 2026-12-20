import { NextRequest } from "next/server";

import { AnthropicRequestError, requestAnthropicMessage } from "@/lib/anthropic/client";
import {
  parseWindowPhotoAnswer,
  parseWindowPhotoRequest,
  windowPhotoAnthropicRequest,
} from "@/lib/anthropic/window-photo";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

// Owner, 2026-12-20: window type and glass from a photo for the measurer too.
// Only a photo goes in; the prompt and the model are fixed here.
const FIELD_ROLES = [ROLE_CODES.OWNER, ROLE_CODES.MANAGER, ROLE_CODES.CONSULTANT] as const;

export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, FIELD_ROLES);
  if (!auth.ok) {
    return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Window photo analysis access is denied.");
  }
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim() ?? "";
  if (!apiKey.startsWith("sk-ant-")) {
    return apiError(503, "ai_not_configured", "AI assistant is not configured on the CRM server.");
  }
  try {
    const photo = parseWindowPhotoRequest(await request.json());
    const text = await requestAnthropicMessage(apiKey, windowPhotoAnthropicRequest(photo));
    return apiSuccess({ result: parseWindowPhotoAnswer(text) });
  } catch (error) {
    if (error instanceof AnthropicRequestError) return apiError(error.status, error.code, error.message);
    if (error instanceof SyntaxError) return apiError(400, "invalid_json", "Request body must be valid JSON.");
    return apiError(502, "ai_unavailable", "AI assistant is temporarily unavailable.");
  }
}
