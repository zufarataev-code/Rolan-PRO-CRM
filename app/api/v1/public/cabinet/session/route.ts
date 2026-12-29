import { loadPublicCabinet } from "@/features/client-cabinet/public";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

export async function GET() {
  const loaded = await loadPublicCabinet();
  if (loaded.reason === "off") return apiError(403, "cabinet_off", "The client cabinet is turned off.");
  if (!loaded.view) return apiError(401, "unauthorized", "Please sign in with your link or code.");
  return apiSuccess(loaded.view);
}
