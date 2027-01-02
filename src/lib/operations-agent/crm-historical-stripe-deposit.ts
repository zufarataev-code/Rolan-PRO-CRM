import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ROLE_CODES } from "@/lib/auth/constants";
import { getStripeSecretKey } from "@/features/payments/stripe-settings";
import { legacyProjectsIncludingArchive } from "@/features/legacy-crm/project-archive";
import { buildOperationsRequestFingerprint as fingerprint } from "./idempotency";
import { teamOf } from "./crm-tasks";
import { verifyStripeCharge, type VerifiedStripeReceipt } from "./crm-historical-stripe-receipt";

type Row = Record<string, unknown>;
type Input = { actorUserId: string; scope: string[] | null; source: string; roles: readonly string[] };
type VerifiedDeposit = VerifiedStripeReceipt & { payerEmails: string[]; checkoutProposalId?: string };
const rows = (x: unknown): Row[] => Array.isArray(x) ? x.filter((v): v is Row => !!v && typeof v === "object" && !Array.isArray(v)) : [];
const isRow = (x: unknown): x is Row => !!x && typeof x === "object" && !Array.isArray(x);
const obj = (x: unknown): Row => isRow(x) ? x : {};
const validOptionalRows = (x:unknown) => x === undefined || (Array.isArray(x) && x.every(isRow));
const validOrder = (o:Row) => !!txt(o.id) && validOptionalRows(o.payments) && [o.stripe,o.kpOnline,o._tintWizHistory,o.historyArchive,o.historicalExternalDepositEvidence].every(x=>x == null || isRow(x));
const txt = (x: unknown) => typeof x === "string" ? x.trim() : "";
const email = (x: unknown) => txt(x).toLowerCase();
const usd = (x: unknown) => Number.isFinite(Number(x)) ? Math.round(Number(x) * 100) : NaN;
const money = (x: unknown) => typeof x === "number" && Number.isSafeInteger(usd(x)) && Math.abs(x * 100 - usd(x)) < 1e-6 && x > 0;
const fail = (code: string, message: string) => ({ ok: false as const, code, message });
const laDate = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
const isOwner = (input: Input) => input.scope === null && input.roles.includes(ROLE_CODES.AI_SERVICE) && ["chatgpt", "claude"].includes(input.source);
const evidenceOf = (o: Row) => obj(o.historicalExternalDepositEvidence);
const sourceIdentities = (o: Row) => [o._wizCode, obj(o._tintWizHistory).internalCode, obj(o._tintWizHistory).shareCode, obj(o.historyArchive).internalCode, obj(o.historyArchive).shareCode, evidenceOf(o).tintwizProjectId, evidenceOf(o).tintwizShareId].map(txt).filter(Boolean);
const refMatches = (r: Row, refs: string[]) => [r.providerChargeId,r.providerPaymentIntentId,r.providerBalanceId,r.stripeChargeId,r.stripePaymentIntentId,r.payment_intent,r.paymentIntent,r.paymentIntentId,r.chargeId,r.paymentReference,r.reference,r.sourceReference,r.note].some(x => typeof x === "string" && refs.some(ref => ref && x.includes(ref)));
const proposalMatches = (o: Row, id: string) => [evidenceOf(o).tintwizProposalId, obj(o._tintWizHistory).proposalId, obj(o.historyArchive).proposalId].map(txt).includes(id);
const refsOf = (r: VerifiedDeposit) => [r.charge, r.intent, r.balance];
const early = new Set(["new","consultation_scheduled","consultation_done","measurement_scheduled","measurement_done","proposal_sent"]);
export type HistoricalDepositPlan = ReturnType<typeof fail> | { ok: true; changed: boolean; project_id: string; payment: Row; payments?: Row[]; external_evidence: Row; review_token?: string; duplicate?: boolean; warnings: string[]; payload?: Row };

/** Read-only Stripe verification, additionally requiring the actual fully captured gross and a
 * payer email. All supplied provider emails must match the active CRM customer; a receipt sent
 * to another person is ambiguous even when the billing email matches. */
export function verifyStripeDepositCharge(charge: Row): VerifiedDeposit | null {
  const verified = verifyStripeCharge(charge);
  if (!verified || Number(charge.amount_captured) !== verified.amount) return null;
  const payerEmails = [...new Set([email(obj(charge.billing_details).email),email(charge.receipt_email)].filter(Boolean))].sort();
  if (!payerEmails.length || payerEmails.some(e => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))) return null;
  return { ...verified, payerEmails };
}

/** A provider Checkout session is independently retrieved via the captured PaymentIntent.
 * Its paid line item must identify the exact external proposal and exact captured gross.
 * This is never inferred from a customer name, description supplied by the caller, or a 50% amount. */
