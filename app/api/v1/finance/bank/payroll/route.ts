import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireBankOwner } from "@/features/bank/route-auth";
import { countedConnections, getPlaidSettingsSummary } from "@/features/bank/service";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export async function GET(request: NextRequest) {
  const auth = await requireBankOwner(request);
  if ("response" in auth) return auth.response;
  if (auth.session.preview || ("viaApiKey" in auth.session && auth.session.viaApiKey))
    return apiError(403,"forbidden","Owner session required.");
  const {configured,environment} = await getPlaidSettingsSummary();
  if (!configured || environment !== "production") return apiSuccess([]);
  const accounts = (await countedConnections(environment)).flatMap(c => c.accounts.map(a => a.account_id));
  const rows = await prisma.bankTransaction.findMany({
    where: { account_id:{in:accounts}, removed_at:null, amount:{gt:0}, iso_currency:"USD",
      name:{contains:"ZELLE",mode:"insensitive"}, date:{gte:new Date(Date.now()-90*86400000)} },
    select: {transaction_id:true,date:true,name:true,amount:true,pending:true,category_code:true},
    orderBy:[{date:"desc"},{transaction_id:"asc"}],
  });
  const response = apiSuccess(rows.map(t => ({id:t.transaction_id, name:t.name, day:t.date.toISOString().slice(0,10),
    amount:Number(t.amount), pending:t.pending, category:t.category_code})));
  response.headers.set("Cache-Control","private, no-store");
  return response;
}
