import { randomBytes } from "node:crypto";

import type { NextRequest } from "next/server";

import { buildingCards, normalizeBuilding, readBuildings } from "@/features/client-cabinet/buildings";
import { clientDisplayName } from "@/features/client-cabinet/model";
import type { Row } from "@/features/client-cabinet/types";
import { clientsOf, mutateWorkspace, payloadOf, readWorkspace } from "@/features/client-cabinet/workspace";
import { CRM_SHELL_ROLES } from "@/features/crm-shell/server";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, CRM_SHELL_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "CRM access denied.");
  const row = await readWorkspace();
  const payload = payloadOf(row?.payload);
  if (!payload) return apiError(404, "workspace_not_initialized", "CRM workspace is not initialized.");
  const owner = auth.session.roles.includes(ROLE_CODES.OWNER);
  const id = request.nextUrl.searchParams.get("id")?.trim() ?? "";
  const cards = buildingCards(payload, owner);
  const managers = clientsOf(payload)
    .filter((client) => String(client.accountType) === "b2b" || String(client.relationshipType) === "regular")
    .map((client) => ({ id: String(client.id), name: clientDisplayName(client) }));
  if (id) {
    const card = cards.find((item) => item.id === id);
    if (!card) return apiError(404, "not_found", "Объект не найден.");
    return apiSuccess({ building: card, managers, owner });
  }
  return apiSuccess({ buildings: cards, managers, owner });
}

export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, CRM_SHELL_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "CRM access denied.");
  const body = (await request.json().catch(() => null)) as Row | null;
  if (!body) return apiError(400, "invalid_payload", "Заполните карточку объекта.");
  const name = String(body.name ?? "").trim();
  if (!name) return apiError(400, "invalid_payload", "Укажите название объекта.");
  let savedId = String(body.id ?? "").trim();
  const result = await mutateWorkspace((payload) => {
    const buildings = readBuildings(payload);
    const now = new Date().toISOString();
    if (!savedId) savedId = `bld_${randomBytes(6).toString("hex")}`;
    const next = normalizeBuilding({ ...body, id: savedId, name, updatedAt: now, createdAt: body.createdAt || now }, now);
    const index = buildings.findIndex((item) => item.id === savedId);
    const list = index >= 0 ? buildings.map((item, i) => (i === index ? next : item)) : [...buildings, next];
    return { ...payload, servicedBuildings: list };
  }, auth.session.user.user_id);
  if (!result.ok) return apiError(result.error === "conflict" ? 409 : 400, result.error, "Не сохранилось.");
  return apiSuccess({ id: savedId });
}