export function verifyCheckoutDepositProposal(intent:Row, session:Row, receipt:VerifiedDeposit):string|null {
  const reference=txt(obj(intent.payment_details).order_reference), items=obj(session.line_items), lines=rows(items.data);
  if(intent.id!==receipt.intent || intent.livemode!==true || intent.status!=="succeeded" || intent.currency!=="usd" ||
     intent.amount_received!==receipt.amount || !/^cs_live_[A-Za-z0-9]+$/.test(reference) || session.id!==reference ||
     session.livemode!==true || session.mode!=="payment" || session.status!=="complete" || session.payment_status!=="paid" ||
     session.payment_intent!==receipt.intent || session.currency!=="usd" || session.amount_total!==receipt.amount ||
     items.has_more!==false || !Array.isArray(items.data) || items.data.length!==1 || lines.length!==1 ||
     lines[0].currency!=="usd" || lines[0].quantity!==1 || lines[0].amount_total!==receipt.amount) return null;
  return /^Rolan PRO - Deposit for Proposal (\d{4,20})$/.exec(txt(lines[0].description))?.[1]??null;
}
const normalizedPhone=(v:unknown)=>{const p=txt(v).replace(/\D/g,"");return p.length===11&&p[0]==="1"?p.slice(1):p;};
const normalizedSite=(v:unknown)=>txt(v).toLowerCase().replace(/[^a-z0-9]+/g," ").trim();

/** Explicit owner review of an original archived contact row, solely for an already-paid
 * single deposit. Provider-to-proposal plus exact canonical phone/site and one matching
 * aggregate are required. A real nonmatching client email is NEVER overridden. */
function reviewedArchiveBinding(args:Row, first:VerifiedDeposit, found:Row, client:Row, all:Row[], clients:Row[], proposal:string) {
  if(args.review_archived_source!==true)return null;
  const payer=email(args.source_payer_email),contactCode=txt(args.source_contact_code),archiveRef=txt(args.source_archive_ref),
    phone=normalizedPhone(args.source_contact_phone),site=normalizedSite(args.source_site_address),clientEmail=email(client.email);
  if((clientEmail!==""&&clientEmail!=="no@no.com") || args.source_contact_email_absent!==true ||
     !/^\d{4,20}$/.test(contactCode) || !/^[A-Za-z0-9:_-]{10,160}$/.test(archiveRef) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payer) ||
     first.checkoutProposalId!==proposal || first.payerEmails.length!==1 || first.payerEmails[0]!==payer ||
     !/^\d{10}$/.test(phone) || phone!==normalizedPhone(client.phone) || !site || site!==normalizedSite(found.address)) return null;
  // Other projects of the same contact are allowed, but an already-paid competing card with
  // the same amount or provider/source identity must be resolved before any write.
  for(const other of all.filter(o=>o!==found)) {
    const otherClient=clients.find(c=>txt(c.id)===txt(other.clientId));
    const same=txt(other.clientId)===txt(found.clientId)||phone===normalizedPhone(otherClient?.phone)||site===normalizedSite(other.address);
    if(same&&(usd(other.paid)===first.amount||rows(other.payments).some(p=>usd(p.amount)===first.amount&&txt(p.date).slice(0,10)===laDate(Date.parse(first.capturedAt))))) return null;
  }
  return {kind:"owner_reviewed_archive_and_provider_checkout",archiveRef,sourceContactCode:contactCode,providerCheckoutProposalId:proposal,
    contactSiteFingerprint:fingerprint("archived_contact_site",{phone,site}),payerEmailFingerprint:fingerprint("provider_payer_email",{payer})};
}

/** First external deposit only. Accepted source proposal is an owner-reviewed historical fact,
 * never a signature or approval of the unrelated canonical CRM draft. The actual payment is
 * recorded on the existing order; operational fields (including depositReceived, kpOnline,
 * status, schedules and procurement) are intentionally untouched. */
