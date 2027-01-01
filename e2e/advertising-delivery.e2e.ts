/** Owner-only source review against the explicitly disposable CI database. */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { PrismaClient } from "@prisma/client";
import { assertSafeE2eTarget, assertServerUsesTestDatabase } from "./guard";
import { AD_DELIVERY_WORKSPACE, DELIVERY_CONFIRMATION } from "../src/features/advertising-delivery/evidence";

const base = process.env.E2E_BASE_URL || "http://127.0.0.1:3000";
assertSafeE2eTarget(base);
const db = new PrismaClient();
const endpoint = "/api/v1/crm-ui/advertising-delivery";
let owner="", manager="", clean = false;
async function post(cookie:string, url:string, body:unknown, origin=new URL(base).origin) {
  const r=await fetch(base+url,{method:"POST",headers:{cookie,origin,"content-type":"application/json"},body:JSON.stringify(body)});
  return {status:r.status,json:await r.json(),cookie:r.headers.get("set-cookie")?.split(";")[0]??""};
}
before(async()=>{
  await assertServerUsesTestDatabase(base,db);
  assert.equal(await db.legacyWorkspace.findUnique({where:{workspace_id:AD_DELIVERY_WORKSPACE}}),null,"Fixture must never replace an existing journal.");
  clean=true;
  for(const role of ["owner","manager"]){
    await db.user.updateMany({where:{email:role+"@rolanpro.local"},data:{must_change_password:false}});
    const login=await post("","/api/v1/auth/login",{email:role+"@rolanpro.local",password:process.env.E2E_SEED_PASSWORD||"ChangeMe123!"});
    assert.equal(login.status,200); assert.ok(login.cookie);
    if(role==="owner") owner=login.cookie; else manager=login.cookie;
  }
});
after(async()=>{
  try{ if(clean) await db.legacyWorkspace.deleteMany({where:{workspace_id:AD_DELIVERY_WORKSPACE}}); }
  finally{ await db.$disconnect(); }
});

test("preview is read-only; exact owner confirmation is idempotent and neither cash nor primary CRM is changed",async()=>{
  const exportData={sourceKind:"official_daily_delivery_export",start:"2020-01-01",end:"2020-01-03",currency:"USD",timeZone:"America/Los_Angeles",allAccountsIncluded:true,
    accounts:["google","meta"].map((platform,i)=>({platform,accountId:i?"12345678901":"1234567890",sourceRef:"Synthetic CI report "+i,currency:"USD",timeZone:"America/Los_Angeles",
      rows:[{date:"2020-01-01",cents:i?1000:2500},{date:"2020-01-02",cents:0}]}))};
  const baseline=await db.legacyWorkspace.findUnique({where:{workspace_id:"primary"},select:{revision:true,payload:true}});
  const gCount=await db.googleAdsDailyCost.count();
  const bankCount=await db.bankTransaction.count();
  const previewInput={action:"preview",export:exportData};
  assert.equal((await post("",endpoint,previewInput)).status,401);
  assert.equal((await post(manager,endpoint,previewInput)).status,403);
  assert.equal((await post(owner,endpoint,previewInput,"https://untrusted.example")).status,403);
  const preview=await post(owner,endpoint,previewInput);
  assert.equal(preview.status,200,JSON.stringify(preview.json));
  const data=preview.json.data; assert.equal(data.additions,2); assert.deepEqual(data.totals,{google:25,meta:10,total:35});
  assert.equal(await db.legacyWorkspace.findUnique({where:{workspace_id:AD_DELIVERY_WORKSPACE}}),null);
  const save={...previewInput,action:"apply",revision:data.revision,token:data.token,confirmation:DELIVERY_CONFIRMATION};
  assert.equal((await post(owner,endpoint,{...save,confirmation:""})).status,409);
  assert.equal((await post(owner,endpoint,{...save,token:"incorrect"})).status,409);
  const results=await Promise.all([post(owner,endpoint,save),post(owner,endpoint,save)]);
  assert.equal(results.filter(r=>r.status===200&&r.json.data?.created===2).length,1);
  assert.ok(results.every(r=>[200,409].includes(r.status)));
  assert.deepEqual(await db.legacyWorkspace.findUnique({where:{workspace_id:"primary"},select:{revision:true,payload:true}}),baseline);
  assert.equal(await db.googleAdsDailyCost.count(),gCount);
  assert.equal(await db.bankTransaction.count(),bankCount);
  const replay=await post(owner,endpoint,previewInput);
  assert.equal(replay.status,200); assert.equal(replay.json.data.additions,0); assert.equal(replay.json.data.duplicate,2);
  const replayApply=await post(owner,endpoint,{...save,revision:replay.json.data.revision,token:replay.json.data.token});
  assert.equal(replayApply.status,200); assert.equal(replayApply.json.data.created,0);
  const conflict=structuredClone(exportData); conflict.accounts[0].rows[0].cents=555;
  assert.equal((await post(owner,endpoint,{action:"preview",export:conflict})).status,409);
  assert.equal((await db.legacyWorkspace.findUniqueOrThrow({where:{workspace_id:AD_DELIVERY_WORKSPACE}})).revision,1);
  // The advertising screen reads the exact same reviewed evidence and source cohort via analytics.
  const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",year:"numeric",month:"numeric"}).formatToParts(new Date());
  const y=Number(parts.find(p=>p.type==="year")?.value), m=Number(parts.find(p=>p.type==="month")?.value);
  const shift=(2020-y)*12+1-m;
  const report="/api/v1/crm-ui/analytics?period=month&advertising=1&shift="+shift;
  const own=await fetch(base+report,{headers:{cookie:owner}});
  assert.equal(own.status,200);
  const model=(await own.json()).data.advertising;
  assert.equal(model.delivery.verifiedDays,2);
  assert.equal(model.delivery.complete,false);
  assert.deepEqual(model.delivery.reviewed,{google:25,meta:10,total:35});
  assert.equal((await fetch(base+report,{headers:{cookie:manager}})).status,403);
  assert.equal((await fetch(base+report)).status,401);
});
