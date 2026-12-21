import { apiError, apiSuccess } from "@/lib/http/api-response";
import { updatePublicProposalSelections } from "@/features/proposals/service";

type RouteContext = {
  params: Promise<{
    accessToken: string;
  }>;
};

export async function PATCH(request: Request, context: RouteContext) {
  const body = (await request.json().catch(() => null)) as
    | {
        items?: Array<{
          proposal_item_id: string;
          client_selected: boolean;
        }>;
        client_message?: string | null;
        scope_rooms?: Array<{ key: string; included: boolean }>;
      }
    | null;

  if (!body?.items || !Array.isArray(body.items)) {
    return apiError(400, "invalid_payload", "items array is required.");
  }

  const { accessToken } = await context.params;
  const proposal = await updatePublicProposalSelections(accessToken, {
    items: body.items,
    client_message: body.client_message,
    scope_rooms: Array.isArray(body.scope_rooms)
      ? body.scope_rooms.slice(0, 200).map((room) => ({ key: String(room?.key ?? ""), included: room?.included === true }))
      : undefined,
  });

  if (!proposal) {
    return apiError(404, "not_found", "Proposal was not found.");
  }

  if (proposal === "locked") {
    return apiError(409, "proposal_locked", "Proposal is already finalized and can no longer be changed.");
  }

  if (proposal === "no_rooms") {
    return apiError(400, "no_rooms", "Keep at least one room in the proposal.");
  }

  return apiSuccess({
    proposal,
  });
}
