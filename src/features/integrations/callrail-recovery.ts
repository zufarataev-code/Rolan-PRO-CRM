import type { Prisma } from "@prisma/client";

export const CALLBACK_ACTION = "integration.callrail.callback";
export const CALLBACK_WINDOW_MS = 30 * 86400_000;

// A device can answer a call. Only the sales team's explicit outcome confirms a conversation.
export function missedInquiry(value: Prisma.JsonValue | null) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const type = String(value.call_type).toLowerCase();
  if (value.spam !== false || value.ambiguous_contact !== false || value.direction === "outbound" ||
      !(value.answered === false || value.voicemail === true || ["abandoned", "missed", "voicemail", "unanswered"].includes(type))) return null;
  if (typeof value.call_key !== "string" || typeof value.started_at !== "string" ||
      typeof value.duration !== "number" || value.duration < 0) return null;
  const ended = Date.parse(value.started_at) + value.duration * 1000;
  if (!Number.isFinite(ended)) return null;
  return { callKey: value.call_key, ended, first: value.first_call, tracker: value.tracker_id };
}

export function afterMiss(miss: NonNullable<ReturnType<typeof missedInquiry>>, at: number) {
  return at >= miss.ended && at <= miss.ended + CALLBACK_WINDOW_MS;
}