export function planHistoricalStripeDeposit(payload: Row, revision: number, args: Row, input: Input, source: VerifiedDeposit, now = new Date(), settlement?: VerifiedDeposit): HistoricalDepositPlan {
  if (args.reconcile_existing === true) return planExistingHistoricalPaid(payload, revision, args, input, source, settlement, now);
  if(args.review_archived_source===true)return fail("archive_source_review_required","This archive review cannot add a previously unrecorded payment.");
  if (!isOwner(input)) return fail("forbidden", "Only an owner-issued connector can reconcile a historical deposit.");
  const mode = txt(args.mode), project = txt(args.project), external = txt(args.tintwiz_project_id),
    share = txt(args.tintwiz_share_id), proposal = txt(args.tintwiz_proposal_id), when = txt(args.source_paid_at),
    expected = usd(args.expected_amount), approved = usd(args.source_approved_total);
  if (!["preview","apply"].includes(mode) || !project || project.length > 80 ||
      ![external,share,proposal].every(v => /^\d{4,20}$/.test(v)) ||
      args.source_proposal_status !== "approved" || args.source_payment_kind !== "deposit" || args.tintwiz_invoice_id != null ||
      !money(args.expected_amount) || !money(args.source_approved_total) || approved <= expected ||
      !/(Z|[+-]\d{2}:\d{2})$/.test(when) || !Number.isFinite(Date.parse(when)) ||
      source.charge !== txt(args.charge_id) || source.amount !== expected ||
      !Number.isFinite(Date.parse(source.capturedAt)) || Math.abs(Date.parse(when)-Date.parse(source.capturedAt)) > 120000 ||
      Date.parse(source.capturedAt) > now.getTime() || laDate(Date.parse(when)) !== laDate(Date.parse(source.capturedAt)))
    return fail("source_mismatch", "Require exact TintWiz project, share and approved proposal (not invoice), partial gross, historical paid timestamp with offset and matching captured Stripe charge.");
  const active = rows(payload.orders), archived = rows(payload.archivedOrders);
  if (!Array.isArray(payload.orders) || active.length !== payload.orders.length ||
      (payload.archivedOrders !== undefined && (!Array.isArray(payload.archivedOrders) || archived.length !== payload.archivedOrders.length)))
    return fail("invalid_workspace", "Cannot safely check project identity.");
  const matches = active.filter(o => txt(o.id) === project || txt(o.number).toLowerCase() === project.toLowerCase());
  if (matches.length !== 1 || archived.some(o => txt(o.id) === txt(matches[0]?.id) || txt(o.number).toLowerCase() === project.toLowerCase()))
    return fail("ambiguous_project", "Select a unique existing active project.");
  const found = matches[0], id = txt(found.id), refs = refsOf(source), prior = rows(found.payments);
  const rawAll = [...active,...archived];
  if (rawAll.some(o=>!validOrder(o)) || new Set(rawAll.map(o=>txt(o.id))).size !== rawAll.length)
    return fail("invalid_workspace","Global provider/source duplicate check cannot safely read all working and archived records.");
  const all = legacyProjectsIncludingArchive(payload);
  const clients = rows(payload.clients), matchedClients = clients.filter(c => txt(c.id) === txt(found.clientId));
  if (!Array.isArray(payload.clients) || clients.length !== payload.clients.length || !txt(found.clientId) || matchedClients.length !== 1 || matchedClients[0].active === false || matchedClients[0].archived === true || !email(matchedClients[0].email)) return fail("missing_client", "An exact active CRM client with email is required.");
  const clientEmail = email(matchedClients[0].email);
  if (!source.payerEmails.length || source.payerEmails.some(v => v !== clientEmail)) return fail("payer_mismatch", "Verified Stripe payer email does not match the active CRM client.");
  const ids = sourceIdentities(found);
  if (ids.some(v => v !== external && v !== share) || [evidenceOf(found).tintwizProposalId,obj(found._tintWizHistory).proposalId,obj(found.historyArchive).proposalId].map(txt).filter(Boolean).some(v => v !== proposal))
    return fail("source_mismatch", "Existing historical project or proposal has another source identity.");
  if (all.some(o => txt(o.id) !== id && (sourceIdentities(o).some(v => v === external || v === share) || proposalMatches(o,proposal))))
    return fail("source_project_collision", "Another working or archived project carries this source identity.");
  const date = laDate(Date.parse(source.capturedAt)), earlierEvidence = evidenceOf(found);
  if (found.payments !== undefined && (!Array.isArray(found.payments) || prior.length !== found.payments.length)) return fail("invalid_workspace", "Existing payment list cannot be verified.");
  const proven = all.flatMap(o => rows(o.payments).filter(p => refMatches(p,refs) || txt(p.tintwizProposalId) === proposal).map(p => ({o,p})));
  if (proven.length) {
    const p = proven[0].p;
    if (proven.length === 1 && txt(proven[0].o.id) === id && p.kind === "deposit" && p.providerChargeId === source.charge &&
        p.providerPaymentIntentId === source.intent && p.providerBalanceId === source.balance && p.tintwizProjectId === external &&
        p.tintwizShareId === share && p.tintwizProposalId === proposal && usd(p.amount) === expected && p.date === date &&
        usd(earlierEvidence.approvedTotal) === approved && earlierEvidence.tintwizProposalId === proposal && earlierEvidence.providerChargeId === source.charge &&
        usd(found.paid) === prior.reduce((sum,payment) => sum + usd(payment.amount),0))
      return { ok:true, changed:false,project_id:id,payment:p,external_evidence:earlierEvidence,warnings:[],duplicate:true };
    return fail("duplicate_receipt", "Provider reference or accepted source proposal already belongs to another or ambiguous receipt.");
  }
  if (all.some(o => refMatches(obj(o.stripe),refs) || refMatches(obj(o.kpOnline),refs) || refMatches(evidenceOf(o),refs))) return fail("duplicate_receipt", "Provider reference already belongs to checkout, deposit or historical evidence.");
  if (found.quickEntryDraft === true || !early.has(txt(found.status)) || txt(found.proposalAcceptedAt) || txt(obj(found.kpOnline).signedAt) ||
      found.depositReceived === true || found.depositWaivedAt || found.paymentTerms === "after_completion" || obj(found.stripe).paid === true || obj(found.kpOnline).depositStatus === "paid")
    return fail("operational_review_required", "This stage, payment terms, accepted CRM proposal or operational state needs separate reconciliation.");
  if (prior.length || Number(found.paid || 0) !== 0 || Object.keys(earlierEvidence).length) return fail("existing_payment", "Only the first deposit can use this importer; reconcile existing payment evidence.");
  const owner = teamOf(payload).find(p => p.role === "owner");
  if (!owner) return fail("owner_not_found", "No active owner in the workspace.");
  const phone = (cid: unknown) => txt(clients.find(c => txt(c.id) === txt(cid))?.phone).replace(/\D/g,"").slice(-10);
  const same = (o: Row) => txt(o.clientId) === txt(found.clientId) || (phone(o.clientId).length === 10 && phone(o.clientId) === phone(found.clientId)) || email(clients.find(c => txt(c.id) === txt(o.clientId))?.email) === clientEmail;
  const warnings = ["External approval evidence only. The CRM proposal, price, deposit flag and production readiness remain unchanged; owner must reconcile the contract and scope before scheduling."];
  for (const other of all.filter(o => txt(o.id) !== id && same(o))) {
    if (rows(other.payments).some(p => usd(p.amount) === expected && txt(p.date).slice(0,10) === date) || usd(other.paid) === expected) return fail("possible_existing_payment", "Another card of the same customer already has this amount.");
    if (other.quickEntryDraft === true && Number(other.paid || 0) === 0 && !rows(other.payments).length && usd(other.historyPaid) === expected)
      warnings.push("A separate unposted historical draft carries this source-only amount; it is not changed.");
  }
  const finance = obj(payload.finance), manual = rows(finance.transactions), explicit = manual.filter(t => refMatches(t,refs));
  if (finance.transactions !== undefined && (!Array.isArray(finance.transactions) || manual.length !== finance.transactions.length)) return fail("invalid_workspace", "Finance operations cannot be checked.");
  if (explicit.length > 1) return fail("duplicate_operation", "More than one finance operation references the Stripe receipt.");
  const linked = explicit[0];
  if (linked && (!txt(linked.id) || linked.type !== "income" || linked.category !== "client_payment" || usd(linked.amount) !== expected ||
      txt(linked.date).slice(0,10) !== date || (txt(linked.orderId) && txt(linked.orderId) !== id))) return fail("operation_conflict", "Existing provider-linked finance row conflicts with project, date or gross.");
  if (manual.some(t => t !== linked && t.type === "income" && (txt(t.orderId) === id || (!txt(t.orderId) && usd(t.amount) === expected && txt(t.date).slice(0,10) === date))))
    return fail("possible_existing_operation", "An income row may cover this payment without exact provider identity; review instead of duplicating.");
  const estimateRevenue = obj(found.projectEstimateSnapshot).revenue;
  const canonicalPrice = typeof estimateRevenue === "number" && estimateRevenue > 0 ? usd(estimateRevenue) : NaN;
  const priceReviewRequired = !Number.isFinite(canonicalPrice) || canonicalPrice !== approved;
  if (priceReviewRequired) warnings.push("External approved total differs from (or cannot be matched to) the current estimate. External total and remaining balance are evidence; CRM estimate was not overwritten.");
  const fields = {project:id,external,share,proposal,date,source,when,expected,approved,canonicalPrice:Number.isFinite(canonicalPrice)?canonicalPrice:null,linked:linked?txt(linked.id):null};
  const review_token = fingerprint("historical_stripe_deposit_review",{revision,fields,actor:input.actorUserId,source:input.source});
  const external_evidence: Row = {
    source:"tintwiz",kind:"approved_external_proposal",status:"approved",tintwizProjectId:external,tintwizShareId:share,tintwizProposalId:proposal,
    approvedTotal:approved/100,depositAmount:expected/100,remainingAfterDeposit:(approved-expected)/100,currency:"USD",
    canonicalEstimateTotal:Number.isFinite(canonicalPrice)?canonicalPrice/100:null,priceReviewRequired,operationalHold:true,
    sourcePaidAt:when,providerCapturedAt:source.capturedAt,providerChargeId:source.charge,providerPaymentIntentId:source.intent,providerBalanceId:source.balance,
    providerClientEmailMatched:true,reviewedBy:owner.id,reviewedAt:now.toISOString(),
  };
  const payment: Row = {
    id:"pay_agent_"+fingerprint("historical_stripe_charge",{charge:source.charge}).slice(0,30),kind:"deposit",amount:expected/100,date,method:"card",
    note:"TintWiz approved proposal "+proposal+" · historical Stripe deposit",confirmed:true,accountId:linked?null:"fin_unallocated",
    recordedBy:owner.id,recordedAt:now.toISOString(),confirmedBy:owner.id,confirmedAt:now.toISOString(),
    providerChargeId:source.charge,providerPaymentIntentId:source.intent,providerBalanceId:source.balance,providerCapturedAt:source.capturedAt,
    providerFee:source.fee/100,providerNet:source.net/100,tintwizProjectId:external,tintwizShareId:share,tintwizProposalId:proposal,
    ...(linked?{existingFinanceOperationId:txt(linked.id)}:{}),
  };
  if (mode === "preview") return {ok:true,changed:false,project_id:id,payment,external_evidence,review_token,warnings};
  if (args.confirm !== true || txt(args.review_token) !== review_token) return fail("review_required", "Fresh exact preview and explicit owner confirmation are required.");
  const order: Row = {...found,paid:expected/100,payments:[payment],historicalExternalDepositEvidence:external_evidence,updatedAt:now.toISOString(),
    timeline:[...rows(found.timeline),{at:now.toISOString(),by:owner.id,key:"ai_gateway_historical_deposit",note:"Исторический аванс $"+(expected/100).toFixed(2)+" подтверждён Stripe. Внешнее согласованное КП сохранено как доказательство; внутреннее КП, цена и операционный статус не менялись."}]};
  const next: Row = {...payload,orders:active.map(o=>o===found?order:o),...(linked?{finance:{...finance,transactions:manual.map(t=>t===linked?{...t,orderId:id}:t)}}:{})};
  return {ok:true,changed:true,project_id:id,payment,external_evidence,warnings,payload:next};
}

