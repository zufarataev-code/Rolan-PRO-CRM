import type { NextRequest } from "next/server";

import { LeadCardLinkError, readLeadCardForm, saveLeadCardForm } from "@/features/sales/lead-card-link";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

const GONE = "This link is not valid or has expired. Please ask us for a new one.";

/** The client's form from the SMS link. The signed token is the only key: it opens one lead, for 14 days. */
export async function GET(_request: NextRequest, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  const form = await readLeadCardForm(token);
  if (!form) return apiError(404, "not_found", GONE);
  return apiSuccess(form);
}

export async function POST(request: NextRequest, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  try {
    return apiSuccess(await saveLeadCardForm(token, body));
  } catch (error) {
    if (error instanceof LeadCardLinkError) return apiError(error.httpStatus, error.code, error.message);
    return apiError(500, "save_failed", "We could not save it. Please try again.");
  }
}
