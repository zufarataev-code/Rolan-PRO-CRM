import {
  facebookMessengerIntegrationErrorResponse,
  readSignedFacebookMessengerJson,
} from "@/features/integrations/facebook-messenger-http";
import { MessengerInboxError, saveMessengerDelivery } from "@/features/messenger/service";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const runtime = "nodejs";

/** Every message of Messenger and Instagram, from the bot's Worker. The answer says whom Gene must not answer now. */
export async function POST(request: Request) {
  try {
    const body = await readSignedFacebookMessengerJson(request);
    return apiSuccess(await saveMessengerDelivery(body));
  } catch (error) {
    if (error instanceof MessengerInboxError) return apiError(error.status, error.code, error.message);
    return facebookMessengerIntegrationErrorResponse(error);
  }
}
