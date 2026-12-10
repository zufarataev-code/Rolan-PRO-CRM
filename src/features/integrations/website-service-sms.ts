import type { Prisma } from "@prisma/client";
import { normalizePhoneE164, sha256Hex } from "@/features/google-ads/normalization";

export const SIGNED_WEBSITE_SOURCE = "rolanpro.com";
export const WEBSITE_SERVICE_SMS_VERSION = "service-sms-v1";
export const WEBSITE_SERVICE_SMS_TEXT = "Text me about my request. I agree to receive texts from Rolan Pro at the number I provided about my quote, appointments, and project updates. Some replies may be automated. Message frequency varies. Message and data rates may apply. Reply STOP to opt out or HELP for help.";

export function parseWebsiteServiceSms(value: unknown, contact: string | null, now = Date.now()) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { version, source_path, accepted_at, phone, text } = value as Record<string, unknown>;
  if (version !== WEBSITE_SERVICE_SMS_VERSION || text !== WEBSITE_SERVICE_SMS_TEXT) return null;
  if (typeof source_path !== "string" || source_path.length > 512 || !/^\/(?:[a-z0-9_-]+\/)*$/.test(source_path)) return null;
  if (typeof phone !== "string" || !/^\+1\d{10}$/.test(phone) || phone !== normalizePhoneE164(contact)) return null;
  if (typeof accepted_at !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|\+00:00)$/.test(accepted_at)) return null;
  const at = new Date(accepted_at);
  if (!Number.isFinite(at.getTime()) || at.getTime() > now || at.toISOString().slice(0, 19) !== accepted_at.slice(0, 19)) return null;
  return { phone, version, text, source_path, accepted_at: at };
}

type ReceiptReader = Pick<Prisma.TransactionClient, "serviceSmsAdExclusion">;

export function serviceSmsAdExclusion(phone: string) {
  return { google_phone_hash: sha256Hex(phone), meta_phone_hash: sha256Hex(phone.slice(1)) };
}


// Queued audience/CRM events may predate a receipt or refer to a converted client.
// Compare the actual outbound hashes immediately before uploading.
export async function servicePhoneHashes(db: ReceiptReader, provider: "google" | "meta", hashes: string[]) {
  if (!hashes.length) return new Set<string>();
  const column = provider === "google" ? "google_phone_hash" : "meta_phone_hash";
  const rows = await db.serviceSmsAdExclusion.findMany({
    where: { [column]: { in: hashes } },
    select: { google_phone_hash: true, meta_phone_hash: true },
  });
  return new Set(rows.map(row => row[column]));
}

export async function advertisingPhone(db: ReceiptReader, phone: string | null | undefined) {
  const normalized = normalizePhoneE164(phone);
  if (!normalized) return null;
  const hash = sha256Hex(normalized);
  return (await servicePhoneHashes(db, "google", [hash])).has(hash) ? null : phone;
}
