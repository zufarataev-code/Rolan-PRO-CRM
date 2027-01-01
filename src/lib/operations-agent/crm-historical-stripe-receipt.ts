import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { getStripeSecretKey } from '@/features/payments/stripe-settings';
import { legacyProjectsIncludingArchive } from '@/features/legacy-crm/project-archive';
import { buildOperationsRequestFingerprint as fingerprint } from './idempotency';
import { teamOf } from './crm-tasks';

type Row=Record<string,unknown>;
type Input={actorUserId:string;scope:string[]|null;source:string};
const rows=(x:unknown):Row[]=>Array.isArray(x)?x.filter((v):v is Row=>!!v&&typeof v==='object'&&!Array.isArray(v)):[];
const obj=(x:unknown):Row=>x&&typeof x==='object'&&!Array.isArray(x)?x as Row:{};
const txt=(x:unknown)=>typeof x==='string'?x.trim():'';
const usd=(x:unknown)=>Number.isFinite(Number(x))?Math.round(Number(x)*100):NaN;
const fail=(code:string,message:string)=>({ok:false as const,code,message});
const laDate=(ms:number)=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(ms));
export type VerifiedStripeReceipt={charge:string;intent:string;balance:string;amount:number;fee:number;net:number;capturedAt:string};
export type HistoricalReceiptPlan=ReturnType<typeof fail>|{ok:true;changed:boolean;project_id:string;payment:Row;review_token?:string;duplicate?:boolean;warnings:string[];payload?:Row};
const sourceIdentities=(o:Row)=>[o._wizCode,obj(o._tintWizHistory).internalCode,obj(o._tintWizHistory).shareCode,obj(o.historyArchive).internalCode,obj(o.historyArchive).shareCode].map(txt).filter(Boolean);
const refMatches=(r:Row,refs:string[])=>[r.providerChargeId,r.providerPaymentIntentId,r.providerBalanceId,r.stripeChargeId,r.stripePaymentIntentId,r.payment_intent,r.paymentIntent,r.paymentIntentId,r.chargeId,r.paymentReference,r.reference,r.sourceReference,r.note].some(x=>typeof x==='string'&&refs.some(ref=>ref&&x.includes(ref)));

/** GET only; server-owned Stripe key never exposed. Refunds, unsettled/test charges and this CRM's own proposal checkout are held. */
export function verifyStripeCharge(charge:Row):VerifiedStripeReceipt|null {
  const balance=obj(charge.balance_transaction), meta=obj(charge.metadata);
  const chargeId=txt(charge.id),intent=txt(charge.payment_intent),balanceId=txt(balance.id);
  const amount=Number(charge.amount),fee=Number(balance.fee),net=Number(balance.net),created=Number(charge.created),captured=Number(balance.created);
  if(!/^ch_[A-Za-z0-9]+$/.test(chargeId)||!/^pi_[A-Za-z0-9]+$/.test(intent)||!/^txn_[A-Za-z0-9]+$/.test(balanceId)
    ||charge.livemode!==true||charge.paid!==true||charge.captured!==true||charge.status!=='succeeded'||charge.disputed!==false||charge.refunded!==false||Number(charge.amount_refunded)!==0||charge.currency!=='usd'||balance.currency!=='usd'
    ||meta.proposal_id||meta.deposit_id||!Number.isSafeInteger(amount)||amount<=0||!Number.isSafeInteger(fee)||fee<0||!Number.isSafeInteger(net)||net!==amount-fee||Number(balance.amount)!==amount||txt(balance.source)!==chargeId||!Number.isSafeInteger(created)||!Number.isSafeInteger(captured)||captured<created||captured<=0) return null;
  return {charge:chargeId,intent,balance:balanceId,amount,fee,net,capturedAt:new Date(captured*1000).toISOString()};
}

/** Pure review of one *already received* final historical payment. No checkout, deposit, new bank transaction,
 * new customer, status change, installation, payroll, warehouse or charge. Gross receipt and processor fee/net
 * are source evidence; an already-linked manual operation remains the one cash row. */
