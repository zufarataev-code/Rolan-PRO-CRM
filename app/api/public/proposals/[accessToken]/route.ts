import { apiError, apiSuccess } from "@/lib/http/api-response";
import { getPublicProposal } from "@/features/proposals/service";

type RouteContext = {
  params: Promise<{
    accessToken: string;
  }>;
};

export async function GET(_request: Request, context: RouteContext) {
  const { accessToken } = await context.params;
  // A GET is what link previews and mail scanners do, so it never counts as the client's visit.
  const proposal = await getPublicProposal(accessToken);

  if (!proposal) {
    return apiError(404, "not_found", "Proposal was not found.");
  }

  return apiSuccess({
    proposal,
  });
}
