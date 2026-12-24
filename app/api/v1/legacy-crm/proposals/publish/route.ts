import { NextRequest } from "next/server";

import { LEGACY_WORKSPACE_ROLES } from "@/features/legacy-crm/api";
import { publishLegacyProposal, updateLegacyProposalDeposit, type LegacyProposalSnapshot } from "@/features/legacy-crm/publish-proposal";
import { ClientIdentityConflictError } from "@/features/sales/client-identity";
import { prisma } from "@/lib/db";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, LEGACY_WORKSPACE_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Proposal publishing denied.");
  const body = await request.json().catch(() => null) as LegacyProposalSnapshot | null;
  if (!body) return apiError(400, "invalid_payload", "Proposal snapshot is required.");
  try {
    return apiSuccess({ proposal: await publishLegacyProposal(auth.session, body) });
  } catch (error) {
    if (error instanceof ClientIdentityConflictError) {
      // The contact matches several client cards: return them so the manager can pick one.
      const candidates = await prisma.client.findMany({
        where: { client_id: { in: error.candidateIds } },
        select: { client_id: true, name: true, phone: true, email: true },
      });
      return apiError(409, "client_identity_conflict", error.message, { candidates });
    }
    const message = error instanceof Error ? error.message : "Proposal could not be published.";
    return apiError(message.includes("signed proposal") ? 409 : 400, "proposal_publish_failed", message);
  }
}

export async function PATCH(request: NextRequest) {
  const auth = await requireRequestSession(request, LEGACY_WORKSPACE_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Proposal editing denied.");
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return apiError(400, "invalid_payload", "Введите сумму аванса.");
  try {
    return apiSuccess({ deposit: await updateLegacyProposalDeposit(auth.session, body) });
  } catch (error) {
    const message = error instanceof Error && error.message.match(/[А-Яа-я]/)
      ? error.message : "Не удалось сохранить аванс.";
    return apiError(400, "proposal_deposit_update_failed", message);
  }
}