export function planHistoricalStripeReceipt(payload:Row,revision:number,args:Row,input:Input,source:VerifiedStripeReceipt,now=new Date()):HistoricalReceiptPlan {
  if(input.scope!==null||!['chatgpt','claude'].includes(input.source))return fail('forbidden','Only an owner-issued CRM connector can review historical receipts.');
  const mode=txt(args.mode),project=txt(args.project),invoice=txt(args.tintwiz_invoice_id),external=txt(args.tintwiz_project_id),share=txt(args.tintwiz_share_id),when=txt(args.source_paid_at),expected=usd(args.expected_amount);
  if(!['preview','apply'].includes(mode)||!project||project.length>80||!/^\d{4,20}$/.test(invoice)||!/^\d{4,20}$/.test(external)||!/^\d{4,20}$/.test(share)||!/(Z|[+-]\d{2}:\d{2})$/.test(when)||!Number.isFinite(Date.parse(when))||typeof args.expected_amount!=='number'||Math.abs(args.expected_amount*100-expected)>1e-6||expected<=0||source.charge!==txt(args.charge_id)||source.amount!==expected||Math.abs(Date.parse(when)-Date.parse(source.capturedAt))>120000||Date.parse(source.capturedAt)>now.getTime())return fail('source_mismatch','Exact TintWiz project and invoice, historical Stripe payment timestamp with offset, charge and gross amount must match verified provider evidence.');
  const active=rows(payload.orders),archived=rows(payload.archivedOrders),matches=active.filter(o=>txt(o.id)===project||txt(o.number).toLowerCase()===project.toLowerCase());
  if(matches.length!==1||archived.some(o=>txt(o.id)===txt(matches[0]?.id)||txt(o.number).toLowerCase()===project.toLowerCase()))return fail('ambiguous_project','Select a unique existing non-archived canonical project.');
  const found=matches[0],id=txt(found.id),refs=[source.charge,source.intent,source.balance];
  if(found.quickEntryDraft===true&&found.quickProjectImportedCompleted!==true)return fail('historical_draft','Use the owner-reviewed historical import workflow to match this draft before attaching a receipt.');
  const all=legacyProjectsIncludingArchive(payload),prior=rows(found.payments);
  const ids=sourceIdentities(found);const storedInvoice=txt(obj(found._tintWizHistory).invoiceId);if((ids.length&&ids.some(v=>v!==external&&v!==share))||(storedInvoice&&storedInvoice!==invoice))return fail('source_mismatch','The existing project carries a different historical source identity.');
  if(all.some(o=>txt(o.id)!==id&&sourceIdentities(o).some(v=>v===external||v===share)))return fail('source_project_collision','Another working or archived project already carries this exact source identity.');
  const proven=all.flatMap(o=>rows(o.payments).filter(p=>refMatches(p,refs)||txt(p.tintwizInvoiceId)===invoice).map(p=>({o,p})));
  if(proven.length){
    if(proven.length===1&&txt(proven[0].o.id)===id&&txt(proven[0].p.providerChargeId)===source.charge&&txt(proven[0].p.providerPaymentIntentId)===source.intent&&txt(proven[0].p.tintwizInvoiceId)===invoice&&txt(proven[0].p.tintwizProjectId)===external&&txt(proven[0].p.tintwizShareId)===share&&usd(proven[0].p.amount)===expected&&usd(found.paid)===prior.reduce((sum,p)=>sum+usd(p.amount),0))return {ok:true,changed:false,project_id:id,payment:proven[0].p,warnings:[],duplicate:true};
    return fail('duplicate_receipt','Provider charge, intent, balance transaction or invoice is already referenced on a different or ambiguous receipt.');
  }
  if(all.some(o=>refMatches(obj(o.stripe),refs)||refMatches(obj(o.kpOnline),refs)))return fail('duplicate_receipt','A CRM checkout or deposit already references this provider identity.');
  if(prior.length||Number(found.paid||0)!==0||obj(found.stripe).paid===true||obj(found.kpOnline).depositStatus==='paid')return fail('existing_payment','This project already has payment evidence. Reconcile the existing receipt, do not add another.');
  const date=laDate(Date.parse(source.capturedAt)),owner=teamOf(payload).find(p=>p.role==='owner');
  if(!owner)return fail('owner_not_found','No active owner in this workspace.');
  const clients=rows(payload.clients);if(!txt(found.clientId)||!clients.some(c=>txt(c.id)===txt(found.clientId)))return fail('missing_client','The existing project has no exact client identity.');
  const phone=(cid:unknown)=>txt(clients.find(c=>txt(c.id)===txt(cid))?.phone).replace(/\D/g,'').slice(-10),same=(o:Row)=>txt(o.clientId)===txt(found.clientId)||(phone(o.clientId).length===10&&phone(o.clientId)===phone(found.clientId));
  const warnings:string[]=[];
  for(const other of all.filter(o=>txt(o.id)!==id&&same(o))){
    if(rows(other.payments).some(p=>usd(p.amount)===expected&&txt(p.date).slice(0,10)===date)||usd(other.paid)===expected)return fail('possible_existing_payment','Another card of the same client already records this amount. Review the existing receipt first.');
    if(other.quickEntryDraft===true&&Number(other.paid||0)===0&&!rows(other.payments).length&&usd(other.historyPaid)===expected)warnings.push(`Separate unposted historical draft ${txt(other.number)||txt(other.id)} has a source-only amount; no receipt will be added there.`);
  }
  const finance=obj(payload.finance),manual=rows(finance.transactions),explicit=manual.filter(t=>refMatches(t,refs));
  if(explicit.length>1)return fail('duplicate_operation','Several operations reference this Stripe receipt. Reconcile them before adding anything.');
  const linked=explicit[0];
  if(linked&& (!txt(linked.id)||txt(linked.type)!=='income'||txt(linked.category)!=='client_payment'||Math.abs(usd(linked.amount))!==expected||txt(linked.date).slice(0,10)!==date||(txt(linked.orderId)&&txt(linked.orderId)!==id)))return fail('operation_conflict','Existing Stripe-referenced operation conflicts with selected project, date or amount.');
  if(manual.some(t=>t!==linked&&txt(t.type)==='income'&&(txt(t.orderId)===id||(!txt(t.orderId)&&Math.abs(usd(t.amount))===expected&&txt(t.date).slice(0,10)===date))))return fail('possible_existing_operation','An income row may cover this receipt without exact provider identity. Reconcile rather than create a second receipt.');
  const fields={project_id:id,invoice,external,share,date,source,when,linked:linked?txt(linked.id):null};
  const review_token=fingerprint('historical_stripe_receipt_review',{revision,fields,actor:input.actorUserId,source:input.source});
  const payment:Row={id:'pay_agent_'+fingerprint('historical_stripe_charge',{charge:source.charge}).slice(0,30),amount:expected/100,date,method:'card',note:`TintWiz invoice ${invoice} · confirmed Stripe receipt (historical final payment)`,accountId:linked?null:'fin_unallocated',confirmed:true,recordedBy:owner.id,recordedAt:now.toISOString(),confirmedBy:owner.id,confirmedAt:now.toISOString(),providerChargeId:source.charge,providerPaymentIntentId:source.intent,providerBalanceId:source.balance,tintwizInvoiceId:invoice,tintwizProjectId:external,tintwizShareId:share,providerCapturedAt:source.capturedAt,providerFee:source.fee/100,providerNet:source.net/100,...(linked?{existingFinanceOperationId:txt(linked.id)}:{})};
  const order={...found,paid:expected/100,paidAt:source.capturedAt,payments:[payment],updatedAt:now.toISOString(),timeline:[...rows(found.timeline),{at:now.toISOString(),by:owner.id,key:'ai_gateway_historical_receipt',note:`Историческая оплата $${(expected/100).toFixed(2)} подтверждена Stripe; статус, склад, зарплата и КП не изменены.`}]};
  const next:Row={...payload,orders:active.map(o=>o===found?order:o),...(linked?{finance:{...finance,transactions:manual.map(t=>t===linked?{...t,orderId:id}:t)}}:{})};
  if(mode==='preview')return {ok:true,changed:false,project_id:id,payment,review_token,warnings};
  if(args.confirm!==true||txt(args.review_token)!==review_token)return fail('review_required','Fresh exact preview and explicit owner confirmation are required.');
  return {ok:true,changed:true,project_id:id,payment,warnings,payload:next};
}

