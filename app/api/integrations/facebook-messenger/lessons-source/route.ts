import {
  facebookMessengerIntegrationErrorResponse,
  readSignedFacebookMessengerJson,
} from "@/features/integrations/facebook-messenger-http";
import { listMessengerLessonSource } from "@/features/integrations/messenger-lessons";
import { apiSuccess } from "@/lib/http/api-response";

export const runtime = "nodejs";

/** The bot Gene's daily learning reads the coaching part of recent call reviews (signed by the Worker). */
export async function POST(request: Request) {
  try {
    const body = await readSignedFacebookMessengerJson(request);
    return apiSuccess(await listMessengerLessonSource(body));
  } catch (error) {
    return facebookMessengerIntegrationErrorResponse(error);
  }
}
