import { NextRequest } from "next/server";

import { controlCenterView, removeServiceKey, saveServiceKey, ServiceKeyError } from "@/features/control-center/store";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

/** The owner himself: not an employee, not a preview, not an assistant that came with a key of the CRM. */
async function owner(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER]);
  if (!auth.ok) return { error: apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "«Центр управления» открыт только владельцу.") };
  if (("viaApiKey" in auth.session && auth.session.viaApiKey) || auth.session.preview) return { error: apiError(403, "forbidden", "Ключами управляет только сам владелец.") };
  return { userId: auth.session.user.user_id };
}

async function change(run: () => Promise<void>) {
  try {
    await run();
  } catch (error) {
    if (error instanceof ServiceKeyError) return apiError(400, "service_key", error.message);
    // Neither the request nor the error text goes to the log: they may hold the key.
    console.error("[Control center] a service key was not changed", error instanceof Error ? error.name : "error");
    return apiError(500, "service_key", "Не удалось сохранить. Попробуйте ещё раз.");
  }
  return apiSuccess(await controlCenterView());
}

/** Services, assistants and the log. Of a key: whether it stands and its last four characters. */
export async function GET(request: NextRequest) {
  const auth = await owner(request);
  return "error" in auth ? auth.error : apiSuccess(await controlCenterView());
}

export async function PUT(request: NextRequest) {
  const auth = await owner(request);
  if ("error" in auth) return auth.error;
  const body = (await request.json().catch(() => null)) as { service?: unknown; fields?: unknown } | null;
  return change(() => saveServiceKey(body?.service, body?.fields, auth.userId));
}

export async function DELETE(request: NextRequest) {
  const auth = await owner(request);
  if ("error" in auth) return auth.error;
  return change(() => removeServiceKey(request.nextUrl.searchParams.get("service"), auth.userId));
}
