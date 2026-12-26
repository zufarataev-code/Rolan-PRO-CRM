import { NextRequest } from "next/server";

import { aftercareEmail, aftercarePdfUrl, aftercareSms, aftercareUrl, normalizeAftercareFilms } from "@/features/aftercare/memo";
import { requireRequestSession } from "@/lib/auth/server";
import { getEnv } from "@/lib/env";
import { apiError, apiSuccess } from "@/lib/http/api-response";

/**
 * The film care memo for a closed installation (Owner, 2026-12-19): the working CRM asks for the
 * text here and sends it through the usual client channels, so it waits for client hours like
 * every other client message. One text for the SMS, the email and the public page /care.
 */
export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request);
  if (!auth.ok) return apiError(401, auth.reason, "Sign in required.");
  const params = request.nextUrl.searchParams;
  const films = normalizeAftercareFilms(params.get("film"));
  const orderNo = (params.get("orderNo") || "").slice(0, 40) || null;
  const clientName = (params.get("client") || "").slice(0, 80) || null;
  const url = aftercareUrl(getEnv().appUrl, films);
  const pdfUrl = aftercarePdfUrl(getEnv().appUrl);
  const email = aftercareEmail({ films, clientName, orderNo, url, pdfUrl });
  return apiSuccess({ films, url, pdfUrl, sms: aftercareSms({ films, orderNo, url, pdfUrl }), subject: email.subject, email: email.body });
}
