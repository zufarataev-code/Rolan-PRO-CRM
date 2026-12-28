import {
  facebookMessengerIntegrationErrorResponse,
  readSignedFacebookMessengerJson,
} from "@/features/integrations/facebook-messenger-http";
import { reportMessengerLessons } from "@/features/integrations/messenger-lessons";
import { apiSuccess } from "@/lib/http/api-response";

export const runtime = "nodejs";

/** The bot Gene reports what it learned today; the owner sees it in the CRM bell (signed by the Worker). */
export async function POST(request: Request) {
  try {
    const body = await readSignedFacebookMessengerJson(request);
    return apiSuccess(await reportMessengerLessons(body));
  } catch (error) {
    return facebookMessengerIntegrationErrorResponse(error);
  }
}
