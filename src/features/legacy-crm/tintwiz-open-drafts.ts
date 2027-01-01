import { createHash } from "node:crypto";
import { buildQuickProject } from "../crm-shell/quick-project";
import { withQuickProject } from "../crm-shell/quick-project-save";

type Row = Record<string, unknown>;
type Workspace = Row & { orders?: Row[]; clients?: Row[]; archivedOrders?: Row[]; settings?: { pricePerM2?: number } };
const record = (x: unknown): Row => x && typeof x === "object" && !Array.isArray(x) ? x as Row : {};
const rows = (x: unknown): Row[] => Array.isArray(x) ? x.filter(v => Object.keys(record(v)).length > 0) as Row[] : [];
const text = (x: unknown) => typeof x === "string" ? x.trim() : "";
const short = (x: unknown, limit = 180) => text(x).replace(/[<>\u0000-\u001f]/g, " ").slice(0, limit);
const norm = (x: unknown) => text(x).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const phone = (x: unknown) => {
  const v = text(x).replace(/\D/g, "");
  return v.length === 10 ? v : v.length === 11 && v[0] === "1" ? v.slice(1) : "";
};
const code = (x: unknown) => /^\d{5,16}$/.test(text(x)) ? text(x) : "";
const hash = (x: string) => createHash("sha256").update(x).digest("hex");
const validNumber = (x: unknown) => typeof x === "number" && Number.isFinite(x);
const openStatuses = new Set(["Pending Consult Schedule", "Consult Scheduled", "Proposal Sent", "Pending Install Schedule", "Install Scheduled"]);
const directions: Record<string, string> = {
  smart: "smart_film", solar: "solar_film", security: "protective_film", decorative: "decorative_film", decor: "decorative_film", privacy: "privacy_film",
};
const pacific = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
function localClock(date: Date) {
  const p = pacific.formatToParts(date);
  const get = (k: string) => p.find(x => x.type === k)?.value;
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}:${get("second")}`;
}
/** Export source times are Los Angeles wall clocks. Refuse non-existent/ambiguous DST time rather than inventing it. */
function sourceInstant(value: unknown, now: Date, allowBare: boolean): string | null {
  const s = text(value).replace(" ", "T");
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(-0[78]:00)?$/.exec(s);
  if (!match || (!allowBare && !match[2])) return null;
  const candidates = (match[2] ? [match[2]] : ["-07:00", "-08:00"])
    .map(offset => new Date(match[1] + offset))
    .filter(date => Number.isFinite(date.getTime()) && date.getTime() < now.getTime() && localClock(date) === match[1]);
  return candidates.length === 1 ? candidates[0].toISOString() : null;
}
type SourceEvent = { eventId: string; kind: "measure" | "install"; scheduledAt: string; scheduledEnd: string | null; sourceAssignee: string; sourceLabel: string };
type SourceWindow = { width_in: number; height_in: number; qty: number };
type Candidate = {
  sourceCode: string; sourceInternalId: string; sourcePO: string; sourceCreatedAt: string; createdAt: string;
  sourceStatus: string; client: { name: string; phone: string; phone2: string; email: string; address: string; company: string; sourceContactCode: string };
  sourceDirection: string; directionEvidence: string; directionId: string; sourceWindows: SourceWindow[];
  sourcePriceReference: number | null; sourceProposalId: string; sourceProposalStatus: string;
  sourceInvoiceId: string; sourceInvoiceStatus: string; sourcePaidReference: number | null; events: SourceEvent[];
  existingClientId?: string; existingClientNewSiteConfirmed?: boolean; paidEvidenceOnly?: boolean; sourcePaidAt?: string; sourcePaymentMethod?: string;
};
function parseCandidate(raw: Row, now: Date): Candidate | null {
  const sourceCode = code(raw.sourceCode), sourceInternalId = code(raw.sourceInternalId), sourcePO = short(raw.sourcePO, 60);
  const sourceCreatedAt = text(raw.sourceCreatedAt), createdAt = sourceInstant(sourceCreatedAt, now, true);
  const c = record(raw.client);
  const client = { name: short(c.name), phone: phone(c.phone), phone2: phone(c.phone2), email: short(c.email, 190).toLowerCase(),
    address: short(c.address, 350), company: short(c.company), sourceContactCode: short(c.sourceContactCode, 80) };
  const paidEvidenceOnly=raw.historicalPaidEvidenceOnly===true, existingClientId=short(raw.existingClientId,128);
  const sourcePaidAt=paidEvidenceOnly?sourceInstant(raw.sourcePaidAt,now,false):null;
  const paidRefOk=paidEvidenceOnly&&/^[a-zA-Z0-9_-]+$/.test(existingClientId)&&["Paid in Full","Paid"].includes(text(raw.sourceStatus))&&
    /^paid(?: in full)?$/i.test(text(raw.sourceInvoiceStatus))&&!!code(raw.sourceInvoiceId)&&!!sourcePaidAt&&
    validNumber(raw.sourcePaidReference)&&Number(raw.sourcePaidReference)>0&&Number(raw.sourcePaidReference)<1e8&&!!short(raw.sourcePaymentMethod,60);
  if (!sourceCode || !sourceInternalId || !sourcePO || !createdAt || !(paidRefOk || (!paidEvidenceOnly&&openStatuses.has(text(raw.sourceStatus)))) ||
      !client.name || !client.phone || !/^\d+\s+\S.*\bCA\b/i.test(client.address) || (client.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(client.email)) ||
      !client.sourceContactCode || raw.canonicalDraftOnly !== true ||
      (!paidEvidenceOnly&&(/^(paid|partial)/i.test(text(raw.sourceInvoiceStatus)) || (raw.sourcePaidReference != null && (!validNumber(raw.sourcePaidReference) || Number(raw.sourcePaidReference) !== 0)))) ||
      raw.paid !== 0 || raw.paymentPostingAllowed !== false || raw.notificationAllowed !== false || raw.payrollPostingAllowed !== false || raw.stockPostingAllowed !== false) return null;
  const sourceDirection = short(raw.sourceDirection, 100), directionEvidence = short(raw.directionEvidence, 1200);
  // Unknown and mixed/alternative source directions must remain unset. The evidence remains visible.
  const directionId = directionEvidence ? (directions[sourceDirection] ?? "") : "";
  if (!Array.isArray(raw.sourceWindows) || raw.sourceWindows.length > 500 || raw.sourceWindows.some(x => {
    const w = record(x); return !validNumber(w.width_in) || !validNumber(w.height_in) || !Number.isInteger(w.qty) ||
      Number(w.width_in) <= 0 || Number(w.height_in) <= 0 || Number(w.width_in) > 1000 || Number(w.height_in) > 1000 ||
      Number(w.qty) < 1 || Number(w.qty) > 1000;
  })) return null;
  const sourceWindows = raw.sourceWindows.map(w => {
    const v = record(w); return { width_in: Number(v.width_in), height_in: Number(v.height_in), qty: Number(v.qty) };
  });
  if (sourceWindows.reduce((sum, w) => sum + w.qty, 0) > 10000) return null;
  const sourceArea = sourceWindows.reduce((sum, w) => sum + w.qty * w.width_in * w.height_in / 144, 0);
  if (raw.sourceGlassSqft != null && (!validNumber(raw.sourceGlassSqft) || Math.abs(Number(raw.sourceGlassSqft) - sourceArea) > 0.05)) return null;
  if (!Array.isArray(raw.appointments) || raw.appointments.length > 50) return null;
  const events: SourceEvent[] = [];
  const ids = new Set<string>();
  for (const value of raw.appointments) {
    const e = record(value), rawId = text(e.eventId), kind = text(e.kind);
    const scheduledAt = sourceInstant(e.start, now, false), scheduledEnd = e.end == null ? null : sourceInstant(e.end, now, false);
    if (!/^[a-z0-9]{20,80}$/i.test(rawId) || ids.has(rawId) || (kind !== "measure" && kind !== "install") ||
        !scheduledAt || (e.end != null && (!scheduledEnd || scheduledEnd <= scheduledAt))) return null;
    ids.add(rawId);
    events.push({ eventId: hash(rawId), kind, scheduledAt, scheduledEnd, sourceAssignee: short(e.sourceAssignee,120), sourceLabel: short(e.sourceLabel,120) });
  }
  const ref = (x: unknown) => validNumber(x) && Number(x) >= 0 && Number(x) < 1e8 ? Number(x) : null;
  return { sourceCode, sourceInternalId, sourcePO, sourceCreatedAt, createdAt, sourceStatus: text(raw.sourceStatus), client, sourceDirection, directionEvidence, directionId, sourceWindows,
    sourcePriceReference: ref(raw.sourcePriceReference), sourceProposalId: short(raw.sourceProposalId), sourceProposalStatus: short(raw.sourceProposalStatus),
    sourceInvoiceId: short(raw.sourceInvoiceId), sourceInvoiceStatus: short(raw.sourceInvoiceStatus), sourcePaidReference: ref(raw.sourcePaidReference), events, ...(paidRefOk?{existingClientId,existingClientNewSiteConfirmed:raw.existingClientNewSiteConfirmed===true,paidEvidenceOnly:true,sourcePaidAt:sourcePaidAt!,sourcePaymentMethod:short(raw.sourcePaymentMethod,60)}:{}) };
}
type MatchKeys = { source: string[]; po: string[]; invoices:string[]; contacts: string[]; phones: string[]; emails: string[]; names: string[]; addresses: string[]; events: string[] };
const uniq = (xs: unknown[], clean: (x: unknown) => string = norm) => [...new Set(xs.map(clean).filter(Boolean))];
function keys(c: Candidate): MatchKeys {
  return { source: [c.sourceCode,c.sourceInternalId], po: uniq([c.sourcePO]), invoices:uniq([c.sourceInvoiceId],code), contacts: uniq([c.client.sourceContactCode]),
    phones: uniq([c.client.phone,c.client.phone2],phone), emails: uniq([c.client.email]), names: uniq([c.client.name,c.client.company]),
    addresses: uniq([c.client.address]), events: c.events.map(e => e.eventId) };
}
const intersects = (a: string[], b: string[]) => a.some(v => b.includes(v));
function entityKeys(o: Row): MatchKeys {
  const h = record(o._tintWizHistory), archive = record(o.historyArchive), history = record(o.tintwizAppointmentHistory);
  return { source: uniq([o._wizCode,o._wizInternalCode,h.shareCode,h.internalCode,archive.shareCode,archive.internalCode,history.sourceCode,o.external_submission_id,o.sourceCode,o.legacy_order_id,o.lead_id,o.project_id,o.deal_id],code),
    po: uniq([o.number,o.po,o.lead_code,o.project_code,o.deal_code,o.client_code,h.po,archive.number,o.external_submission_id]),
    invoices:uniq([o.sourceInvoiceId,o.externalInvoiceId,o.invoiceId,o.invoiceNumber,h.invoiceId,archive.invoiceId,...rows(o.payments).flatMap(p=>[p.sourceInvoiceId,p.externalInvoiceId])],code),
    contacts: uniq([o._wizContactCode,o.sourceContactCode,record(o.client).sourceContactCode]),
    phones: uniq([o.phone,o.phone2,o.whatsappPhone,o.contact_phone,o.contact_phone2],phone), emails: uniq([o.email,o.contact_email]),
    names: uniq([o.name,o.companyName,o.company_name,o.contact_name]), addresses: uniq([o.address,o.site_address,o.service_address,o.billing_address,h.address,...rows(o.addresses).map(a=>a.address)]),
    events: uniq(rows(history.events).map(e=>e.eventId)) };
}
const matches = (a: MatchKeys,b: MatchKeys) => (Object.keys(a) as (keyof MatchKeys)[]).some(k => intersects(a[k],b[k]));
const hardMatch=(a:MatchKeys,b:MatchKeys)=>intersects(a.source,b.source)||intersects(a.po,b.po)||intersects(a.invoices,b.invoices)||intersects(a.events,b.events);
// A first-name-only match to a separately identified customer (different
// phone, address and contact ID) is not another copy of the selected client.
const contactConflict=(a:MatchKeys,b:MatchKeys)=>["contacts","phones","emails","addresses"].some(key=>intersects(a[key as keyof MatchKeys],b[key as keyof MatchKeys]))||
  (intersects(a.names,b.names)&&!["contacts","phones","emails","addresses"].some(key=>b[key as keyof MatchKeys].length));
function exactExistingClient(c:Candidate,workspace:Workspace) {
  if(!c.paidEvidenceOnly)return null;
  const found=(workspace.clients||[]).filter(x=>x.id===c.existingClientId);
  if(found.length!==1)return null;
  const target=found[0],k=keys(c),e=entityKeys(target);
  const ownedOrders=[...(workspace.orders||[]),...(workspace.archivedOrders||[])].filter(o=>o.clientId===target.id);
  const sameContact=intersects(k.contacts,e.contacts), sameName=intersects(k.names,e.names), sameEmail=intersects(k.emails,e.emails);
  const knownSite=intersects(k.addresses,e.addresses)||ownedOrders.some(o=>intersects(k.addresses,entityKeys(o).addresses));
  // A new jobsite need not equal the customer's billing address. It must be explicitly
  // reviewed and tied by BOTH the original contact ID and exact phone plus name/email.
  const newSite=c.existingClientNewSiteConfirmed===true&&sameContact&&(sameName||sameEmail);
  if(!intersects(k.phones,e.phones)||!(sameName||sameContact)||!(knownSite||newSite))return null;
  if((workspace.clients||[]).some(x=>x!==target&&(hardMatch(k,entityKeys(x))||contactConflict(k,entityKeys(x)))))return null;
  return {target,ownedOrders};
}
function belongsToExistingClient(entity:Row,link:NonNullable<ReturnType<typeof exactExistingClient>>) {
  return entity.id===link.target.id||entity.clientId===link.target.id||link.ownedOrders.some(o=>o.id===entity.legacy_order_id||o.id===entity.id);
}
const includesRef = (o: Row, ids: string[]) => {
  const refs = [o.notes,o.source_raw,o.first_note,o.manager_notes,o.external_submission_id,o.lead_code,o.project_code,o.deal_code,...rows(o.timeline).map(e=>e.note)].map(text).join(" ");
  return ids.some(id=>new RegExp(`(^|\\D)${id}(?=\\D|$)`).test(refs));
};
export function planOpenTintWizDrafts(raw: unknown, workspace: Workspace, isolated: Row[], canonical: Row[], now: Date) {
  if (!Array.isArray(raw) || !raw.length || raw.length > 100 || !Array.isArray(workspace.orders) || !Array.isArray(workspace.clients) ||
      rows(workspace.orders).length !== workspace.orders.length || rows(workspace.clients).length !== workspace.clients.length ||
      (workspace.archivedOrders !== undefined && (!Array.isArray(workspace.archivedOrders) || rows(workspace.archivedOrders).length !== workspace.archivedOrders.length))) return null;
  const parsed = raw.map(v => parseCandidate(record(v),now));
  if (parsed.some(v=>!v)) return null;
  const candidates = parsed as Candidate[];
  const all = [...workspace.orders,...(workspace.archivedOrders ?? []),...isolated];
  const index = [...all,...workspace.clients,...canonical].map(entity=>({entity,keys:entityKeys(entity)}));
  const ready: Candidate[] = [], existing: string[] = [], hold: { sourceCode: string; reason: string }[] = [];
  for (const c of candidates) {
    const k = keys(c);
    const link=exactExistingClient(c,workspace);
    if(c.paidEvidenceOnly&&!link){hold.push({sourceCode:c.sourceCode,reason:"existing_client_not_exact"});continue;}
    if (candidates.some(other=>other !== c && (link&&other.paidEvidenceOnly&&other.existingClientId===c.existingClientId?hardMatch(k,keys(other)):matches(k,keys(other))))) {
      hold.push({ sourceCode:c.sourceCode,reason:"duplicate_in_batch" }); continue;
    }
    const sourceMatches = all.filter(o=>intersects(k.source,entityKeys(o).source));
    // Only an exact unique source code (not merely same name/phone) is an idempotent replay.
    if (sourceMatches.length === 1 && entityKeys(sourceMatches[0]).source.includes(c.sourceCode) && (!link||belongsToExistingClient(sourceMatches[0],link))) { existing.push(c.sourceCode); continue; }
    if (sourceMatches.length || index.some(({entity,keys:existingKeys})=>hardMatch(k,existingKeys)||includesRef(entity,[...k.source,...k.invoices])||((link?contactConflict(k,existingKeys):matches(k,existingKeys))&&(!link||!belongsToExistingClient(entity,link))))) {
      hold.push({sourceCode:c.sourceCode,reason:"identity_or_event_collision"}); continue;
    }
    ready.push(c);
  }
  return { ready, existing, hold };
}
export function openTintWizDraftToken(revision: number, archiveRevision: number, plan: NonNullable<ReturnType<typeof planOpenTintWizDrafts>>) {
  return hash(JSON.stringify([revision,archiveRevision,plan]));
}
/** Use the ordinary canonical project builder/save; no new collection, no ledger or notification writes. */
export function buildOpenTintWizDrafts(workspace: Workspace, ready: Candidate[], ownerId: string, now: Date) {
  let next = structuredClone(workspace);
  const created: {sourceCode:string; id:string; number:string}[] = [];
  for (const c of ready) {
    const link=exactExistingClient(c,next);
    if(c.paidEvidenceOnly&&!link)throw new Error("identity_collision");
    const draft = buildQuickProject(next, {...(link?{clientId:c.existingClientId}:{}),name:c.client.name,phone:c.client.phone,email:c.client.email,address:c.client.address,
      serviceId:c.directionId,companyName:c.client.company,source:"direct",smsConsent:false,emailOptOut:true,whatsappConsent:false,
      retroactive:true,fromTintwiz:true,createdNote:"Черновик из TintWiz (исходная дата)",
      notes:`TintWiz ${c.sourcePO} · ${c.sourceCode} · исходный статус: ${c.sourceStatus}\nНаправление источника: ${c.sourceDirection || "не указано"} · ${c.directionEvidence}\nИсходная сумма КП (справка): ${c.sourcePriceReference ?? "не указана"}. Не является подтверждённой оплатой.`
    },{legacyUserId:ownerId},new Date(c.createdAt));
    if(link?(draft.client||!draft.updatedClient||draft.updatedClient.id!==c.existingClientId):(!draft.client||draft.updatedClient))throw new Error("identity_collision");
    const id = `owiz${hash(c.sourceCode).slice(0,24)}`, clientId = link?c.existingClientId!:`cwiz${hash(c.sourceCode).slice(0,24)}`;
    const all = [...(next.orders ?? []),...(next.archivedOrders ?? [])];
    if (all.some(o=>o.id===id) || (!link&&(next.clients ?? []).some(o=>o.id===clientId))) throw new Error("identity_collision");
    const localDay = c.sourceCreatedAt.slice(2,10).replace(/-/g,"");
    const number = String(draft.order.number).replace(/^R-\d{6}-/,`R-${localDay}-`);
    if (all.some(o=>o.number===number)) throw new Error("number_collision");
    if(draft.client){
      draft.client.id = clientId;
      draft.client._wizContactCode = c.client.sourceContactCode;
      draft.client.source = "tintwiz";
      draft.client.companyName = c.client.company;
      draft.client.quickEntry = true;
    }
    if(link){
      draft.updatedClient=null; // preserve exact existing client, do not create duplicate contact
      const existingAddress=rows(link.target.addresses).find(a=>norm(a.address)===norm(c.client.address));
      draft.order.addressId=existingAddress?.id??null;
      draft.order.address=c.client.address;
    }
    const stamp = now.toISOString();
    const windows = c.sourceWindows.map((w,i)=>{
      const wid=`${id}_w${i+1}`, width=w.width_in*25.4, height=w.height_in*25.4;
      // Canonical single-glass shape, in millimeters. Dimensions are imported evidence, not a fresh physical check.
      return {id:wid,name:`Стекло ${i+1}`,winType:"picture",objectKind:"window",width,height,qty:w.qty,
        actualWidth:width,actualHeight:height,actualQty:w.qty,filmType:"",catalogId:"",measureScope:c.directionId,
        panelCount:1,panelsAuto:true,panels:[{id:`${wid}_glass`,label:"Glass",width,height,role:"single"}],
        verificationStatus:"UNVERIFIED",
      };
    });
    Object.assign(draft.order, { id,number,clientId, quickEntry:true, quickEntryDraft:true, quickEntryAt:stamp, quickEntryBy:ownerId,
      quickProjectImportedCompleted:false, historyMode:true, _importSource:"wiz", _wizCode:c.sourceCode,
      _tintWizHistory:{shareCode:c.sourceCode,internalCode:c.sourceInternalId,po:c.sourcePO,sourceCreatedAt:c.sourceCreatedAt,
        projectStatus:c.sourceStatus,quoteReference:c.sourcePriceReference,proposalId:c.sourceProposalId,proposalStatus:c.sourceProposalStatus,
        invoiceId:c.sourceInvoiceId,invoiceStatus:c.sourceInvoiceStatus,paidReference:c.sourcePaidReference,
        ...(c.paidEvidenceOnly?{paidEvidenceOnly:true,sourcePaidAt:c.sourcePaidAt,sourcePaymentMethod:c.sourcePaymentMethod}:{}),
        sourceDirection:c.sourceDirection,directionEvidence:c.directionEvidence,sourceAreaSqft:c.sourceWindows.reduce((sum,w)=>sum+w.width_in*w.height_in*w.qty/144,0)},
      historyArchive:{shareCode:c.sourceCode,internalCode:c.sourceInternalId,number:c.sourcePO,note:c.directionEvidence},
      measurements:{rooms:windows.length?[{id:`${id}_room`,name:"Лист замеров TintWiz",windows}]:[]},
      tintwizAppointmentHistory:{sourceCode:c.sourceCode,events:c.events,replacesInstallationAt:null,reviewedAt:stamp,reviewedBy:ownerId},
      ...(c.paidEvidenceOnly?{historicalImportRequiresReceiptReconciliation:true}:{}),
      status:"new",paid:0,clientNotificationsMuted:true,offeringIds:[],extraServices:[],extraExpenses:[],installerIds:[],measurerId:null,
    });
    // withQuickProject is the same canonical transaction helper used by the short form/gateway.
    next = withQuickProject(next,draft,hash(id+stamp),stamp).next;
    created.push({sourceCode:c.sourceCode,id,number});
  }
  return {next,created};
}
