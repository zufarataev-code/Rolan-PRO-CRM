import type { NextRequest } from "next/server";

import { contractPage } from "@/features/installer-onboarding/contract";
import { isOwner, onboardingFailure, onboardingSession } from "@/features/installer-onboarding/http";
import { findContract, getOwnOnboarding, signContract } from "@/features/installer-onboarding/service";
import { ROLE_CODES } from "@/lib/auth/constants";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The copy of a contract as a page to read, print or save: `?id=`. */
export async function GET(request: NextRequest) {
  const auth = await onboardingSession(request, [ROLE_CODES.OWNER, ROLE_CODES.INSTALLER]);
  if (!auth.ok) return auth.response;
  try {
    const contract = await findContract(request.nextUrl.searchParams.get("id") ?? "", {
      userId: auth.session.user.user_id,
      owner: isOwner(auth.session.roles),
    });
    if (!contract) return apiError(404, "not_found", "Договор не найден.");
    const page = contractPage({
      title: contract.title,
      body: contract.body,
      bodyHash: contract.body_hash,
      companySigner: contract.company_signer,
      offeredAt: contract.offered_at,
      signedName: contract.signed_name,
      signedAt: contract.signed_at,
    });
    return new Response(page, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store" } });
  } catch (error) {
    return onboardingFailure(error);
  }
}

/** The installer signs: only in person, only the text that was on the screen. */
export async function POST(request: NextRequest) {
  const auth = await onboardingSession(request, [ROLE_CODES.INSTALLER]);
  if (!auth.ok) return auth.response;
  const input = (await request.json().catch(() => null)) ?? {};
  try {
    const userId = auth.session.user.user_id;
    await signContract(userId, { ...input, userAgent: request.headers.get("user-agent") });
    return apiSuccess({ state: await getOwnOnboarding(userId) });
  } catch (error) {
    return onboardingFailure(error);
  }
}
