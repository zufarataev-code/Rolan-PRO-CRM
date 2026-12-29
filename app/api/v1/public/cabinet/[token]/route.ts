import type { NextRequest } from "next/server";

import { signCabinetSession } from "@/features/client-cabinet/access";
import { loadPublicCabinet } from "@/features/client-cabinet/public";
import { readCabinetSettings } from "@/features/client-cabinet/settings";
import { CABINET_COOKIE } from "@/features/client-cabinet/types";
import { payloadOf, readWorkspace } from "@/features/client-cabinet/workspace";
import { getEnv } from "@/lib/env";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  const loaded = await loadPublicCabinet(token);
  if (loaded.reason === "off") return apiError(403, "cabinet_off", "The client cabinet is turned off.");
  if (!loaded.view) return apiError(404, "not_found", "This link is not valid.");
  const row = await readWorkspace();
  const settings = readCabinetSettings(payloadOf(row?.payload));
  const session = signCabinetSession(loaded.view.clientId, getEnv().authSecret, settings.linkHours);
  const response = apiSuccess(loaded.view);
  response.cookies.set(CABINET_COOKIE, session, { httpOnly: true, sameSite: "lax", path: "/", maxAge: settings.linkHours * 3600 });
  return response;
}
