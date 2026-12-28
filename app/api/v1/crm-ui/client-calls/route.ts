import type { NextRequest } from "next/server";

import { visibleClients } from "@/features/pwi-phone/visible-cards";
import { listClientCalls } from "@/features/zadarma/lead-calls";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

/** Calls of one client for its card. The clients an employee may open are decided by the «Клиенты» list itself. */
export async function GET(request: NextRequest) {
  const { refused, cards } = await visibleClients(request);
  if (refused) return refused;
  const card = cards.find((item) => item.id === request.nextUrl.searchParams.get("id"));
  return card ? apiSuccess(await listClientCalls(card.id, card.phones)) : apiError(404, "not_found", "Клиент не найден.");
}
