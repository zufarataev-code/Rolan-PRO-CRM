import assert from "node:assert/strict";
import test from "node:test";
import { planTintWizAppointmentHistory, applyTintWizAppointmentHistory, protectTintWizAppointmentHistory, tintWizAppointmentPreviewToken } from "./tintwiz-appointment-history";

const now = new Date("2026-12-31T20:00:00Z");
const eventId = "sourceeventid00000000000000000001";
const event = { eventId, kind: "install", scheduledAt: "2026-11-04T13:00:00-08:00", scheduledEnd: null, sourceAssignee: "Technician", sourceLabel: "", type: "scheduled" };
const order = { id: "project-a", number: "ARCHIVE-A", _importSource: "wiz", _wizCode: "123456789", status: "completed", paid: 900, paidAt: "2026-10-30T11:29:05Z", installationAt: null, installationDoneAt: null, serviceSchedules: [], payments: [], installerIds: [], timeline: [{ key: "completed", at: "2026-10-30T11:29:05Z" }] };
const workspace = { orders: [order], archivedOrders: [], tasks: [], employees: [], stock: [] };
const candidate = { orderId: order.id, sourceCode: order._wizCode, existingPaid: 900, events: [event] };

test("reviewed appointments do not change any accounting, completed status, work, payment, assignment or notification fields", () => {
  const plan = planTintWizAppointmentHistory(workspace, [candidate], now);
  assert.ok(plan.changes);
  assert.equal(plan.changes[0].events[0].scheduledAt, "2026-11-04T21:00:00.000Z");
  const applied = applyTintWizAppointmentHistory(workspace, plan.changes, now.toISOString(), "owner");
  const saved = (applied.orders as Record<string, unknown>[])[0];
  const { tintwizAppointmentHistory, ...rest } = saved;
  assert.deepEqual(rest, order);
  assert.ok(tintwizAppointmentHistory);
  assert.deepEqual({ ...applied, orders: [rest] }, workspace);
  const replay = planTintWizAppointmentHistory(applied, [candidate], now);
  assert.ok(replay.changes);
  assert.equal(replay.changes[0].unchanged, true);
  assert.deepEqual(applyTintWizAppointmentHistory(applied, replay.changes, now.toISOString(), "owner"), applied);
  assert.notEqual(tintWizAppointmentPreviewToken(1, plan as {changes:unknown}), tintWizAppointmentPreviewToken(2, plan as {changes:unknown}));
});

test("do not infer date, accept cancellation, duplicate source, wrong amount, wrong timezone or future event", () => {
  const rejects = [
    {...candidate, sourceCode: "123456788"},
    {...candidate, existingPaid: 901},
    {...candidate, events: [{...event, type: "cancelled"}]},
    {...candidate, events: [{...event, scheduledAt: "2026-11-04"}]},
    {...candidate, events: [{...event, scheduledAt: "2026-11-04T13:00:00-07:00"}]},
    {...candidate, events: [{...event, scheduledAt: "2027-01-04T13:00:00-08:00"}]},
    {...candidate, events: [event, event]},
  ];
  for (const input of rejects) assert.ok(planTintWizAppointmentHistory(workspace, [input], now).error);
  assert.ok(planTintWizAppointmentHistory(workspace, [candidate, candidate], now).error);
  assert.ok(planTintWizAppointmentHistory({ ...workspace, orders:[{...order, status:"new"}] }, [candidate], now).error);
  assert.ok(planTintWizAppointmentHistory({ ...workspace, orders:[{...order, serviceSchedules:[{id:"s"}]}] }, [candidate], now).error);
});

test("existing primary visit can only be replaced for display after exact match; normal saves preserve immutable history", () => {
  const old = {...order, installationAt:"2026-11-04T13:00:00.000Z"};
  const payload = {...workspace, orders:[old]};
  assert.equal(planTintWizAppointmentHistory(payload,[candidate],now).error,"existing_installation_needs_review");
  const corrected = {...candidate,replacesInstallationAt:old.installationAt};
  const plan = planTintWizAppointmentHistory(payload,[corrected],now);
  assert.ok(plan.changes);
  const saved = applyTintWizAppointmentHistory(payload,plan.changes,now.toISOString(),"owner");
  const stale = structuredClone(payload);
  protectTintWizAppointmentHistory(saved,stale);
  assert.deepEqual(stale,saved);
  const fake = structuredClone(saved);
  (fake.orders as Record<string,unknown>[])[0].tintwizAppointmentHistory = { events:[] };
  protectTintWizAppointmentHistory(saved,fake);
  assert.deepEqual(fake,saved);
  assert.equal(planTintWizAppointmentHistory(saved,[{...corrected,events:[{...event,scheduledAt:"2026-11-04T14:00:00-08:00"}]}],now).error,"previous_review_conflict");
});

