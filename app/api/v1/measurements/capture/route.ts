import { NextRequest } from "next/server";

import { measurementCaptureEnabled } from "@/features/measurements/draft";
import { AnthropicRequestError, requestAnthropicMessage } from "@/lib/anthropic/client";
import { parseWindowPhotoRequest } from "@/lib/anthropic/window-photo";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { apiError, apiSuccess } from "@/lib/http/api-response";

const ROLES = [ROLE_CODES.OWNER, ROLE_CODES.MANAGER, ROLE_CODES.CONSULTANT] as const;

const PROMPT = `Прочитай размеры окон с фото замера или рукописной записки. Ничего не выдумывай.
Верни только строки вида:
Комната
Название окна 36 x 60 1 шт
Размеры в дюймах. Окно без ширины и высоты не включай.`;

export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Доступ запрещён.");
  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true } });
  const payload = workspace?.payload && typeof workspace.payload === "object" && !Array.isArray(workspace.payload)
    ? workspace.payload as Record<string, unknown>
    : null;
  if (!measurementCaptureEnabled(payload?.settings)) {
    return apiError(403, "capture_off", "Замер голосом и фото выключен.");
  }
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim() ?? "";
  if (!apiKey.startsWith("sk-ant-")) return apiError(503, "ai_not_configured", "AI на сервере не настроен.");
  try {
    const photo = parseWindowPhotoRequest(await request.json());
    const text = await requestAnthropicMessage(apiKey, {
      model: "claude-sonnet-4-6",
      max_tokens: 1200,
      messages: [{
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: photo.mediaType, data: photo.image } },
          { type: "text", text: PROMPT },
        ],
      }],
    });
    return apiSuccess({ text });
  } catch (error) {
    if (error instanceof AnthropicRequestError) return apiError(error.status, error.code, error.message);
    if (error instanceof SyntaxError) return apiError(400, "invalid_json", "Нужен JSON.");
    return apiError(502, "ai_unavailable", "AI сейчас недоступен.");
  }
}
