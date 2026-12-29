import { addParcelByNumbers, ParcelError } from "@/features/film-parcels/service";

import { filmParcelSummary, parseFilmParcel, type HandedParcel } from "./film-parcel-core";

/** «Я тебе просто буду трекер давать, бот будет следить» (owner, 2026-12-28), said in a chat instead of the CRM's own screen. */
export async function addFilmParcel(args: Record<string, unknown>): Promise<{ ok: true; summary: string; parcel: HandedParcel } | { ok: false; message: string; code: string }> {
  const input = parseFilmParcel(args);
  if (!input.ok) return { ok: false, message: input.message, code: "invalid_payload" };
  try {
    const parcel = await addParcelByNumbers(input);
    return { ok: true, summary: filmParcelSummary(parcel), parcel };
  } catch (error) {
    if (error instanceof ParcelError) return { ok: false, message: error.message, code: "invalid_payload" };
    throw error;
  }
}