/** Convert an existing imported payment summary into verified dated receipts. The sum
 * never increases and no money is collected, transferred, or posted to a new account.
 * Work dates, approvals, payroll and stock are not changed by payment reconciliation. */
export function planExistingHistoricalPaid(payload: Row, revision: number, args: Row, input: Input, first: VerifiedDeposit, settlement?: VerifiedDeposit, now = new Date()): HistoricalDepositPlan {
  if (!isOwner(input)) return fail("forbidden", "Only an owner-issued connector can reconcile existing payment history.");
  const project=txt(args.project), external=txt(args.tintwiz_project_id), share=txt(args.tintwiz_share_id), proposal=txt(args.tintwiz_proposal_id), invoice=txt(args.tintwiz_invoice_id);
  const expected=usd(args.expected_existing_paid), total=usd(args.source_approved_total);
  const receipts=[first,...(settlement?[settlement]:[])];
  const when=txt(args.source_paid_at), secondWhen=txt(args.settlement_paid_at);
  const matchesTime=(r:VerifiedDeposit,t:string)=>/(Z|[+-]\d{2}:\d{2})$/.test(t)&&Number.isFinite(Date.parse(t))&&Math.abs(Date.parse(t)-Date.parse(r.capturedAt))<=120000&&laDate(Date.parse(t))===laDate(Date.parse(r.capturedAt))&&Date.parse(r.capturedAt)<=now.getTime();
  if (!["preview","apply"].includes(txt(args.mode)) || !project || ![external,share,proposal].every(v=>/^\d{4,20}$/.test(v)) ||
      args.source_proposal_status!=="approved" || args.source_payment_kind!=="deposit" ||
      !money(args.expected_existing_paid)||!money(args.source_approved_total)||!money(args.expected_amount)||first.charge!==txt(args.charge_id)||first.amount!==usd(args.expected_amount)||!matchesTime(first,when)||
      !(total>first.amount)||expected!==receipts.reduce((sum,r)=>sum+r.amount,0)||expected>total||
      (!!settlement !== !!txt(args.settlement_charge_id)) ||
      (settlement && (!/^\d{4,20}$/.test(invoice)||!money(args.settlement_amount)||settlement.charge!==txt(args.settlement_charge_id)||settlement.amount!==usd(args.settlement_amount)||!matchesTime(settlement,secondWhen)||Date.parse(settlement.capturedAt)<=Date.parse(first.capturedAt)||expected!==total)) ||
      (!settlement && (invoice||args.settlement_amount!=null||secondWhen)))
    return fail("source_mismatch","Require exact source identities, actual first deposit and complete captured receipt evidence matching the existing aggregate.");
  const refs=receipts.flatMap(refsOf);
  if(new Set(refs).size!==refs.length)return fail("duplicate_receipt","Provider identities must be distinct.");
  const active=rows(payload.orders),archived=rows(payload.archivedOrders),all=[...active,...archived];
  if(!Array.isArray(payload.orders)||active.length!==payload.orders.length||(payload.archivedOrders!==undefined&&(!Array.isArray(payload.archivedOrders)||archived.length!==payload.archivedOrders.length))||all.some(o=>!validOrder(o))||new Set(all.map(o=>txt(o.id))).size!==all.length)return fail("invalid_workspace","Cannot safely check all project identities.");
  const found=active.find(o=>txt(o.id)===project);
  if(!found||active.filter(o=>txt(o.id)===project).length!==1||archived.some(o=>txt(o.id)===project))return fail("ambiguous_project","Select exact existing active project ID.");
  const clients=rows(payload.clients),client=clients.filter(c=>txt(c.id)===txt(found.clientId));
  if(!Array.isArray(payload.clients)||clients.length!==payload.clients.length||client.length!==1||client[0].active===false||client[0].archived===true)return fail("missing_client","Exact active CRM client required.");
  const ids=sourceIdentities(found), clientEmail=email(client[0].email), confirmedEmail=email(args.source_payer_email);
  if(ids.some(v=>v!==external&&v!==share)||[evidenceOf(found).tintwizProposalId,obj(found._tintWizHistory).proposalId,obj(found.historyArchive).proposalId].map(txt).filter(Boolean).some(v=>v!==proposal))
    return fail("source_mismatch","Existing source identity conflicts.");
  // An imported record lacking email requires exact stored TintWiz identity AND explicit
  // source payer email, verified against every provider receipt. Never rewrite the contact.
  const archiveBinding=!settlement?reviewedArchiveBinding(args,first,found,client[0],all,clients,proposal):null;
  if(args.review_archived_source===true&&!archiveBinding)return fail("archive_source_review_required","Require explicit archived source contact, exact phone and site, independently verified paid Checkout proposal, and no competing paid card. Real contact emails cannot be overridden.");
  const targetEmail=archiveBinding?confirmedEmail:clientEmail||(ids.includes(external)&&confirmedEmail);
  if(!targetEmail||!receipts.every(r=>r.payerEmails.length&&r.payerEmails.every(e=>e===targetEmail))||(confirmedEmail&&confirmedEmail!==targetEmail))
    return fail("payer_mismatch","Verify payer against existing client or exact imported source identity and reviewed source email.");
  if(all.some(o=>o!==found&&(sourceIdentities(o).some(v=>v===external||v===share)||proposalMatches(o,proposal)||rows(o.payments).some(p=>refMatches(p,refs)||txt(p.tintwizProposalId)===proposal)||refMatches(obj(o.stripe),refs)||refMatches(obj(o.kpOnline),refs)||refMatches(evidenceOf(o),refs)||rows(evidenceOf(o).verifiedReceipts).some(p=>refMatches(p,refs)))))
    return fail("source_project_collision","Another project already contains the source identity or provider receipt.");
  const prior=rows(found.payments), previous=evidenceOf(found);
  const fields={project,external,share,proposal,invoice,expected,total,receipts,when,secondWhen,targetEmail,...(archiveBinding?{archiveBinding}:{})};
  const projectFingerprint=fingerprint("existing_paid_fields",fields);
  if(previous.existingPaidReconciled===true&&previous.reconciliationFingerprint===projectFingerprint&&prior.length===receipts.length&&prior.every(p=>receipts.some(r=>p.providerChargeId===r.charge&&usd(p.amount)===r.amount))&&usd(found.paid)===expected)
    return {ok:true,changed:false,duplicate:true,project_id:project,payment:prior[0],payments:prior,external_evidence:previous,warnings:[]};
  if(found.quickEntryDraft===true||prior.length||Object.keys(previous).length||usd(found.paid)!==expected||found.paymentTerms==="after_completion"||found.depositWaivedAt||obj(found.stripe).paid===true||obj(found.kpOnline).depositStatus==="paid")
    return fail("existing_payment_conflict","This action only reconciles an unchanged imported aggregate with no individual payment rows or conflicting checkout.");
  const last=receipts[receipts.length-1];
  if(!txt(found.paidAt)||!Number.isFinite(Date.parse(txt(found.paidAt)))||laDate(Date.parse(txt(found.paidAt)))!==laDate(Date.parse(last.capturedAt)))
    return fail("existing_payment_conflict","Existing aggregate payment date does not match the final source receipt.");
  const finance=obj(payload.finance),manual=rows(finance.transactions);
  if(finance.transactions!==undefined&&(!Array.isArray(finance.transactions)||manual.length!==finance.transactions.length))return fail("invalid_workspace","Finance rows cannot be checked.");
  if(manual.some(t=>refMatches(t,refs)||(t.type==="income"&&(txt(t.orderId)===project||(!txt(t.orderId)&&receipts.some(r=>usd(t.amount)===r.amount&&txt(t.date).slice(0,10)===laDate(Date.parse(r.capturedAt))))))))
    return fail("possible_existing_operation","Existing finance operation may cover these receipts; reconcile the link first.");
  const owner=teamOf(payload).find(p=>p.role==="owner");if(!owner)return fail("owner_not_found","No active owner.");
  const review_token=fingerprint("existing_paid_review",{revision,fields,priorPaid:found.paid,paidAt:found.paidAt,depositReceivedAt:found.depositReceivedAt,actor:input.actorUserId,source:input.source});
  const payments=receipts.map((r,i):Row=>({id:"pay_agent_"+fingerprint("historical_stripe_charge",{charge:r.charge}).slice(0,30),kind:i?"final":"deposit",amount:r.amount/100,date:laDate(Date.parse(r.capturedAt)),method:"card",confirmed:true,note:i?"TintWiz historical final payment":"TintWiz historical deposit",accountId:"fin_unallocated",recordedBy:owner.id,recordedAt:now.toISOString(),confirmedBy:owner.id,confirmedAt:now.toISOString(),providerChargeId:r.charge,providerPaymentIntentId:r.intent,providerBalanceId:r.balance,providerCapturedAt:r.capturedAt,providerFee:r.fee/100,providerNet:r.net/100,tintwizProjectId:external,tintwizShareId:share,tintwizProposalId:proposal,...(invoice?{tintwizInvoiceId:invoice}:{})}));
  const external_evidence:Row={source:"tintwiz",kind:"approved_external_proposal",status:"approved",existingPaidReconciled:true,reconciliationFingerprint:projectFingerprint,...(archiveBinding?{reviewedArchivedSource:archiveBinding}:{}),tintwizProjectId:external,tintwizShareId:share,tintwizProposalId:proposal,...(invoice?{tintwizInvoiceId:invoice}:{}),approvedTotal:total/100,depositAmount:first.amount/100,remainingAfterDeposit:(total-first.amount)/100,currency:"USD",sourcePaidAt:when,providerCapturedAt:first.capturedAt,providerChargeId:first.charge,providerPaymentIntentId:first.intent,providerBalanceId:first.balance,verifiedReceipts:payments.map(p=>({providerChargeId:p.providerChargeId,providerPaymentIntentId:p.providerPaymentIntentId,providerBalanceId:p.providerBalanceId,amount:p.amount,date:p.date})),reviewedBy:owner.id,reviewedAt:now.toISOString(),operationalHold:true};
  const warnings=["Existing paid total is unchanged. Historical receipt dates replace the aggregate date for reporting. Internal price, status, schedules, payroll and stock are untouched."];
  if(args.mode==="preview")return {ok:true,changed:false,project_id:project,payment:payments[0],payments,external_evidence,review_token,warnings};
  if(args.confirm!==true||txt(args.review_token)!==review_token)return fail("review_required","Fresh exact preview and explicit owner confirmation required.");
  const order={...found,payments,paid:expected/100,depositReceivedAt:first.capturedAt,historicalExternalDepositEvidence:external_evidence,updatedAt:now.toISOString(),timeline:[...rows(found.timeline),{at:now.toISOString(),by:owner.id,key:"ai_gateway_historical_deposit",note:"Сверены даты исторических оплат Stripe без увеличения общей оплаты."}]};
  return {ok:true,changed:true,project_id:project,payment:payments[0],payments,external_evidence,warnings,payload:{...payload,orders:active.map(o=>o===found?order:o)}};
}

