import {NextRequest} from "next/server";
import {ROLE_CODES} from "@/lib/auth/constants";
import {requireRequestSession} from "@/lib/auth/server";
import {apiError,apiSuccess} from "@/lib/http/api-response";
import {crmShellResponse} from "@/features/crm-shell/server";
import {GET as dynamics} from "../owner-dynamics/route";
import {GET as leadList} from "../../leads/route";
import {bankOverview} from "@/features/bank/service";
import {businessDay,cashSnapshot,periodPair,salesSummary,type CompanyDashboard,type OpsSummary,type Unit,type Range} from "@/features/company-dashboard/model";
import type {Timeline} from "@/features/owner-analytics/model";
import type {CrmLeadLinks} from "@/features/crm-shell/types";
import type {ApiLead,LeadStage} from "@/features/crm-shell/leads";

export const dynamic="force-dynamic";
async function data<T>(promise:Promise<Response>):Promise<T|null>{
  try{const res=await promise;if(!res.ok)return null;return (await res.json()).data??null;}catch{return null;}
}
export async function GET(request:NextRequest){
  const auth=await requireRequestSession(request,[ROLE_CODES.OWNER]);
  if(!auth.ok)return apiError(auth.reason==="forbidden"?403:401,auth.reason,"Требуется доступ владельца.");
  if(auth.session.preview||("viaApiKey" in auth.session&&auth.session.viaApiKey))return apiError(403,"forbidden","Откройте панель из рабочего окна владельца.");
  const params=request.nextUrl.searchParams,unit=params.get("unit")||"year";
  if(!["day","week","month","year","custom"].includes(unit))return apiError(400,"period","Проверьте период.");
  const asOf=new Date().toISOString(),pair=periodPair(unit as Unit,businessDay(asOf),{from:params.get("from")||"",to:params.get("to")||""});
  if(!pair)return apiError(400,"period","Проверьте даты.");
  const timeline=(r:Range)=>{
    const url=new URL(request.url);url.pathname="/api/v1/crm-ui/owner-dynamics";url.search=new URLSearchParams(r).toString();
    return data<Timeline>(dynamics(new NextRequest(url,{headers:request.headers})));
  };
  const leadsUrl=new URL(request.url);leadsUrl.pathname="/api/v1/leads";leadsUrl.search="";
  const [current,previous,leads,links,ops,banks]=await Promise.all([
    timeline(pair.current),timeline(pair.previous),
    data<{items:ApiLead[];stages:LeadStage[]}>(leadList(new NextRequest(leadsUrl,{headers:request.headers}))),
    data<CrmLeadLinks>(crmShellResponse(request,{model:"leadLinks"})),
    data<OpsSummary>(crmShellResponse(request,{model:"ownerCompany",unit:pair.unit,...pair.current})),
    bankOverview({limit:1}).catch(()=>null),
  ]);
  const cash=banks?cashSnapshot(banks.accounts,asOf,banks.settings.environment==="production"):null;
  const result:CompanyDashboard={pair,current,previous,sales:leads&&links?salesSummary(leads.items,leads.stages,links.links,pair.current,asOf):null,ops,cash,asOf};
  const response=apiSuccess(result);response.headers.set("Cache-Control","private, no-store");return response;
}
