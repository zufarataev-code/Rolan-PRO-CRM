import type { NextRequest } from "next/server";

import { doNotCallMarks, setDoNotCall } from "@/features/pwi-phone/service";
import { visibleClients, visibleLeads } from "@/features/pwi-phone/visible-cards";
import { MANAGER_ROLES } from "@/features/sales/api";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Which of the cards this employee sees are marked «Не звонить». */
export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, MANAGER_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Do Not Call denied.");
  if (request.nextUrl.searchParams.get("entity") === "lead") return apiSuccess({ marks: await doNotCallMarks(await visibleLeads(auth.session)) });
  const { refused, cards } = await visibleClients(request);
  return refused ?? apiSuccess({ marks: await doNotCallMarks(cards) });
}

/** Marks a card's numbers «Не звонить» or takes the mark off. */
export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, MANAGER_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Do Not Call denied.");
  const body = (await request.json().catch(() => null)) as { entity?: unknown; id?: unknown; on?: unknown; reason?: unknown } | null;
  const entity = body?.entity;
  const id = body?.id;
  if ((entity !== "client" && entity !== "lead") || typeof id !== "string" || typeof body?.on !== "boolean" || (entity === "lead" && !UUID.test(id))) {
    return apiError(400, "invalid_request", "Неверный запрос.");
  }
  const cards = entity === "lead" ? { refused: null, cards: await visibleLeads(auth.session, id) } : await visibleClients(request);
  if (cards.refused) return cards.refused;
  const card = cards.cards.find((item) => item.id === id);
  if (!card) return apiError(404, "not_found", "Карточка не найдена.");
  if (!card.phones.length) return apiError(400, "no_phone", "В карточке нет полного номера телефона.");
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 300) : "";
  await setDoNotCall({ phones: card.phones, on: body.on, reason, actorId: auth.session.user.user_id, entity, entityId: id });
  return apiSuccess({ marks: await doNotCallMarks([card]) });
}
