import type { NextRequest } from "next/server";

import { onboardingFailure, onboardingSession } from "@/features/installer-onboarding/http";
import { getTeamOnboarding, offerContract, withdrawContract } from "@/features/installer-onboarding/service";
import { ROLE_CODES } from "@/lib/auth/constants";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Who is on which step. Contracts are the owner's, so only the owner reads this. */
export async function GET(request: NextRequest) {
  const auth = await onboardingSession(request, [ROLE_CODES.OWNER]);
  if (!auth.ok) return auth.response;
  try {
    return apiSuccess(await getTeamOnboarding());
  } catch (error) {
    return onboardingFailure(error);
  }
}

export async function POST(request: NextRequest) {
  const auth = await onboardingSession(request, [ROLE_CODES.OWNER]);
  if (!auth.ok) return auth.response;
  const input = (await request.json().catch(() => null)) ?? {};
  try {
    if (input.action === "offer") await offerContract(auth.session.user.user_id, input);
    else if (input.action === "withdraw") await withdrawContract(input.contractId);
    else return apiError(400, "invalid_input", "Неизвестное действие.");
    return apiSuccess(await getTeamOnboarding());
  } catch (error) {
    return onboardingFailure(error);
  }
}