export async function reconcileCrmHistoricalStripeReceipt(args:Row,input:Input):Promise<HistoricalReceiptPlan>{
  if(input.scope!==null||!['chatgpt','claude'].includes(input.source))return fail('forbidden','Only an owner-issued CRM connector can review historical receipts.');
  const charge=txt(args.charge_id);if(!/^ch_[A-Za-z0-9]{6,100}$/.test(charge))return fail('invalid_payload','An exact Stripe charge id is required.');
  const key=await getStripeSecretKey();if(!key||!key.includes('_live_'))return fail('stripe_unavailable','Live Stripe receipt verification is not configured.');
  let source:VerifiedStripeReceipt|null=null;
  try{const response=await fetch(`https://api.stripe.com/v1/charges/${encodeURIComponent(charge)}?expand%5B%5D=balance_transaction`,{method:'GET',headers:{Authorization:`Bearer ${key}`},cache:'no-store'});if(response.ok)source=verifyStripeCharge(await response.json() as Row);}catch{return fail('stripe_unavailable','Cannot verify the historical Stripe charge.');}
  if(!source)return fail('unverified_receipt','Charge is not verified as captured, nonrefunded, undisputed USD historical payment.');
  // A charge already assigned to a CRM online deposit is never a separate historical receipt.
  const references=[source.charge,source.intent,source.balance];
  return prisma.$transaction(async tx=>{
  const deposit=await tx.deposit.findFirst({where:{OR:references.map(ref=>({payment_reference:{contains:ref}}))},select:{deposit_id:true}});
  if(deposit)return fail('existing_deposit','This provider reference already belongs to a CRM deposit. Reconcile that record instead.');
  const bank=await tx.bankTransaction.findFirst({where:{removed_at:null,OR:references.map(ref=>({note:{contains:ref}}))},select:{transaction_id:true}});
  if(bank)return fail('existing_bank_reference','A bank operation already references this provider identity; reconcile it first.');
  const archive=await tx.legacyWorkspace.findUnique({where:{workspace_id:'tintwiz-history'},select:{payload:true}});
  if(archive){const rawEntries=obj(archive.payload).entries;const entries=rows(rawEntries);if(!Array.isArray(rawEntries)||entries.length!==rawEntries.length||entries.some(e=>!e.order||typeof e.order!=='object'||Array.isArray(e.order)))return fail('invalid_archive','Cannot verify the isolated historical archive; no receipt written.');const ids=[txt(args.tintwiz_project_id),txt(args.tintwiz_share_id)];if(entries.some(e=>sourceIdentities(obj(e.order)).some(v=>ids.includes(v))||rows(obj(e.order).payments).some(p=>refMatches(p,references)||txt(p.tintwizInvoiceId)===txt(args.tintwiz_invoice_id))))return fail('isolated_history_collision','The isolated source archive already contains this project or receipt. Reconcile the existing historical record.');}
  const workspace=await tx.legacyWorkspace.findUnique({where:{workspace_id:'primary'},select:{payload:true,revision:true}});if(!workspace||!workspace.payload||typeof workspace.payload!=='object'||Array.isArray(workspace.payload))return fail('workspace_not_initialized','CRM workspace is not initialized.');
  const plan=planHistoricalStripeReceipt(workspace.payload as Row,workspace.revision,args,input,source!);
  if(!plan.ok||!plan.changed)return plan;
  const write=await tx.legacyWorkspace.updateMany({where:{workspace_id:'primary',revision:workspace.revision},data:{payload:plan.payload as Prisma.InputJsonValue,revision:{increment:1},updated_by:input.actorUserId}});
  if(write.count!==1)return fail('revision_conflict','CRM changed after preview; review again.');
  return {ok:true,changed:true,project_id:plan.project_id,payment:plan.payment,warnings:plan.warnings};
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
}
