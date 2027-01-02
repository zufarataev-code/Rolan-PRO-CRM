import test from "node:test";
import assert from "node:assert/strict";
import { adReport } from "./advertising";
import { ownerSources } from "./owner-home";

test("paid Google CPL uses the same cohort on both screens and counts a deposit only once",()=>{
  const leads=["google_ads","google_lead_form","organic","website","unknown"].map((code,i)=>({code,id:String(i),detail:null}));
  const project = {projectId:"p",number:"r",archived:false,stage:"install",ordered:true,sum:1000,paid:250};
  const first={id:"campaign",name:"Solar",amount:65.35,clicks:20,impressions:555,day:"2026-12-31",imported:"2027-01-01"};
  const report = adReport(leads,{"0":project,"1":{...project,archived:true},"2":{...project,projectId:"p2"}},
    [first,{...first,id:"campaign2",amount:34.65}]);
  assert.equal(report.cpl,50);
  assert.equal(report.costPerOrder,100);
  assert.equal(report.cpl,ownerSources(leads,100).cpl);
  assert.equal(report.days.length,1);
  assert.equal(report.days[0].clicks,40);
  assert.equal(report.channels.find(c=>c.key==="google_ads")?.paid,1);
  assert.equal(report.channels.find(c=>c.key==="organic")?.orders,1);
  assert.equal(adReport(leads,{},[]).cost,null);
  assert.equal(adReport(null,{},[first]).cpl,null);
});
