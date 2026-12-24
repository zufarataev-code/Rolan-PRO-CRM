import { NextRequest } from "next/server";

import { bankOverview } from "@/features/bank/service";
import { apiSuccess } from "@/lib/http/api-response";

import { bankError, requireBankOwner } from "@/features/bank/route-auth";

export async function GET(request: NextRequest) {
  const auth = await requireBankOwner(request);
  if ("response" in auth) return auth.response;
  const params = request.nextUrl.searchParams;
  try {
    return apiSuccess(await bankOverview({
      reviewOnly: params.get("review") === "1",
      limit: Number(params.get("limit")) || undefined,
      offset: Number(params.get("offset")) || undefined,
      accountId: params.get("account") || null,
      direction: params.get("direction") === "in" ? "in" : params.get("direction") === "out" ? "out" : null,
      month: params.get("month") || null,
      from: params.get("from") || null,
      to: params.get("to") || null,
    }));
  } catch (error) {
    return bankError(error);
  }
}
