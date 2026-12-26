import type { NextRequest } from "next/server";

import { answerInstaller } from "@/features/installer-assistant/answer";
import { cabinetPart, dayPart, ownWorkspace, readTeamWorkspace } from "@/features/installer-day/cabinet";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const asked = new Map<string, number[]>();
const HOUR_LIMIT = 40;

/** Гена for the installer. The person is always the signed-in one, and nothing but his own data is read for him. */
export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.INSTALLER]);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Доступ запрещён.");
  const userId = auth.session.user.user_id;
  const body = (await request.json().catch(() => null)) as { question?: unknown; history?: unknown } | null;
  const question = typeof body?.question === "string" ? body.question.trim().slice(0, 500) : "";
  if (!question) return apiError(400, "question_required", "Напиши вопрос.");

  const recent = (asked.get(userId) ?? []).filter((at) => Date.now() - at < 3_600_000);
  if (recent.length >= HOUR_LIMIT) return apiError(429, "too_many_questions", "Много вопросов подряд. Спроси через несколько минут.");
  asked.set(userId, [...recent, Date.now()]);

  const team = await readTeamWorkspace(Boolean(auth.session.preview));
  if (!team) return apiError(404, "workspace_not_initialized", "CRM ещё не готова.");
  try {
    const answer = await answerInstaller({
      question, history: body?.history,
      name: auth.session.user.full_name,
      colleagues: team.members.filter((member) => member.userId !== userId).map((member) => member.fullName.trim().split(/\s+/)[0]),
      load: async () => {
        const [day, cabinet] = await Promise.all([dayPart(userId), cabinetPart(ownWorkspace(team.payload, team.members, userId), userId, { range: "month" })]);
        return "error" in cabinet ? null : { day, cabinet };
      },
    });
    if (!answer) return apiError(409, "no_card", "К твоему входу не привязана карточка монтажника.");
    const response = apiSuccess({ answer });
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error) {
    console.error("[installer-assistant] answer failed", error);
    return apiError(500, "answer_failed", "Не получилось ответить. Спроси ещё раз.");
  }
}
