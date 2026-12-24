import type { NextRequest } from "next/server";

import { clientHitById, phonesWithWhatsApp, searchClients } from "@/features/crm-shell/quick-project";
import { CRM_SHELL_ROLES } from "@/features/crm-shell/server";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

/** Finds an existing client so a new project does not create a second card. */
export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, CRM_SHELL_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "CRM access denied.");
  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" } });
  const clients = (workspace?.payload as { clients?: Array<Record<string, unknown>> } | null)?.clients ?? [];
  const params = new URL(request.url).searchParams;
  const query = params.get("q") ?? "";
  const id = params.get("id") ?? "";
  const messages = await prisma.twilioMessage.findMany({
    select: { from_number: true, to_number: true, raw_payload: true },
    orderBy: { sent_at: "desc" },
    take: 500,
  }).catch(() => []);
  const whatsappPhones = phonesWithWhatsApp(messages.map((message) => ({
    channel: String((message.raw_payload as { channel?: string } | null)?.channel ?? ""),
    from: message.from_number,
    to: message.to_number,
  })));
  return apiSuccess({ clients: id ? clientHitById(clients, id, whatsappPhones) : searchClients(clients, query, whatsappPhones) });
}
