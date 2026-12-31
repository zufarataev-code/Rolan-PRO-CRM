import type { NextRequest } from "next/server";

import { ROLE_CODES, type RoleCode } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError } from "@/lib/http/api-response";

import { OnboardingError } from "./service";

/**
 * The signed-in person themself. A key, or the owner looking through an employee's
 * cabinet, can read but never answers the exam, gives or signs a contract.
 */
export async function onboardingSession(request: NextRequest, roles: readonly RoleCode[]) {
  const auth = await requireRequestSession(request, roles);
  if (!auth.ok) {
    const preview = auth.session?.preview;
    return { ok: false as const, response: apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, preview ? "В просмотре чужого кабинета это сделать нельзя." : "Войдите в CRM под своим именем.") };
  }
  const writes = !["GET", "HEAD"].includes(request.method.toUpperCase());
  if (writes && (auth.session.preview || ("viaApiKey" in auth.session && auth.session.viaApiKey))) {
    return { ok: false as const, response: apiError(403, "forbidden", "Это делает только сам человек под своим входом.") };
  }
  return { ok: true as const, session: auth.session };
}

export const isOwner = (roles: readonly string[]) => roles.includes(ROLE_CODES.OWNER);

export function onboardingFailure(error: unknown) {
  if (error instanceof OnboardingError) return apiError(error.status, "onboarding", error.message);
  console.error("installer onboarding failed", error);
  return apiError(500, "server_error", "Не получилось. Попробуйте ещё раз.");
}
