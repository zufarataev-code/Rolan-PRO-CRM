import { NextRequest } from "next/server";

import { PROPOSAL_MANAGER_ROLES } from "@/features/proposals/api";
import { closeProposal } from "@/features/proposals/service";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

type RouteContext = {
  params: Promise<{
    proposalId: string;
  }>;
};

// Owner, 2026-12-18: the manager closes one КП of a project with several КП («Закрыть КП»).
export async function POST(request: NextRequest, context: RouteContext) {
  const auth = await requireRequestSession(request, PROPOSAL_MANAGER_ROLES);

  if (!auth.ok) {
    return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Proposal close denied.");
  }

  const { proposalId } = await context.params;
  const proposal = await closeProposal(auth.session, proposalId);

  if (!proposal) {
    return apiError(404, "not_found", "Proposal was not found.");
  }

  if (proposal === "not_variant") {
    return apiError(409, "not_variant", "Закрыть можно только одно из нескольких КП по проекту.");
  }

  if (proposal === "chosen") {
    return apiError(409, "proposal_chosen", "Клиент уже одобрил это КП — закрыть его нельзя.");
  }

  return apiSuccess({
    proposal,
  });
}
