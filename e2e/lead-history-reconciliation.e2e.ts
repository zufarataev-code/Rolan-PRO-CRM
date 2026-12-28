/** Owner-only historical evidence import against a disposable local/CI database. */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { PrismaClient } from "@prisma/client";
import { assertSafeE2eTarget, assertServerUsesTestDatabase } from "./guard";

const base = process.env.E2E_BASE_URL || "http://127.0.0.1:3000";
assertSafeE2eTarget(base);
const db = new PrismaClient();
const path = "/api/v1/leads/history-reconciliation";
let owner = "";
let manager = "";
let managerId = "";
let leadId = "";
async function call(cookie: string, method: string, url: string, payload?: unknown, origin = new URL(base).origin) {
  const res = await fetch(base + url, {
    method, headers: { cookie, origin, "content-type": "application/json" },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  return { status: res.status, json: await res.json(), cookie: res.headers.get("set-cookie")?.split(";")[0] ?? "" };
}
before(async () => {
  await assertServerUsesTestDatabase(base, db);
  await db.user.updateMany({ where: { email: { in:["owner@rolanpro.local","manager@rolanpro.local"] } }, data:{ must_change_password:false } });
  managerId = (await db.user.findUniqueOrThrow({ where: { email:"manager@rolanpro.local" } })).user_id;
  for (const role of ["owner","manager"]) {
    const login = await call("", "POST", "/api/v1/auth/login", { email:`${role}@rolanpro.local`, password:process.env.E2E_SEED_PASSWORD || "ChangeMe123!" });
    assert.equal(login.status,200);
    assert.ok(login.cookie);
    if (role === "owner") owner = login.cookie; else manager = login.cookie;
  }
});
after(async () => {
  try {
    if (leadId) {
      await db.activityLog.deleteMany({ where: { entity_type:"lead", entity_id:leadId } });
      await db.lead.deleteMany({ where: { lead_id:leadId } });
    }
  } finally { await db.$disconnect(); }
});
test("owner preview/apply is exact, revision bound, idempotent and does not change the working funnel", async () => {
  const status = await db.pipelineStatus.findUniqueOrThrow({ where:{status_code:"NEW_LEAD"} });
  const created = new Date(Math.floor(Date.now()/60000)*60000-120000);
  const lead = await db.lead.create({ data:{
    name:`History fixture ${Date.now()}`, phone:"+12025550199", email:"historical-fixture@example.test",
    pipeline_status_id:status.pipeline_status_id, assigned_manager_id:managerId, created_at:created, source:"manual",
  } });
  leadId=lead.lead_id;
  const entry = {
    identity:{ name:lead.name, phone:lead.phone, email:lead.email, created_minute:created.toISOString() },
    checked_at:new Date().toISOString(), decision:"attempt_observed", decision_detail:"Recording exists; call outcome unknown.",
    next_action:"Review existing follow-up task", next_touch_at:null,
    events:[{ at:new Date(created.getTime()+10000).toISOString(), channel:"zadarma_recording", direction:"out", source_ref:"fixture-recording", detail:"Original recording"}],
  };
  const input={action:"preview",rows:[entry]};
  assert.equal((await call(manager,"POST",path,input)).status,403);
  assert.equal((await call(owner,"POST",path,input,"https://untrusted.example")).status,403);
  const wrong=await call(owner,"POST",path,{action:"preview",rows:[{...entry,identity:{...entry.identity,phone:"2025550101"}}]});
  assert.equal(wrong.status,200, JSON.stringify(wrong.json));assert.equal(wrong.json.data.counts.unmatched,1);
  const preview=await call(owner,"POST",path,input);
  assert.equal(preview.status,200,JSON.stringify(preview.json));assert.equal(preview.json.data.counts.ready,1);
  assert.equal(preview.json.data.rows[0].lead_id,leadId);
  assert.equal(await db.activityLog.count({where:{entity_id:leadId}}),0,"preview must write nothing");
  await db.lead.update({where:{lead_id:leadId},data:{notes:"New manager note"}});
  assert.equal((await call(owner,"POST",path,{action:"apply",rows:[entry],token:preview.json.data.token})).status,409);
  const baseline=await db.lead.findUniqueOrThrow({where:{lead_id:leadId}});
  const preview2=await call(owner,"POST",path,input);
  const applyBody={action:"apply",rows:[entry],token:preview2.json.data.token};
  const concurrent=await Promise.all([call(owner,"POST",path,applyBody),call(owner,"POST",path,applyBody)]);
  assert.equal(concurrent.filter(x=>x.status===200&&x.json.data?.created===1).length,1);
  assert.ok(concurrent.every(x=>x.status===200||x.status===409));
  assert.equal(await db.activityLog.count({where:{entity_id:leadId,action_key:"lead.history_reconciled"}}),1);
  assert.deepEqual(await db.lead.findUniqueOrThrow({where:{lead_id:leadId}}),baseline);
  assert.equal(await db.conversionEvent.count({where:{lead_id:leadId}}),0);
  assert.equal(await db.metaCapiOutbox.count({where:{lead_id:leadId}}),0);
  assert.equal(await db.deal.count({where:{lead_id:leadId}}),0);
  const again=await call(owner,"POST",path,input);
  assert.equal(again.json.data.counts.already,1);
  const result=await call(manager,"GET","/api/v1/leads");
  assert.equal(result.status,200);
  assert.equal(result.json.data.can_import_history,false);
  const record=result.json.data.items.find((r:{lead_id:string})=>r.lead_id===leadId);
  assert.equal(record.historical_reconciliation.events[0].source_ref,"fixture-recording");
  assert.equal(record.pipeline_status.status_code,"NEW_LEAD");
  assert.equal(record.outcome_stage,null);
});
