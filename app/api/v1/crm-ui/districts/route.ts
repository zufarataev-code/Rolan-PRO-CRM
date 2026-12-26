import type { NextRequest } from "next/server";

import { crmShellResponse } from "@/features/crm-shell/server";
import type { DistrictPeriod } from "@/features/crm-shell/districts";

export const dynamic = "force-dynamic";

const PERIODS = new Set(["3", "6", "12", "all"]);

export function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get("period") ?? "12";
  const period = (PERIODS.has(raw) ? raw : "12") as DistrictPeriod;
  return crmShellResponse(request, { model: "districts", period });
}
