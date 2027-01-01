import { Prisma } from "@prisma/client";
import type { NextRequest } from "next/server";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { historySameOrigin } from "@/lib/http/history-origin";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { runCrmEngine } from "@/features/crm-shell/engine";
import { applyHistoricalCompletion, historicalCompletionPlan, historicalCompletionToken } from "@/features/legacy-crm/historical-completion";
type Row=Record<string,any>;
export const dynamic="force-dynamic";
export async function POST(request:NextRequest) {
  const auth=await requireRequestSession(request,[ROLE_CODES.OWNER]);
  if(!auth.ok) return apiError(auth.reason==="forbidden"?403:401,auth.reason,"Только владелец.");
  if(auth.session.preview||("viaApiKey" in auth.session&&auth.session.viaApiKey)||!historySameOrigin(request)) return apiError(403,"forbidden","Откройте рабочую CRM владельца.");
  const body=await request.json().catch(()=>null) as Row|null;
  if(!body||!["preview","apply"].includes(body.action)||typeof body.projectId!=="string"||body.projectId.length>128||
    typeof body.mainDay!=="string"||typeof body.finalDay!=="string"||typeof body.note!=="string"||body.note.length>1200)
    return apiError(400,"invalid_payload","Выберите проект и фактические даты.");
  try{
    return await prisma.$transaction(async tx=>{
      const workspace=await tx.legacyWorkspace.findUnique({where:{workspace_id:"primary"}});
      if(!workspace) return apiError(404,"not_found","Рабочая CRM не найдена.");
      const payload=workspace.payload as Row;
      const model=runCrmEngine<{project?:{id:string;revenue:number;paid:number;canSeeMoney:boolean}}>(payload,
        {role:"owner",legacyUserIds:auth.session.user.legacy_user_ids??[],timeZone:"America/Los_Angeles"},{model:"project",projectId:body.projectId});
      if(!model.project||model.project.id!==body.projectId||!model.project.canSeeMoney) return apiError(409,"review_required","Итог и оплату проекта нельзя безопасно проверить.");
      const today=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
      const plan=historicalCompletionPlan(payload,{projectId:body.projectId,mainDay:body.mainDay,finalDay:body.finalDay,note:body.note},model.project,today);
      const token=historicalCompletionToken(workspace.revision,plan);
      if(body.action==="preview") return apiSuccess({plan,revision:workspace.revision,token});
      if(plan.mode!=="ready") return apiError(409,"review_required",plan.reason);
      if(body.revision!==workspace.revision||body.token!==token||body.confirmation!=="CONFIRM_PAST_COMPLETION_NO_NEW_POSTINGS") return apiError(409,"revision_conflict","Повторите предпросмотр и явное подтверждение.");
      const actor=auth.session.user.user_id,now=new Date().toISOString();
      const next=applyHistoricalCompletion(payload,plan,actor,now);
      const saved=await tx.legacyWorkspace.updateMany({where:{workspace_id:"primary",revision:workspace.revision},data:{payload:next as Prisma.InputJsonValue,revision:{increment:1},updated_by:actor}});
      if(saved.count!==1) return apiError(409,"revision_conflict","CRM изменилась. Ничего не записано.");
      return apiSuccess({completed:true,revision:workspace.revision+1});
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:15000});
  }catch(error){
    return apiError(409,"review_required",error instanceof Error?error.message.slice(0,250):"Требуется отдельная сверка.");
  }
}
