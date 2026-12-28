import type { NextRequest } from "next/server";

import { teamProfitResponse } from "@/features/crm-shell/team-profit";

export const dynamic = "force-dynamic";

export function GET(request: NextRequest) {
  return teamProfitResponse(request);
}
