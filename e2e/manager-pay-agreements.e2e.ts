import assert from "node:assert/strict";
import {after,before,test} from "node:test";
import {PrismaClient} from "@prisma/client";
import {hashPassword} from "../src/lib/auth/password";
import {assertServerUsesTestDatabase} from "./guard";

const base=process.env.E2E_BASE_URL||"http://localhost:3000";
const pwd=process.env.E2E_SEED_PASSWORD||"ChangeMe123!";
const prisma=new PrismaClient();
const api="/api/v1/crm-ui/pay-agreements";
const accounts:Array<{id:string,email:string,name:string}>=[];
class UserBrowser {
  cookie="";
  async call(method:string,path:string,body?:unknown){
    const r=await fetch(base+path,{method,headers:{"Content-Type":"application/json",cookie:this.cookie},body:body===undefined?undefined:JSON.stringify(body),redirect:"manual"});
    for(const header of r.headers.getSetCookie()){const pair=header.split(";")[0];if(pair) this.cookie+=(this.cookie?"; ":"")+pair;}
    return {status:r.status,json:await r.json()};
  }
  async login(email:string,password:string){assert.equal((await this.call("POST","/api/v1/auth/login",{email,password})).status,200);}
}
before(async()=>{
  await assertServerUsesTestDatabase(base,prisma);
  await prisma.user.updateMany({where:{email:"owner@rolanpro.local"},data:{must_change_password:false}});
  const role=await prisma.role.findUniqueOrThrow({where:{code:"MANAGER"}});
  for(const suffix of ["first","second"]){
    const name="Test Manager "+suffix;const email=`pay-agreement-${Date.now()}-${suffix}@example.com`;
    const u=await prisma.user.create({data:{email,full_name:name,password_hash:hashPassword(pwd),must_change_password:false,user_accesses:{create:{role_id:role.role_id,is_primary:true}}}});
    accounts.push({id:u.user_id,email,name});
  }
});
after(async()=>{
  if(accounts.length){for(const a of accounts){await prisma.$executeRaw`DELETE FROM manager_pay_agreements WHERE subject_id=${a.id}::uuid`;await prisma.user.delete({where:{user_id:a.id}});}}
  await prisma.$disconnect();
});

test("owner publishes immutable agreement; only its assigned manager signs the exact latest version",async()=>{
  const owner=new UserBrowser(), first=new UserBrowser(), second=new UserBrowser();
  await owner.login("owner@rolanpro.local",pwd);await first.login(accounts[0].email,pwd);await second.login(accounts[1].email,pwd);
  const before=await prisma.legacyWorkspace.findUnique({where:{workspace_id:"primary"},select:{revision:true}});
  const common={action:"publish",subjectId:accounts[0].id,effectiveMonth:"2027-01",legalName:accounts[0].name,jurisdiction:"Test country",relationship:"Test agreement",document:"This fictional test agreement describes fixed salary, closed-project gross profit, date and agreed rate, and is used only in a disposable test database.",name:"Test Owner",consent:true,password:pwd};
  assert.equal((await first.call("POST",api,common)).status,403);
  const a=await owner.call("POST",api,common);assert.equal(a.status,200);
  assert.equal((await owner.call("POST",api,common)).status,409);
  const b=await owner.call("POST",api,{...common,document:common.document+" Revised."});assert.equal(b.status,200);
  const rows=(await first.call("GET",api)).json.data.agreements;assert.equal(rows.length,2);
  assert.equal(rows[0].id,b.json.data.id);assert.equal(rows[0].current_version,true);
  assert.equal(rows[1].current_version,false);
  assert.equal((await second.call("GET",api)).json.data.agreements.length,0);
  const signature={action:"sign",id:b.json.data.id,digest:b.json.data.digest,name:accounts[0].name,consent:true,password:pwd};
  assert.equal((await first.call("POST",api,{...signature,id:a.json.data.id,digest:a.json.data.digest})).status,409);
  assert.equal((await second.call("POST",api,signature)).status,404);
  assert.equal((await first.call("POST",api,{...signature,password:"wrong"})).status,403);
  assert.equal((await first.call("POST",api,{...signature,consent:false})).status,400);
  assert.equal((await first.call("POST",api,{...signature,name:accounts[1].name})).status,400);
  assert.equal((await first.call("POST",api,signature)).status,200);
  assert.equal((await first.call("POST",api,signature)).status,409);
  const signed=(await first.call("GET",api)).json.data.agreements[0];assert.equal(signed.employee_signed_name,accounts[0].name);
  assert.ok(signed.employee_signed_at);assert.equal(signed.document,common.document+" Revised.");
  const after=await prisma.legacyWorkspace.findUnique({where:{workspace_id:"primary"},select:{revision:true}});
  assert.equal(after?.revision,before?.revision,"agreement signing must not post payroll or change workspace");
});
