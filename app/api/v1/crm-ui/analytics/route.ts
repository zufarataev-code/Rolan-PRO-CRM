import type { NextRequest } from "next/server";

import { crmShellResponse } from "@/features/crm-shell/server";

export const dynamic = "force-dynamic";

export function GET(request: NextRequest) {
  const period = request.nextUrl.searchParams.get("period") ?? "week";
  const shift = Number(request.nextUrl.searchParams.get("shift") ?? "0");
  return crmShellResponse(request, { model: "analytics", period, shift: Number.isFinite(shift) ? shift : 0, advertising: request.nextUrl.searchParams.get("advertising") === "1" });
}
