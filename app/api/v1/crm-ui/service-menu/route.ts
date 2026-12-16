import type { NextRequest } from "next/server";

import { readServiceMenu } from "@/features/crm-shell/service-menu";
import { CRM_SHELL_ROLES } from "@/features/crm-shell/server";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

/** Directions, services and films for the fast-order cards. Client prices only. */
export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, CRM_SHELL_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "CRM access denied.");
  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" } });
  const settings = (workspace?.payload as { settings?: { serviceOfferings?: unknown; catalog?: unknown } } | null)?.settings;
  return apiSuccess(readServiceMenu(settings));
}
