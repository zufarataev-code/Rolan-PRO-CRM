import test from "node:test";
import assert from "node:assert/strict";
import { planOpenTintWizDrafts, openTintWizDraftToken, buildOpenTintWizDrafts } from "./tintwiz-open-drafts";

const now = new Date("2026-12-31T21:00:00Z");
const base = {
  sourceCode:"12345678",sourceInternalId:"9876543",sourcePO:"Zakaz #916",
  sourceCreatedAt:"2026-11-18 14:19:40",sourceStatus:"Proposal Sent",
  client:{name:"Fixture Sample",phone:"15555550123",phone2:"5555550124",email:"fixture@example.invalid",address:"100 Example Street, Los Angeles, CA 90000",company:"",sourceContactCode:"556677"},
  sourceDirection:"smart",directionEvidence:"Viewed Smart Film proposal 112233",
  sourceWindows:[{width_in:30,height_in:48,qty:2}],sourceGlassSqft:20,
  sourcePriceReference:20000,sourceProposalId:"112233",sourceProposalStatus:"Viewed",sourceInvoiceId:"",sourceInvoiceStatus:"",sourcePaidReference:0,
  appointments:[{kind:"measure",eventId:"ab123456789012345678901234567890",start:"2026-11-21T14:30:00-08:00",end:null,sourceAssignee:"Rolan",sourceLabel:"Consultation"}],
  canonicalDraftOnly:true,paid:0,paymentPostingAllowed:false,notificationAllowed:false,stockPostingAllowed:false,payrollPostingAllowed:false,
};
const workspace = ()=>({orders:[],clients:[],archivedOrders:[],settings:{pricePerM2:20},finance:{records:[{amount:27}]},payrollPayments:[{amount:50}],inventoryMovements:[{qty:1}],notifications:[{text:"existing"}]});
const plan=(input:unknown=[base], data:any=workspace(), archive:any[]=[], canonical:any[]=[])=>planOpenTintWizDrafts(input,data,archive,canonical,now);

test("historically backdated canonical draft: source ID, geometry, direction and scheduled visits, no finance/status completion",()=>{
  const w=workspace(), p=plan()!;
  assert.equal(p.ready.length,1);
  const {next,created}=buildOpenTintWizDrafts(w,p.ready,"owner",now);
  assert.equal(created.length,1);
  const o=next.orders![0] as any, c=next.clients![0] as any;
  assert.equal(o.createdAt,"2026-11-18T22:19:40.000Z");
  assert.match(o.number,/^R-261118-/);
  assert.equal(o._wizCode,base.sourceCode);
  assert.equal(o._tintWizHistory.internalCode,base.sourceInternalId);
  assert.equal(o.status,"new");
  assert.equal(o.quickEntryDraft,true);
  assert.equal(o.quickProjectImportedCompleted,false);
  assert.equal(o.paid,0);
  for (const key of ["paidAt","installationAt","installationDoneAt","measurementDoneAt","proposalAcceptedAt","projectEndedAt","depositReceived","manualProjectTotal","_wizPrice"]) assert.equal(key in o,false,key);
  assert.deepEqual(o.extraServices,[]);
  assert.equal(o.serviceType,"smart_film");
  assert.equal(o.measurements.rooms[0].windows[0].actualQty,2);
  assert.equal(o.measurements.rooms[0].windows[0].width,762);
  assert.equal(o.tintwizAppointmentHistory.events[0].scheduledAt,"2026-11-21T22:30:00.000Z");
  assert.equal(o._tintWizHistory.quoteReference,20000);
  assert.equal(o.clientNotificationsMuted,true);
  assert.equal(c.smsConsent,false);
  assert.equal(c.emailOptOut,true);
  assert.equal(c._wizContactCode,base.client.sourceContactCode);
  for(const key of ["finance","payrollPayments","inventoryMovements","notifications","settings","archivedOrders"]) assert.deepEqual(next[key],(w as any)[key]);
  assert.deepEqual(w.orders,[]);
  assert.deepEqual(w.clients,[]);
  const replay=plan([base],next)!;
  assert.equal(replay.ready.length,0);
  assert.deepEqual(replay.existing,[base.sourceCode]);
});

