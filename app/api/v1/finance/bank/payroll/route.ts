import { Prisma } from "@prisma/client";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireBankOwner } from "@/features/bank/route-auth";
import { historySameOrigin } from "@/lib/http/history-origin";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { accountKey, uniqueAccountIds } from "@/features/bank/unique-accounts";
import { aliasKey, canRememberAlias, applyBankPayout, bankEvidenceFingerprint, existingBankLink, historicalPayrollEmployee, recordedPayrollMatches, isEligible, payrollMatch, previewToken, type BankPayTransaction, type PayrollAlias } from "@/features/bank/payroll-settlement";

type Row = Record<string, any>;
const ALIASES = "bank-payroll-aliases";
const list = (x: unknown): Row[] => Array.isArray(x)?x:[];
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export const dynamic = "force-dynamic";
async function accounts(tx: Prisma.TransactionClient) {
  const config=await tx.plaidSettings.findUnique({where:{settings_id:"primary"},select:{environment:true}});
  if(config?.environment!=="production") return [];
  const connections=await tx.bankConnection.findMany({where:{environment:"production"},include:{accounts:true}});
  const all=connections.flatMap(c=>c.accounts.map(a=>({accountId:a.account_id,institutionId:c.institution_id,institution:c.institution_name,mask:a.mask,name:a.name,type:a.type,subtype:a.subtype,status:c.status,updatedAt:a.balance_updated_at,connectedAt:c.created_at})));
  const ids=uniqueAccountIds(all);
  // Unknown identity/credit accounts never qualify. A second identity/copy that changes
  // the canonical chosen id will require re-verification of its exact descriptor.
  return all.filter(a=>ids.has(a.accountId)&&a.type==="depository"&&a.mask&&a.institutionId);
}
const projectTx=(row:Row,a:Awaited<ReturnType<typeof accounts>>[number]): BankPayTransaction => ({id:row.transaction_id,accountId:row.account_id,accountIdentity:accountKey(a),name:row.name,merchant:row.merchant_name,date:row.date.toISOString().slice(0,10),amount:Number(row.amount),currency:row.iso_currency,pending:row.pending,removed:!!row.removed_at,category:row.category_code,confirmedCategory:row.review_status==="confirmed"});
export async function GET(request: NextRequest) {
  const auth=await requireBankOwner(request);
  if ("response" in auth) return auth.response;
  if (auth.session.preview || ("viaApiKey" in auth.session && auth.session.viaApiKey)) return apiError(403,"forbidden","Только кабинет владельца.");
  const bankAccounts=await accounts(prisma);
  const [workspace,aliasStore,txs]=await Promise.all([
    prisma.legacyWorkspace.findUnique({where:{workspace_id:"primary"}}),
    prisma.legacyWorkspace.findUnique({where:{workspace_id:ALIASES}}),
    prisma.bankTransaction.findMany({where:{account_id:{in:bankAccounts.map(a=>a.accountId)},pending:false,removed_at:null,amount:{gt:0},iso_currency:"USD",OR:[{category_code:{in:["PAYROLL","INSTALLER_PAY"]}},{name:{contains:"zelle",mode:"insensitive"}},{name:{contains:"payroll",mode:"insensitive"}}]},orderBy:{date:"desc"},take:250}),
  ]);
  const payload=(workspace?.payload??{}) as Row;
  const aliases=list((aliasStore?.payload as Row|null)?.aliases) as PayrollAlias[];
  const employees=list(payload.users).filter(historicalPayrollEmployee).map(u=>({id:u.id,name:u.name}));
  const batches=list(payload.payrollPayments);
  const transactions=txs.flatMap(r=>{
    const account=bankAccounts.find(a=>a.accountId===r.account_id);
    if(!account) return [];
    const tx=projectTx(r,account);
    if(!isEligible(tx)||existingBankLink(payload,tx.id)||batches.some(b=>b.bankEvidenceFingerprint===bankEvidenceFingerprint(tx))) return [];
    return [{...tx,accountLabel:account.institution+" · ••"+account.mask,employeeId:canRememberAlias(tx)?aliases.find(a=>a.key===aliasKey(tx))?.employeeId??null:null}];
  });
  const linked=batches.filter(b=>typeof b.bankTransactionId==="string"&&uuid.test(b.bankTransactionId));
  const current=await prisma.bankTransaction.findMany({where:{transaction_id:{in:linked.map(b=>b.bankTransactionId)}}});
  const discrepancies=linked.filter(b=>{
    const r=current.find(x=>x.transaction_id===b.bankTransactionId),a=bankAccounts.find(x=>x.accountId===r?.account_id);
    return !r||!a||r.pending||r.removed_at||r.category_code!=="INSTALLER_PAY"||bankEvidenceFingerprint(projectTx(r,a))!==b.bankEvidenceFingerprint;
  }).map(b=>({batchId:b.id,employeeId:b.userId,postedDate:b.bankPostedDate,amount:b.amount}));
  const financeLinks=list(payload.finance?.transactions).filter(r=>r.type==="expense"&&r.category==="payroll"&&typeof r.bankTransactionId==="string"&&transactions.some(t=>t.id===r.bankTransactionId)).map(r=>({id:r.id,transactionId:r.bankTransactionId,amount:r.amount,date:r.date}));
  return apiSuccess({transactions,employees,financeLinks,batches:batches.filter(b=>employees.some(e=>e.id===b.userId)&&!b.bankTransactionId).map(b=>({id:b.id,employeeId:b.userId,amount:b.amount,paidAt:b.paidAt,from:b.periodStart,to:b.periodEnd})),discrepancies,limit:250});
}
export async function POST(request:NextRequest){
  const auth=await requireBankOwner(request);
  if("response" in auth) return auth.response;
  if(auth.session.preview||("viaApiKey" in auth.session&&auth.session.viaApiKey)||!historySameOrigin(request)) return apiError(403,"forbidden","Только кабинет владельца.");
  const body=await request.json().catch(()=>null) as Row|null;
  if(!body||!uuid.test(String(body.transactionId))||!["preview","apply"].includes(body.action)) return apiError(400,"invalid_payload","Выберите банковскую операцию для сверки.");
  try {
    return await prisma.$transaction(async db=>{
      const [workspace,aliasStore,record,bankAccounts]=await Promise.all([
        db.legacyWorkspace.findUnique({where:{workspace_id:"primary"}}),db.legacyWorkspace.findUnique({where:{workspace_id:ALIASES}}),
        db.bankTransaction.findUnique({where:{transaction_id:body.transactionId}}),accounts(db),
      ]);
      if(!workspace||!record) return apiError(404,"not_found","Операция или CRM не найдена.");
      const a=bankAccounts.find(a=>a.accountId===record.account_id);
      if(!a) return apiError(409,"account_unverified","Счёт не является подтверждённым источником операций.");
      const t=projectTx(record,a),payload=workspace.payload as Row;
      const linked=existingBankLink(payload,t.id);
      if(linked){
        if(!recordedPayrollMatches(linked,t,body)) return apiError(409,"linked_conflict","Операция уже связана, но получатель или банковские данные отличаются. Нужна сверка.");
        return apiSuccess({alreadyLinked:true,revision:workspace.revision});
      }
      const aliases=list((aliasStore?.payload as Row|null)?.aliases) as PayrollAlias[];
      const plan=payrollMatch(payload,t,aliases,{employeeId:String(body.employeeId??""),from:String(body.from??""),to:String(body.to??""),existingBatchId:body.existingBatchId?String(body.existingBatchId):undefined,sentDate:body.sentDate?String(body.sentDate):undefined,externalRef:body.externalRef?String(body.externalRef):undefined,existingFinanceId:body.existingFinanceId?String(body.existingFinanceId):undefined,purpose:body.purpose==="advance"?"advance":"settlement"},auth.session.user.legacy_user_ids??[]);
      const token=previewToken(workspace.revision,t,plan);
      if(body.action==="preview") return apiSuccess({revision:workspace.revision,token,plan,bank:t});
      if(plan.mode==="hold") return apiError(409,"needs_review",plan.reason);
      if(body.revision!==workspace.revision||body.token!==token||body.confirmation!=="CONFIRM_POSTED_WAGES_AND_EXACT_RECIPIENT") return apiError(409,"revision_conflict","Повторите предпросмотр и подтвердите назначение и получателя.");
      const now=new Date().toISOString(),actor=auth.session.user.user_id;
      const next=applyBankPayout(payload,t,plan,actor,now);
      const saved=await db.legacyWorkspace.updateMany({where:{workspace_id:"primary",revision:workspace.revision},data:{payload:next as Prisma.InputJsonValue,revision:{increment:1},updated_by:actor}});
      if(saved.count!==1) throw new Error("Рабочие данные изменились.");
      // Alias lives outside the shared employee workspace; exact account+descriptor only.
      if(!plan.aliasKnown && canRememberAlias(t)){
        const updatedAliases=[...aliases,{key:aliasKey(t),employeeId:plan.employeeId,verifiedBy:actor,verifiedAt:now}];
        if(aliasStore) await db.legacyWorkspace.update({where:{workspace_id:ALIASES},data:{payload:{aliases:updatedAliases},revision:{increment:1},updated_by:actor}});
        else await db.legacyWorkspace.create({data:{workspace_id:ALIASES,payload:{aliases:updatedAliases},revision:1,updated_by:actor}});
      }
      await db.bankTransaction.update({where:{transaction_id:t.id},data:{category_code:"INSTALLER_PAY",review_status:"confirmed",rule_id:null}});
      return apiSuccess({linked:true,revision:workspace.revision+1});
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:15000});
  }catch(error){
    if(error instanceof Prisma.PrismaClientKnownRequestError&&["P2034","P2002"].includes(error.code)) return apiError(409,"revision_conflict","Данные изменились, повторите сверку.");
    return apiError(409,"needs_review",error instanceof Error ? error.message.slice(0,250):"Нужна ручная сверка.");
  }
}
