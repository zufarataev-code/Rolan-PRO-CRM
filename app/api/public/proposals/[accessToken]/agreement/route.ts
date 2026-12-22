import { proposalSignatureRequired } from "@/features/proposals/approval-policy";
import { staffPreviewBlocksClientAction } from "@/features/proposals/staff-preview";
import { signPublicAgreement } from "@/features/proposals/service";
import { closeSaleIfReady } from "@/features/sales/close-sale";
import { apiError, apiSuccess } from "@/lib/http/api-response";

type RouteContext = {
  params: Promise<{
    accessToken: string;
  }>;
};

export async function POST(request: Request, context: RouteContext) {
  const body = (await request.json().catch(() => null)) as
    | {
        signer_name?: string;
        signer_email?: string;
        signer_title?: string | null;
        signature_text?: string;
        client_notes?: string | null;
        accepted_terms?: boolean;
      }
    | null;

  if (!body) {
    return apiError(400, "invalid_payload", "Request body is required.");
  }

  const signatureRequired = proposalSignatureRequired();
  if (signatureRequired && (!body.signer_name || !body.signer_email || !body.signature_text)) {
    return apiError(400, "invalid_payload", "signer_name, signer_email and signature_text are required.");
  }

  const { accessToken } = await context.params;
  const blocked = await staffPreviewBlocksClientAction("agreement", accessToken);
  if (blocked) return blocked;
  const proposal = await signPublicAgreement(accessToken, {
    signer_name: body.signer_name,
    signer_email: body.signer_email,
    signer_title: body.signer_title,
    signature_text: body.signature_text,
    client_notes: body.client_notes,
    accepted_terms: Boolean(body.accepted_terms),
  }, { signatureRequired });

  if (!proposal) {
    return apiError(404, "not_found", "Proposal was not found.");
  }

  if (proposal === "signature_required") {
    return apiError(400, "invalid_payload", "signer_name, signer_email and signature_text are required.");
  }

  if (proposal === "terms_required") {
    return apiError(400, "terms_required", "Client must accept the agreement terms.");
  }

  if (proposal === "expired") {
    return apiError(410, "proposal_expired", "This proposal has expired. Please contact Rolan PRO for an updated proposal.");
  }

  if (proposal === "variant_superseded") {
    return apiError(409, "variant_superseded", "You have already approved another option of this project. Please contact Rolan PRO to change your choice.");
  }

  if (proposal === "locked") {
    return apiError(409, "proposal_locked", "Proposal is already approved and can no longer be re-signed.");
  }

  const sale = await closeSaleIfReady({ accessToken });

  return apiSuccess({
    proposal,
    sale,
  });
}
