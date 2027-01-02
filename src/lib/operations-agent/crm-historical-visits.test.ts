import test from "node:test";
import assert from "node:assert/strict";
import { planHistoricalVisits } from "./crm-historical-visits";
const actor={actorUserId:"service",scope:null,source:"chatgpt",roles:["AI_SERVICE"]};
const now=new Date("2027-01-01T22:00Z");
const state=()=>({users:[{id:"u1",role:"owner",name:"Owner"},{id:"u2",role:"installer",name:"Installer One"},{id:"u3",role:"installer",name:"Installer Two"}],orders:[{id:"o1",status:"completed",paid:2000,installerIds:[],extraExpenses:[{id:"e1",type:"electric",amount:400,projectDirect:true},{id:"e2",type:"other",amount:300,projectDirect:true}],timeline:[]}],archivedOrders:[],finance:{transactions:[]},payrollPayments:[],inventory:[]});
const spec={project:"o1",mode:"preview",visits:[{date:"2026-07-11",kind:"electric",evidence_ref:"owner:test:visit1",people:["Installer One","Installer Two"],expense_ids:["e1"],confirm_existing_costs_paid_outside_crm:true},{date:"2026-11-02",kind:"film",evidence_ref:"owner:test:visit2",people:["u2","u3"],expense_ids:["e2"],confirm_existing_costs_paid_outside_crm:true}]};
test("historical work visits and same-row costs: atomic, no new expenses, payroll, cash, or live assignment",()=>{
  const s=state(),old=structuredClone(s),p=planHistoricalVisits(s,1,spec,actor,now);assert.ok(p.ok,p.ok?"":p.message);assert.deepEqual(s,old);
  const result=planHistoricalVisits(s,1,{...spec,mode:"apply",confirm:true,review_token:p.review_token},actor,now);assert.ok(result.ok&&result.changed&&result.payload);const next=result.payload as any;
  assert.equal(next.orders[0].historicalWorkVisits.length,2);
  assert.equal(next.orders[0].extraExpenses.length,2);
  assert.equal(next.orders[0].extraExpenses[0].actualAmount,400);
  assert.equal(next.orders[0].extraExpenses[0].incurredOn,"2026-07-11");
  assert.equal(next.orders[0].extraExpenses[0].actualCostOnly,true);
  assert.deepEqual(next.orders[0].installerIds,[]);assert.equal(next.orders[0].paid,2000);assert.equal(next.orders[0].status,"completed");
  for(const k of ["finance","inventory","payrollPayments"])assert.deepEqual(next[k],old[k as keyof typeof old]);
  const replay=planHistoricalVisits(next,2,spec,actor,now);assert.ok(replay.ok&&replay.duplicate&&!replay.changed);
});
test("reject nonowner, missing paid confirmation, uncertain crew, future dates or changed review",()=>{
  const s=state();const p=planHistoricalVisits(s,1,spec,actor,now);assert.ok(p.ok);
  for(const visit of [{...spec.visits[0],date:"2027-02-01"},{...spec.visits[0],people:["unknown"]},{...spec.visits[0],confirm_existing_costs_paid_outside_crm:false}])assert.equal(planHistoricalVisits(s,1,{...spec,visits:[visit]},actor,now).ok,false);
  assert.equal(planHistoricalVisits(s,1,spec,{...actor,scope:["manager"]} as any,now).ok,false);
  assert.equal(planHistoricalVisits(s,2,{...spec,mode:"apply",confirm:true,review_token:p.review_token},actor,now).ok,false);
});
