import type { NextRequest } from "next/server";

import { contactFillRateLimited, readContactFillForm, saveContactFillForm } from "@/features/crm-shell/contact-fill-server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

const GONE = "This link is not valid or has expired. Please ask us for a new one.";

function clientKey(request: NextRequest) {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

export async function GET(request: NextRequest, context: { params: Promise<{ token: string }> }) {
  if (contactFillRateLimited(clientKey(request))) return apiError(429, "rate_limited", "Please try again later.");
  const { token } = await context.params;
  const form = await readContactFillForm(token);
  if (!form) return apiError(404, "not_found", GONE);
  return apiSuccess(form);
}

export async function POST(request: NextRequest, context: { params: Promise<{ token: string }> }) {
  if (contactFillRateLimited(`post:${clientKey(request)}`)) return apiError(429, "rate_limited", "Please try again later.");
  const { token } = await context.params;
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const saved = await saveContactFillForm(token, body);
  if (saved.error === "gone") return apiError(404, "not_found", GONE);
  if (saved.error === "invalid") return apiError(400, "invalid_payload", saved.message || "Please check the form.");
  if (saved.error === "busy") return apiError(409, "busy", "Please try again.");
  return apiSuccess({ saved: true });
}
