import { Prisma } from "@prisma/client";
import type { NextRequest } from "next/server";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { historySameOrigin } from "@/lib/http/history-origin";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { staffCardId } from "@/features/crm-shell/quick-project";
import { buildOpenTintWizDrafts, openTintWizDraftToken, planOpenTintWizDrafts } from "@/features/legacy-crm/tintwiz-open-drafts";

type Row = Record<string, unknown>;
const list = (v: unknown) => Array.isArray(v) && v.every(x=>x && typeof x === "object" && !Array.isArray(x)) ? v as Row[] : null;

/** Adjacent to the isolated closed-history CSV importer. Open historical records become genuine
 * canonical quick-entry drafts, never a paid/completed project. Both phases are owner-only. */
export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request,[ROLE_CODES.OWNER]);
  if (!auth.ok) return apiError(auth.reason==="forbidden"?403:401,auth.reason,"Требуется доступ владельца.");
  if (auth.session.preview || ("viaApiKey" in auth.session && auth.session.viaApiKey) || !historySameOrigin(request))
    return apiError(403,"forbidden","Откройте импорт в рабочем окне владельца.");
  if (Number(request.headers.get("content-length") ?? 0)>2_000_000) return apiError(413,"invalid_rows","Файл слишком большой.");
  const input = await request.json().catch(()=>null) as Row|null;
  if (!input || !["preview","apply"].includes(String(input.action)) || !Array.isArray(input.rows) ||
      (input.action==="apply" && input.confirmation!=="HISTORICAL_DRAFTS_ONLY"))
    return apiError(400,"invalid_rows","Нужны проверенные исходные строки TintWiz.");
  try {
    return await prisma.$transaction(async tx=>{
      // Lock the actual canonical workspace during the apply. Serializable rechecks also reject
      // concurrent identity changes in the canonical lead/client tables or the private archive.
      if (input.action==="apply") await tx.$queryRaw`SELECT 1 FROM "legacy_workspaces" WHERE "workspace_id" = ${"primary"} FOR UPDATE`;
      const primary = await tx.legacyWorkspace.findUnique({where:{workspace_id:"primary"}});
      if (!primary) return apiError(404,"workspace_not_initialized","Рабочая CRM не найдена.");
      const archive = await tx.legacyWorkspace.findUnique({where:{workspace_id:"tintwiz-history"}});
      const data = primary.payload as Row;
      const oldEntries = archive ? list((archive.payload as Row)?.entries) : [];
      if (!oldEntries || oldEntries.some(e=>!e.order || !e.client || typeof e.order!=="object" || typeof e.client!=="object"))
        return apiError(409,"invalid_archive","Проверка архивных связей невозможна.");
      const users = list(data.users);
      const actor = users && staffCardId(users,auth.session.user.legacy_user_ids,"owner");
      if (!actor) return apiError(409,"no_card","К входу не привязана карточка владельца.");
      const [leads,clients,projects,deals] = await Promise.all([
        tx.lead.findMany({select:{lead_id:true,lead_code:true,external_submission_id:true,name:true,company_name:true,phone:true,email:true,site_address:true,notes:true,source_raw:true}}),
        tx.client.findMany({select:{client_id:true,client_code:true,name:true,company_name:true,phone:true,email:true,service_address:true,billing_address:true,notes:true}}),
        tx.project.findMany({select:{project_id:true,project_code:true,address:true,manager_notes:true}}),
        tx.deal.findMany({select:{deal_id:true,deal_code:true,legacy_order_id:true,notes:true}}),
      ]);
      const now = new Date();
      const plan = planOpenTintWizDrafts(input.rows,data,oldEntries.flatMap(e=>[e.order as Row,e.client as Row]),[...leads,...clients,...projects,...deals],now);
      if (!plan) return apiError(400,"invalid_rows","Проверьте источник, исторические даты, адреса и размеры. Ничего не внесено.");
      const revision=primary.revision, archiveRevision=archive?.revision??0;
      const token=openTintWizDraftToken(revision,archiveRevision,plan);
      const report={revision,archiveRevision,token,ready:plan.ready.map(c=>({sourceCode:c.sourceCode,number:c.sourcePO,sourceDate:c.sourceCreatedAt,sourceStatus:c.sourceStatus,direction:c.directionId||"unconfirmed",panes:c.sourceWindows.reduce((n,w)=>n+w.qty,0),visits:c.events.length,...(c.paidEvidenceOnly?{existingClientId:c.existingClientId,paidEvidenceOnly:true,sourceInvoiceId:c.sourceInvoiceId,sourcePaidReference:c.sourcePaidReference,sourcePaidAt:c.sourcePaidAt,sourcePaymentMethod:c.sourcePaymentMethod}:{})})),existing:plan.existing,hold:plan.hold};
      if (input.action==="preview") return apiSuccess(report);
      if (input.revision!==revision || input.archiveRevision!==archiveRevision || input.token!==token)
        return apiError(409,"revision_conflict","CRM или связи изменились после проверки. Повторите предпросмотр.");
      if (!plan.ready.length) return apiSuccess({created:[],revision});
      // Nothing is updated on existing rows: this helper appends only reviewed draft/client pairs.
      const {next,created}=buildOpenTintWizDrafts(data,plan.ready,actor,now);
      const result=await tx.legacyWorkspace.updateMany({where:{workspace_id:"primary",revision},
        data:{payload:next as Prisma.InputJsonValue,revision:{increment:1},updated_by:auth.session.user.user_id}});
      if (result.count!==1) return apiError(409,"revision_conflict","CRM изменилась. Ничего не добавлено.");
      return apiSuccess({created,revision:revision+1});
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
  } catch(error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002","P2034"].includes(error.code))
      return apiError(409,"revision_conflict","Связи CRM изменились. Ничего не добавлено.");
    if (error instanceof Error && ["identity_collision","number_collision"].includes(error.message))
      return apiError(409,"identity_collision","Обнаружено совпадение. Ничего не добавлено.");
    throw error;
  }
}
