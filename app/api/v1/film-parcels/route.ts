import { NextRequest } from "next/server";

import { addParcel, ownerParcels, ParcelError, setClientLetter } from "@/features/film-parcels/service";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

/** Owner, 2026-12-28: where the film comes from is his alone. In «view as employee» this answers nobody. */
const OWNER = [ROLE_CODES.OWNER] as const;

async function owner(request: NextRequest) {
  const auth = await requireRequestSession(request, OWNER);
  if (!auth.ok) return { error: apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Посылки видит только владелец.") };
  if (auth.session.preview) return { error: apiError(403, "forbidden", "Посылки видит только владелец.") };
  return { error: null };
}

export async function GET(request: NextRequest) {
  const { error } = await owner(request);
  return error ?? apiSuccess(await ownerParcels());
}

export async function POST(request: NextRequest) {
  const { error } = await owner(request);
  if (error) return error;
  const body = (await request.json().catch(() => null)) as { tracking?: unknown; projects?: unknown; stock?: unknown } | null;
  try {
    await addParcel(body ?? {});
    return apiSuccess(await ownerParcels());
  } catch (failure) {
    if (failure instanceof ParcelError) return apiError(400, "invalid_payload", failure.message);
    throw failure;
  }
}

/** The switch of the automatic apology to a client. */
export async function PATCH(request: NextRequest) {
  const { error } = await owner(request);
  if (error) return error;
  const body = (await request.json().catch(() => null)) as { client_letter?: unknown } | null;
  if (typeof body?.client_letter !== "boolean") return apiError(400, "invalid_payload", "Не понятно, включить или выключить.");
  await setClientLetter(body.client_letter);
  return apiSuccess(await ownerParcels());
}
