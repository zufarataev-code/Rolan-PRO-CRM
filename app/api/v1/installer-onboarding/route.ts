import type { NextRequest } from "next/server";

import { isOwner, onboardingFailure, onboardingSession } from "@/features/installer-onboarding/http";
import { getOwnOnboarding, markLessonRead, startExam, submitExam } from "@/features/installer-onboarding/service";
import { ROLE_CODES } from "@/lib/auth/constants";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The installer's own course, exam and contract. */
export async function GET(request: NextRequest) {
  const auth = await onboardingSession(request, [ROLE_CODES.INSTALLER]);
  if (!auth.ok) return auth.response;
  // The owner's own installer card has no course and no contract with himself.
  if (isOwner(auth.session.roles)) return apiSuccess(null);
  try {
    return apiSuccess({ ...(await getOwnOnboarding(auth.session.user.user_id)), preview: Boolean(auth.session.preview) });
  } catch (error) {
    return onboardingFailure(error);
  }
}

export async function POST(request: NextRequest) {
  const auth = await onboardingSession(request, [ROLE_CODES.INSTALLER]);
  if (!auth.ok) return auth.response;
  const userId = auth.session.user.user_id;
  const input = (await request.json().catch(() => null)) as { action?: unknown; lessonId?: unknown; answers?: unknown } | null;
  try {
    let result = null;
    if (input?.action === "lesson") await markLessonRead(userId, input.lessonId);
    else if (input?.action === "exam-start") await startExam(userId);
    else if (input?.action === "exam-submit") result = await submitExam(userId, input.answers);
    else return apiError(400, "invalid_input", "Неизвестное действие.");
    return apiSuccess({ state: await getOwnOnboarding(userId), result });
  } catch (error) {
    return onboardingFailure(error);
  }
}
