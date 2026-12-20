import { orderIdFromActToken } from "@/features/acts/act-token";
import { getActForOrder, signActForOrder } from "@/features/acts/client-act";
import { apiError, apiSuccess } from "@/lib/http/api-response";

type RouteContext = { params: Promise<{ token: string }> };

// Owner, 2026-12-20: the act is signed only by the client, on this link. No staff sign-in.
const MESSAGES: Record<string, [number, string]> = {
  not_found: [404, "This link is not valid."],
  not_ready: [409, "The work on this project is not finished yet. Your manager will send the act when it is."],
  already_signed: [409, "This certificate is already signed."],
  invalid_name: [400, "Please type your full name."],
  invalid_signature: [400, "Please sign in the box with your finger or mouse."],
  not_accepted: [400, "Please confirm that you accept the completed work."],
};

export async function GET(_request: Request, context: RouteContext) {
  const orderId = orderIdFromActToken((await context.params).token);
  if (!orderId) return apiError(404, "not_found", MESSAGES.not_found[1]);
  const act = await getActForOrder(orderId);
  if (!act) return apiError(404, "not_found", MESSAGES.not_found[1]);
  return apiSuccess({ act });
}

export async function POST(request: Request, context: RouteContext) {
  const orderId = orderIdFromActToken((await context.params).token);
  if (!orderId) return apiError(404, "not_found", MESSAGES.not_found[1]);
  const body = (await request.json().catch(() => null)) as { name?: unknown; image?: unknown; accept?: unknown } | null;
  if (!body) return apiError(400, "invalid_request", "Unsupported request.");
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || null;
  const result = await signActForOrder(orderId, {
    name: body.name,
    image: body.image,
    accept: body.accept,
    ip: forwarded,
    userAgent: request.headers.get("user-agent"),
  });
  if (typeof result === "string") {
    const [status, message] = MESSAGES[result] || [400, "Request failed."];
    return apiError(status, result, message);
  }
  return apiSuccess({ act: result });
}
