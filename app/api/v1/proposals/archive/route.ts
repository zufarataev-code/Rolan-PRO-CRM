import type { NextRequest } from "next/server";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { prisma } from "@/lib/db";
import { PROPOSAL_MANAGER_ROLES } from "@/features/proposals/api";
import { buildProposalWhere } from "@/features/proposals/service";

export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, PROPOSAL_MANAGER_ROLES);
  if (!auth.ok) return apiError(403, "forbidden", "Access denied.");
  const order = request.nextUrl.searchParams.get("order");
  const id = request.nextUrl.searchParams.get("id");
  if (!order || order.length > 128 || (id && !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)))
    return apiError(400, "invalid_request", "Invalid project or proposal.");
  const where = { AND: [buildProposalWhere(auth.session, id || undefined), { deal: { legacy_order_id: order }, sent_pdf: { isNot: null } }] };
  if (!id) {
    const rows = await prisma.proposal.findMany({ where, orderBy: { created_at: "desc" },
      select: { proposal_id: true, proposal_code: true, variant_label: true, sent_pdf: { select: { created_at: true, queued_for: true } } } });
    const response = apiSuccess(rows);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
  const row = await prisma.proposal.findFirst({ where, select: { sent_pdf: { select: { content: true } } } });
  if (!row?.sent_pdf) return apiError(404, "not_found", "Document not found.");
  const mode = request.nextUrl.searchParams.has("download") ? "attachment" : "inline";
  return new Response(Uint8Array.from(row.sent_pdf.content), { headers: {
    "Content-Type": "application/pdf", "Content-Disposition": `${mode}; filename="Rolan-PRO-${id}.pdf"`,
    "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
  } });
}
