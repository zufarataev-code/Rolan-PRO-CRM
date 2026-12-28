import type { NextRequest, NextResponse } from "next/server";

import { ownEventCard, ownEventErrors, ownEventInput, ownEventInstant } from "@/features/crm-shell/own-events";
import { CRM_SHELL_ROLES } from "@/features/crm-shell/server";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Refused = { ok: false; response: NextResponse };

/** «Создать событие» without a project. Every read and write is limited to the signed-in person's own rows. */
async function readBody(request: NextRequest): Promise<Refused | { ok: true; userId: string; body: Record<string, unknown> }> {
  const auth = await requireRequestSession(request, CRM_SHELL_ROLES);
  if (!auth.ok) return { ok: false, response: apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "CRM access denied.") };
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return { ok: false, response: apiError(400, "bad_request", "Не удалось прочитать событие.") };
  return { ok: true, userId: auth.session.user.user_id, body };
}

function checked(body: Record<string, unknown>): Refused | { ok: true; data: { title: string; note: string; color: string; starts_at: Date } } {
  const input = ownEventInput(body);
  const fields = ownEventErrors(input);
  const startsAt = ownEventInstant(input.date, input.time);
  const first = Object.values(fields)[0];
  if (first || !startsAt) return { ok: false, response: apiError(422, "validation", first ?? "Проверьте дату и время.", { fields }) };
  return { ok: true, data: { title: input.title, note: input.note, color: input.color, starts_at: startsAt } };
}

export async function POST(request: NextRequest) {
  const read = await readBody(request);
  if (!read.ok) return read.response;
  const { userId, body } = read;
  const event = checked(body);
  if (!event.ok) return event.response;
  const row = await prisma.personalCalendarEvent.create({ data: { ...event.data, user_id: userId } });
  return apiSuccess({ event: ownEventCard(row) });
}

export async function PATCH(request: NextRequest) {
  const read = await readBody(request);
  if (!read.ok) return read.response;
  const { userId, body } = read;
  const id = String(body.id ?? "");
  if (!UUID.test(id)) return apiError(404, "not_found", "Событие не найдено.");
  const event = checked(body);
  if (!event.ok) return event.response;
  const { count } = await prisma.personalCalendarEvent.updateMany({ where: { event_id: id, user_id: userId }, data: event.data });
  if (!count) return apiError(404, "not_found", "Событие не найдено.");
  return apiSuccess({ event: ownEventCard({ event_id: id, ...event.data }) });
}

export async function DELETE(request: NextRequest) {
  const read = await readBody(request);
  if (!read.ok) return read.response;
  const { userId, body } = read;
  const id = String(body.id ?? "");
  if (!UUID.test(id)) return apiError(404, "not_found", "Событие не найдено.");
  await prisma.personalCalendarEvent.deleteMany({ where: { event_id: id, user_id: userId } });
  return apiSuccess({ id });
}
