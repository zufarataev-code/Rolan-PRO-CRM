import type { NextRequest } from "next/server";

import { crmShellResponse } from "@/features/crm-shell/server";

export const dynamic = "force-dynamic";

export function GET(request: NextRequest) {
  const month = request.nextUrl.searchParams.get("month") ?? "";
  return crmShellResponse(request, { model: "projects", month });
}
