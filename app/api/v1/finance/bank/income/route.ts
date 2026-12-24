import { NextRequest } from "next/server";

import { bankIncomeToPost } from "@/features/bank/service";
import { apiSuccess } from "@/lib/http/api-response";

import { bankError, requireBankOwner } from "@/features/bank/route-auth";

/** Bank money-in that may be a client's payment, for «Деньги → Приход из банка» (owner only). */
export async function GET(request: NextRequest) {
  const auth = await requireBankOwner(request);
  if ("response" in auth) return auth.response;
  try {
    return apiSuccess(await bankIncomeToPost({ days: Number(request.nextUrl.searchParams.get("days")) || undefined }));
  } catch (error) {
    return bankError(error);
  }
}