/** The source charge is read using existing server credentials and checked against canonical
 * Deposit, bank and isolated archive identities before one serializable workspace write. */
export async function reconcileCrmHistoricalStripeDeposit(args: Row, input: Input): Promise<HistoricalDepositPlan> {
  if (!isOwner(input)) return fail("forbidden", "Only an owner-issued connector can reconcile a historical deposit.");
  const charge = txt(args.charge_id);
  if (!/^ch_[A-Za-z0-9]{6,100}$/.test(charge)) return fail("invalid_payload", "An exact Stripe charge id is required.");
  const key = await getStripeSecretKey();
  if (!key || !key.includes("_live_")) return fail("stripe_unavailable", "Live Stripe receipt verification is not configured.");
  let source: VerifiedDeposit | null = null;
  try {
    const response = await fetch("https://api.stripe.com/v1/charges/"+encodeURIComponent(charge)+"?expand%5B%5D=balance_transaction",{method:"GET",headers:{Authorization:"Bearer "+key},cache:"no-store"});
    if (response.ok) source = verifyStripeDepositCharge(await response.json() as Row);
  } catch { return fail("stripe_unavailable","Cannot verify the Stripe charge."); }
  if (!source) return fail("unverified_receipt","Charge is not verified as fully captured, nonrefunded, undisputed live USD payment with payer email.");
  if(args.review_archived_source===true) {
    if(args.reconcile_existing!==true || txt(args.settlement_charge_id))return fail("archive_source_review_required","Archived source review is only available for an existing single paid deposit.");
    try {
      const headers={Authorization:"Bearer "+key};
      const response=await fetch("https://api.stripe.com/v1/payment_intents/"+encodeURIComponent(source.intent),{method:"GET",headers,cache:"no-store"});
      if(!response.ok)return fail("checkout_unverified","Cannot verify the payment intent.");
      const intent=await response.json() as Row, ref=txt(obj(intent.payment_details).order_reference);
      if(!/^cs_live_[A-Za-z0-9]+$/.test(ref))return fail("checkout_unverified","No exact live Checkout reference on this intent.");
      const session=await fetch("https://api.stripe.com/v1/checkout/sessions/"+encodeURIComponent(ref)+"?expand%5B%5D=line_items",{method:"GET",headers,cache:"no-store"});
      if(!session.ok)return fail("checkout_unverified","Cannot verify the paid Checkout session.");
      const checkoutProposalId=verifyCheckoutDepositProposal(intent,await session.json() as Row,source);
      if(!checkoutProposalId||checkoutProposalId!==txt(args.tintwiz_proposal_id))return fail("checkout_unverified","Paid Checkout does not identify the exact reviewed proposal and gross.");
      source={...source,checkoutProposalId};
    } catch {return fail("checkout_unverified","Cannot verify exact Checkout proposal.");}
  }
  let settlement: VerifiedDeposit | undefined;
  if (args.reconcile_existing === true && txt(args.settlement_charge_id)) {
    const second=txt(args.settlement_charge_id);
    if(!/^ch_[A-Za-z0-9]{6,100}$/.test(second)) return fail("invalid_payload","Exact second Stripe charge required.");
    try {
      const response=await fetch("https://api.stripe.com/v1/charges/"+encodeURIComponent(second)+"?expand%5B%5D=balance_transaction",{method:"GET",headers:{Authorization:"Bearer "+key},cache:"no-store"});
      if(response.ok) settlement=verifyStripeDepositCharge(await response.json() as Row)??undefined;
    } catch { return fail("stripe_unavailable","Cannot verify second Stripe charge."); }
    if(!settlement)return fail("unverified_receipt","Second payment not verified.");
  }
  const references = [...refsOf(source),...(settlement?refsOf(settlement):[])];
  return prisma.$transaction(async tx => {
    const deposit = await tx.deposit.findFirst({where:{OR:references.map(ref=>({payment_reference:{contains:ref}}))},select:{deposit_id:true}});
    if (deposit) return fail("existing_deposit","Provider reference already belongs to a canonical deposit; reconcile that record.");
    const bank = await tx.bankTransaction.findFirst({where:{removed_at:null,OR:references.map(ref=>({note:{contains:ref}}))},select:{transaction_id:true}});
    if (bank) return fail("existing_bank_reference","A bank operation already references this provider identity; reconcile it first.");
    const archive = await tx.legacyWorkspace.findUnique({where:{workspace_id:"tintwiz-history"},select:{payload:true}});
    if (archive) {
      const rawEntries = obj(archive.payload).entries, entries = rows(rawEntries);
      if (!Array.isArray(rawEntries) || entries.length !== rawEntries.length || entries.some(e=>!isRow(e.order) || !validOrder(e.order))) return fail("invalid_archive","Cannot verify isolated archive.");
      const ids = [txt(args.tintwiz_project_id),txt(args.tintwiz_share_id)], proposal = txt(args.tintwiz_proposal_id);
      if (entries.some(e=>{const o=obj(e.order);return sourceIdentities(o).some(v=>ids.includes(v)) || proposalMatches(o,proposal) || refMatches(obj(o.stripe),references) || refMatches(obj(o.kpOnline),references) || refMatches(evidenceOf(o),references) || rows(o.payments).some(p=>refMatches(p,references)||txt(p.tintwizProposalId)===proposal);}))
        return fail("isolated_history_collision","Isolated source archive already contains this identity or receipt.");
    }
    const workspace = await tx.legacyWorkspace.findUnique({where:{workspace_id:"primary"},select:{payload:true,revision:true}});
    if (!workspace || !workspace.payload || typeof workspace.payload !== "object" || Array.isArray(workspace.payload)) return fail("workspace_not_initialized","CRM workspace is unavailable.");
    const plan = planHistoricalStripeDeposit(workspace.payload as Row,workspace.revision,args,input,source!,new Date(),settlement);
    if (!plan.ok || !plan.changed) return plan;
    const write = await tx.legacyWorkspace.updateMany({where:{workspace_id:"primary",revision:workspace.revision},data:{payload:plan.payload as Prisma.InputJsonValue,revision:{increment:1},updated_by:input.actorUserId}});
    if (write.count !== 1) return fail("revision_conflict","CRM changed after preview; review again.");
    return {ok:true as const,changed:true,project_id:plan.project_id,payment:plan.payment,payments:plan.payments,external_evidence:plan.external_evidence,warnings:plan.warnings};
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
}
