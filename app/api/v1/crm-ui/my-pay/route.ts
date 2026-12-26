import type { NextRequest } from "next/server";

import { myPayResponse } from "@/features/crm-shell/my-pay";

export const dynamic = "force-dynamic";

export function GET(request: NextRequest) {
  return myPayResponse(request);
}