test("all collisions held, never duplicates current, archived, canonical lead, another batch row or source event",()=>{
  const cases = [
    { data:{...workspace(),orders:[{number:"zakaz#916"}]} },
    { data:{...workspace(),archivedOrders:[{_wizCode:base.sourceInternalId}]} },
    { data:{...workspace(),clients:[{phone:"+1 (555) 555-0124"}]} },
    { data:{...workspace(),orders:[{notes:"Источник 12345678"}]} },
    { archive:[{_tintWizHistory:{internalCode:base.sourceInternalId}}] },
    { canonical:[{external_submission_id:base.sourceInternalId}] },
    { canonical:[{phone:"5555550123"}] },
    { canonical:[{name:"Fixture Sample"}] },
    { canonical:[{site_address:"100 Example Street, Los Angeles, CA 90000"}] },
    { canonical:[{email:"FIXTURE@EXAMPLE.INVALID"}] },
  ];
  for (const {data,archive,canonical} of cases) { const p=plan([base],data??workspace(),archive??[],canonical??[])!;assert.equal(p.ready.length,0);assert.equal(p.hold.length,1); }
  const dup=plan([base,{...base,sourceCode:"12345679"}])!;
  assert.equal(dup.hold.length,2);
  const {next}=buildOpenTintWizDrafts(workspace(),plan()!.ready,"owner",now);
  const different = {...base,sourceCode:"12345679",sourceInternalId:"9876544",sourcePO:"Zakaz #917",client:{name:"Another Sample",phone:"5555550135",phone2:"",email:"another@example.invalid",address:"200 Example Street, Los Angeles, CA 90000",company:"",sourceContactCode:"556678"}};
  assert.equal(plan([different],next)!.hold.length,1);
});

test("refuses missing address, paid/closed statuses, future and ambiguous times, invented positions or money flags",()=>{
  for (const patch of [
    {client:{...base.client,address:"CA"}}, {sourceStatus:"Paid in Full"}, {sourceCreatedAt:"2027-01-01 00:00:00"},
    {sourceCreatedAt:"2026-11-01 01:22:00"}, {sourceCreatedAt:"2026-03-08 02:00:00"}, {paid:100}, {stockPostingAllowed:true},
    {sourceWindows:[{width_in:0,height_in:30,qty:1}]},{sourceGlassSqft:19},
    {appointments:[{...base.appointments[0],start:"2026-11-21T14:30:00-07:00"}]},
    {appointments:[{...base.appointments[0],start:"2027-01-01T14:30:00-08:00"}]},
  ]) assert.equal(plan([{...base,...patch}]),null,JSON.stringify(patch));
});

test("unknown, mixed or unsupported directions are retained only as evidence; empty geometry remains empty",()=>{
  for(const sourceDirection of ["unknown","mixed_solar_decorative_removal","smart_candidate","arbitrary"]) {
    const p=plan([{...base,sourceDirection,sourceWindows:[],sourceGlassSqft:null}])!;
    const {next}=buildOpenTintWizDrafts(workspace(),p.ready,"owner",now);
    const o=next.orders![0] as any;
    assert.equal(o.serviceType,"");assert.equal(o._tintWizHistory.sourceDirection,sourceDirection);
    assert.deepEqual(o.measurements.rooms,[]);
  }
});

test("preview bound to exact source content, primary revision, archive revision and collision plan",()=>{
  const a=plan()!;
  assert.notEqual(openTintWizDraftToken(1,1,a),openTintWizDraftToken(2,1,a));
  assert.notEqual(openTintWizDraftToken(1,1,a),openTintWizDraftToken(1,2,a));
  assert.notEqual(openTintWizDraftToken(1,1,a),openTintWizDraftToken(1,1,plan([{...base,sourcePriceReference:20001}])!));
  assert.notEqual(openTintWizDraftToken(1,1,a),openTintWizDraftToken(1,1,plan([base],workspace(),[],[{phone:base.client.phone}])!));
});

