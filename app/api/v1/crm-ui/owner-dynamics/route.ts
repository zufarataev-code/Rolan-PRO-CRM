import type { NextRequest } from "next/server";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { crmShellResponse } from "@/features/crm-shell/server";
import { isHistory } from "@/features/client-history/validate";
import { getPlaidSettingsSummary } from "@/features/bank/service";
import { addHistory, bankSourceCoverage, monthRows, safeBankAccounts, validDay, type Timeline, type TimelineRow } from "@/features/owner-analytics/model";

export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request,[ROLE_CODES.OWNER]);
  if (!auth.ok) return apiError(auth.reason==="forbidden"?403:401,auth.reason,"Требуется доступ владельца.");
  if(auth.session.preview || ("viaApiKey" in auth.session && auth.session.viaApiKey)) return apiError(403,"forbidden","Откройте отчёт в режиме владельца.");
  const params=request.nextUrl.searchParams;
  const from=params.get("from")||"2000-01-01", to=params.get("to");
  if(!validDay(from)||!validDay(to)||to<from||to>"2100-12-31") return apiError(400,"period","Проверьте даты.");
  const crm=await crmShellResponse(request,{model:"ownerDynamics",from,to});
  if (!crm.ok) return crm;
  const {data}=await crm.json() as {data:{rows:Partial<TimelineRow>[]}};
  const saved=await prisma.legacyWorkspace.findUnique({where:{workspace_id:"owner-client-history-v1"},select:{payload:true}});
  const history=saved&&isHistory(saved.payload)?saved.payload:null;
  if(saved&&!history) return apiError(409,"invalid_history","Не удалось проверить исторический отчёт.");
  const rows=monthRows(from,to);
  const index=new Map(rows.map(row=>[row.month,row]));
  for(const item of data.rows) {
    const row=index.get(item.month||""); if(row) Object.assign(row,item);
  }
  addHistory(rows,history,from,to);
  const bank:Timeline["bank"]={available:false,excludedAccounts:0,latestSync:null,sources:[]};
  try {
    const settings=await getPlaidSettingsSummary();
    const connections=await prisma.bankConnection.findMany({where:{environment:settings.environment},select:{institution_id:true,institution_name:true,last_synced_at:true,accounts:{select:{account_id:true,type:true,subtype:true,mask:true,iso_currency:true}}}});
    const accounts=connections.flatMap(c=>c.accounts.filter(a=>a.iso_currency===null||a.iso_currency==="USD").map(a=>({id:a.account_id,institution:c.institution_name,institutionId:c.institution_id,lastSync:c.last_synced_at?.toISOString()||null,type:a.type,subtype:a.subtype,mask:a.mask})));
    const safe=safeBankAccounts(accounts);
    bank.excludedAccounts=safe.excludedAccounts;
    bank.latestSync=connections.map(c=>c.last_synced_at?.toISOString()||"").sort().pop()||null;
    const where={removed_at:null,pending:false,date:{gte:new Date(from),lte:new Date(to)},OR:[{iso_currency:"USD"},{iso_currency:null}]};
    if(settings.environment==="production"){
      const evidence=await prisma.bankTransaction.groupBy({by:["account_id"],where:{...where,account_id:{in:accounts.map(a=>a.id)}},_min:{date:true},_max:{date:true},_count:{_all:true}});
      bank.sources=bankSourceCoverage(accounts,safe.ids,evidence.map(e=>({accountId:e.account_id,firstPosted:e._min.date?.toISOString().slice(0,10)||null,lastPosted:e._max.date?.toISOString().slice(0,10)||null,count:e._count._all})));
    }
    if(settings.environment==="production"&&safe.ids.length){
      const operations=await prisma.bankTransaction.findMany({where:{...where,account_id:{in:safe.ids}},select:{date:true,amount:true}});
      for(const tx of operations){
        const row=index.get(tx.date.toISOString().slice(0,7));if(!row)continue;
        const amt=Number(tx.amount);if(amt<0)row.bankIn-=amt;else row.bankOut+=amt;
        row.bankCount++;
      }
      bank.available=true;
    }
  } catch { /* Bank connection may be unavailable; zero is not shown as a balance. */ }
  const first=rows.find(row=>Object.entries(row).some(([k,v])=>k!=="month"&&Number(v)!==0))?.month;
  const visible=from==="2000-01-01"?(first?rows.filter(row=>row.month>=first):[]):rows;
  const result:Timeline={rows:visible,from,to,historyScope:history?.projectScope||null,historyAsOf:history?.asOf||null,bank};
  const response=apiSuccess(result);response.headers.set("Cache-Control","private, no-store");return response;
}