test("the owner import is isolated from ordinary saves, requires same-origin and explicit preview revision", async () => {
  const { readFileSync } = await import("node:fs");
  const route=readFileSync("app/api/v1/legacy-crm/tintwiz-appointment-history/route.ts","utf8");
  assert.match(route,/requireRequestSession\(request, \[ROLE_CODES\.OWNER\]\)/);
  assert.match(route,/auth\.session\.preview.*viaApiKey.*historySameOrigin/s);
  assert.match(route,/input\.revision !== workspace\.revision.*input\.token !== token.*SCHEDULE_HISTORY_ONLY/s);
  assert.match(route,/where: \{ workspace_id: "primary", revision: workspace\.revision \}/);
  assert.doesNotMatch(route,/pushAfterLegacySave|settleProductionProject|sendClient|addOrderPayment|historyIssueFilm/);
  const generic=readFileSync("app/api/v1/legacy-crm/state/route.ts","utf8");
  assert.match(generic,/protectTintWizAppointmentHistory\(currentWorkspace\.payload/);
});

test("stored event keys are stable fingerprints, not external appointment share tokens", () => {
  const plan=planTintWizAppointmentHistory(workspace,[candidate],now);
  assert.ok(plan.changes);
  const key=plan.changes[0].events[0].eventId;
  assert.notEqual(key,eventId);
  assert.match(key,/^[0-9a-f]{64}$/);
  assert.equal(planTintWizAppointmentHistory(workspace,[candidate],now).changes?.[0].events[0].eventId,key);
});

test("existing owner settings picker previews source file, requires explicit review, and never applies on cancel", async () => {
  const vm = await import("node:vm");
  const {readFileSync}=await import("node:fs");
  const html=readFileSync("private/legacy/rolanpro-crm-cloud.html","utf8");
  const buttonFn=html.slice(html.indexOf("function openTintWizAppointmentHistory()"),html.indexOf("async function viewWizHistory("));
  let allow=false;
  const calls: RowLike[]=[];
  type RowLike=Record<string,unknown>;
  const picker={files:[{size:123,text:async()=>JSON.stringify({projects:[candidate]})}],onchange:async()=>{},click:()=>{}};
  const context={ROLANPRO_CLOUD:true,currentUser:()=>({role:"owner"}),document:{createElement:()=>picker},fmtMoney:(n:number)=>"$"+n,calendarTimeLabel:()=>"",alert:()=>{},confirm:()=>allow,fetch:async(_path:string,init:{body:string})=>{
    const body=JSON.parse(init.body); calls.push(body);
    return {ok:true,json:async()=>({data:body.action==="preview"?{revision:4,token:"exact-preview",changes:[{number:"ARCHIVE-A",existingPaid:900,unchanged:false,events:[{...event,scheduledAt:"2026-11-04T21:00:00Z"}]}]}:{changed:1}})};
  }};
  vm.createContext(context);
  vm.runInContext(buttonFn+"\nopenTintWizAppointmentHistory();",context);
  await picker.onchange();
  assert.deepEqual(calls.map(c=>c.action),["preview"]);
  allow=true;
  await picker.onchange();
  assert.deepEqual(calls.map(c=>c.action),["preview","preview","apply"]);
  assert.equal(calls[2].revision,4);
  assert.equal(calls[2].token,"exact-preview");
  assert.equal(calls[2].confirmation,"SCHEDULE_HISTORY_ONLY");
});

test("assigned field worker receives ordinary project facts but not imported office-calendar history", async () => {
  const {createFieldWorkspace}=await import("./field-workspace");
  const {ROLE_CODES}=await import("../../lib/auth/constants");
  const card={...order,installerIds:["installer-a"],tintwizAppointmentHistory:{sourceCode:"123456789",events:[event]}};
  const field=createFieldWorkspace({...workspace,orders:[card],users:[{id:"installer-a",role:"installer",name:"Installer"}],clients:[],settings:{}},[ROLE_CODES.INSTALLER],["installer-a"]);
  assert.equal(field.orders.length,1);
  assert.equal((field.orders[0] as Record<string,unknown>).tintwizAppointmentHistory,undefined);
});

test("replaying jsonb is harmless, appending a missing event keeps reviewed visits intact",()=>{
  const plan=planTintWizAppointmentHistory(workspace,[candidate],now);
  const saved=applyTintWizAppointmentHistory(workspace,plan.changes!,now.toISOString(),"original");
  const previous=(saved.orders as any[])[0].tintwizAppointmentHistory;
  previous.events[0]=Object.fromEntries(Object.entries(previous.events[0]).reverse());
  assert.ok(planTintWizAppointmentHistory(saved,[candidate],now).changes?.[0].unchanged);
  const more={...event,eventId:eventId+"b",scheduledAt:"2026-11-05T12:00:00-08:00"};
  const append={...candidate,events:[event,more]};
  const next=planTintWizAppointmentHistory(saved,[append],now);
  assert.equal(next.changes?.[0].unchanged,false);
  const result=applyTintWizAppointmentHistory(saved,next.changes!,now.toISOString(),"second");
  assert.equal((result.orders as any[])[0].tintwizAppointmentHistory.priorReviews[0].reviewedBy,"original");
  assert.equal(planTintWizAppointmentHistory(result,[candidate],now).error,"previous_review_conflict");
  assert.equal(planTintWizAppointmentHistory(saved,[{...candidate,events:[event,{...event,eventId:eventId+"c"}]}],now).error,"invalid_or_duplicate_event");
  assert.ok(planTintWizAppointmentHistory(result,[append],now).changes?.[0].unchanged);
});