test("owner settings: pasted JSON and visible file picker share preview, apply requires explicit confirmation, no automatic write", async()=>{
  const vm=await import("node:vm"), fs=await import("node:fs");
  const html=fs.readFileSync("private/legacy/rolanpro-crm-cloud.html","utf8");
  assert.match(html,/id="tintwiz-open-draft-file" type="file"/);
  assert.match(html,/id="tintwiz-open-draft-json"/);
  const fn=html.slice(html.indexOf("async function previewTintWizOpenDrafts()"),html.indexOf("function openTintWizAppointmentHistory()"));
  let allow=false, role="owner", pasted=JSON.stringify({previewRows:[base]});
  let files:any[]=[];
  const calls:any[]=[];
  const context={ROLANPRO_CLOUD:true,currentUser:()=>({role}),document:{getElementById:(id:string)=>id.endsWith("file")?{files}:{value:pasted}},alert:()=>{},confirm:()=>allow,
    fetch:async(_path:string,init:{body:string})=>{
      const body=JSON.parse(init.body);calls.push(body);
      return {ok:true,json:async()=>({data:body.action==="preview"?{revision:42,archiveRevision:7,token:"review-token",ready:[{number:base.sourcePO,sourceDate:base.sourceCreatedAt,sourceStatus:base.sourceStatus,direction:"smart_film",panes:2,visits:1}],existing:[],hold:[]}:{created:[{id:"draft"}]}})};
    }};
  vm.createContext(context);
  const run=()=>vm.runInContext(fn+"\npreviewTintWizOpenDrafts()",context);
  await run();assert.deepEqual(calls.map(c=>c.action),["preview"]);
  allow=true;await run();assert.deepEqual(calls.map(c=>c.action),["preview","preview","apply"]);assert.equal(calls[2].revision,42);assert.equal(calls[2].archiveRevision,7);assert.equal(calls[2].token,"review-token");assert.equal(calls[2].confirmation,"HISTORICAL_DRAFTS_ONLY");
  files=[{size:200,text:async()=>pasted}];await run();assert.equal(calls.length,3,"both input paths cannot be used together");
  const contents=pasted;pasted="";files=[{size:200,text:async()=>contents}];await run();assert.deepEqual(calls.slice(-2).map(c=>c.action),["preview","apply"]);
  role="manager";await run();assert.equal(calls.length,5);
});

test("existing import remains separate; route authorizes the owner, requires exact preview, checks leads and uses CAS transaction only",async()=>{
  const {readFileSync}=await import("node:fs");
  const route=readFileSync("app/api/v1/legacy-crm/tintwiz-history-import/open-drafts/route.ts","utf8");
  const closed=readFileSync("app/api/v1/legacy-crm/tintwiz-history-import/route.ts","utf8");
  assert.match(route,/requireRequestSession\(request,\[ROLE_CODES\.OWNER\]\)/);
  assert.match(route,/auth\.session\.preview.*viaApiKey.*historySameOrigin/s);
  assert.match(route,/HISTORICAL_DRAFTS_ONLY/);
  assert.match(route,/tx\.lead\.findMany/);assert.match(route,/tx\.client\.findMany/);assert.match(route,/tx\.deal\.findMany/);assert.match(route,/tx\.project\.findMany/);
  assert.match(route,/input\.revision!==revision.*input\.archiveRevision!==archiveRevision.*input\.token!==token/s);
  assert.match(route,/where:\{workspace_id:"primary",revision\}/);assert.match(route,/TransactionIsolationLevel\.Serializable/);
  assert.doesNotMatch(route,/sendClient|settleProductionProject|pushAfterLegacySave|addOrderPayment|historyIssueFilm/);
  assert.doesNotMatch(closed,/(?:updateMany|update|create)\([\s\S]{0,150}workspace_id: "primary"/);
});
