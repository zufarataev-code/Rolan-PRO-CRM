import type { NextRequest } from "next/server";

import { contactFieldRules, requiredFieldRules } from "@/features/crm-shell/contact-field-rules";
import { CRM_SHELL_ROLES } from "@/features/crm-shell/server";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, CRM_SHELL_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "CRM access denied.");
  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true } });
  const payload = workspace?.payload as { settings?: unknown } | undefined;
  const settings = payload?.settings && typeof payload.settings === "object" ? payload.settings as { contactFieldRules?: unknown } : {};
  return apiSuccess({ ...contactFieldRules(settings.contactFieldRules), stages: requiredFieldRules(settings) });
}
