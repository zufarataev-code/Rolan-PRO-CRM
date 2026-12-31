import {
  facebookMessengerIntegrationErrorResponse,
  readSignedFacebookMessengerJson,
} from "@/features/integrations/facebook-messenger-http";
import { getCallLessonPack } from "@/features/zadarma/call-lessons";
import { apiSuccess } from "@/lib/http/api-response";

export const runtime = "nodejs";

/** Signed like the bot's other CRM calls; returns lessons only, never transcripts or client details. */
export async function POST(request: Request) {
  try {
    const body = await readSignedFacebookMessengerJson(request);
    return apiSuccess(await getCallLessonPack(body));
  } catch (error) {
    return facebookMessengerIntegrationErrorResponse(error);
  }
}
