import { AnthropicRequestError, type AnthropicApiRequest } from "./client";

// Owner, 2026-12-20: the measurer gets the window type and glass from a photo in the measure window.
// The prompt lives on the server, so a field account can send a photo but not a free prompt.
export const WINDOW_PHOTO_MODEL = "claude-sonnet-4-6" as const;
const MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
const MAX_IMAGE_BASE64_CHARS = 7_000_000;

export const WINDOW_TYPES = [
  "single_hung", "double_hung", "casement_single", "casement_double", "casement_triple", "picture",
  "panoramic", "sliding_window", "french_window", "single_door", "double_door", "sliding_door",
  "french_door_single", "french_door_double", "panoramic_door", "transom", "unknown",
] as const;
export const GLASS_TYPES = [
  "Single pane", "Double pane / IGU", "Tempered glass", "Laminated glass", "Low-E glass",
  "Tinted glass", "Wired glass", "Unknown / verify on site",
] as const;

export const WINDOW_PHOTO_PROMPT = `Ты инженер по window film на рынке США. По фото окна или двери определи тип конструкции и стекла, если видно.
Верни строго JSON:
{
  "window_type": "${WINDOW_TYPES.join(" | ")}",
  "panel_count": число или null,
  "french_cols": число или null,
  "french_rows": число или null,
  "glass_type": "${GLASS_TYPES.join(" | ")}",
  "confidence": "high|medium|low",
  "notes": "коротко по-русски"
}`;

export type WindowPhotoResult = {
  window_type: (typeof WINDOW_TYPES)[number];
  panel_count: number | null;
  french_cols: number | null;
  french_rows: number | null;
  glass_type: string;
  confidence: "high" | "medium" | "low";
  notes: string;
};

export function parseWindowPhotoRequest(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new AnthropicRequestError("invalid_request", "Request body must be an object.");
  }
  const body = value as Record<string, unknown>;
  const mediaType = typeof body.mediaType === "string" ? body.mediaType : "";
  const image = typeof body.image === "string" ? body.image.trim() : "";
  if (!(MEDIA_TYPES as readonly string[]).includes(mediaType)) {
    throw new AnthropicRequestError("invalid_media_type", "Photo must be JPEG, PNG, WebP or GIF.");
  }
  if (!image || !/^[A-Za-z0-9+/]+=*$/.test(image)) {
    throw new AnthropicRequestError("invalid_image", "Photo is missing or not base64.");
  }
  if (image.length > MAX_IMAGE_BASE64_CHARS) {
    throw new AnthropicRequestError("image_too_large", "Photo is too large.", 413);
  }
  return { mediaType, image };
}

export function windowPhotoAnthropicRequest(photo: { mediaType: string; image: string }): AnthropicApiRequest {
  return {
    model: WINDOW_PHOTO_MODEL,
    max_tokens: 500,
    messages: [{
      role: "user",
      content: [
        { type: "image", source: { type: "base64", media_type: photo.mediaType, data: photo.image } },
        { type: "text", text: WINDOW_PHOTO_PROMPT },
      ],
    }],
  };
}

const count = (value: unknown, max: number) => {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, max) : null;
};

export function parseWindowPhotoAnswer(text: string): WindowPhotoResult {
  let raw: Record<string, unknown> | null = null;
  try {
    const parsed = JSON.parse(text.match(/\{[\s\S]+\}/)?.[0] ?? text);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) raw = parsed as Record<string, unknown>;
  } catch {
    raw = null;
  }
  if (!raw) throw new AnthropicRequestError("invalid_ai_answer", "AI answer was not JSON.", 502);
  const windowType = (WINDOW_TYPES as readonly string[]).includes(String(raw.window_type))
    ? (raw.window_type as WindowPhotoResult["window_type"])
    : "unknown";
  const glass = (GLASS_TYPES as readonly string[]).includes(String(raw.glass_type))
    ? String(raw.glass_type)
    : "Unknown / verify on site";
  const confidence = ["high", "medium", "low"].includes(String(raw.confidence))
    ? (raw.confidence as WindowPhotoResult["confidence"])
    : "low";
  return {
    window_type: windowType,
    panel_count: count(raw.panel_count, 6),
    french_cols: count(raw.french_cols, 8),
    french_rows: count(raw.french_rows, 8),
    glass_type: glass,
    confidence,
    notes: typeof raw.notes === "string" ? raw.notes.trim().slice(0, 400) : "",
  };
}
