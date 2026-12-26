import assert from "node:assert/strict";
import test from "node:test";
import {businessDay,periodPair,cashSnapshot,salesSummary,comparisonState,ledgerTotals} from "./model";
import {blank,type Timeline} from "@/features/owner-analytics/model";
import type {ApiLead} from "@/features/crm-shell/leads";
import {LEAD_STAGES} from "@/features/sales/lead-stages";

test("one LA period, Monday week, year boundary and equal-day custom previous",()=>{
 assert.equal(businessDay("2026-12-26T02:00:00Z"),"2026-12-25");
 assert.deepEqual(periodPair("week","2027-01-01"),{unit:"week",current:{from:"2026-12-28",to:"2027-01-01"},previous:{from:"2026-12-21",to:"2026-12-27"},partial:true});
 assert.deepEqual(periodPair("month","2026-03-15")?.previous,{from:"2026-02-01",to:"2026-02-28"});
 assert.deepEqual(periodPair("year","2026-12-26")?.previous,{from:"2025-01-01",to:"2025-12-31"});
 assert.deepEqual(periodPair("custom","2026-12-26",{from:"2026-03-10",to:"2026-03-12"})?.previous,{from:"2026-03-07",to:"2026-03-09"});
 assert.equal(periodPair("custom","2026-12-26",{from:"2026-12-27",to:"2026-12-28"}),null);
});
test("cash unavailable if one duplicate or stale; no credit card limit or historical total counted",()=>{
 const a={accountId:"a",institution:"Bank",mask:"1111",type:"depository",subtype:"checking",currency:"USD",current:120,available:90,updatedAt:"2026-09-10T12:00:00Z"};
 assert.equal(cashSnapshot([a],"2026-09-10T20:00:00Z",true).available,90);
 assert.equal(cashSnapshot([a,{...a,accountId:"b"}],"2026-09-10T20:00:00Z",true).available,null);
 assert.equal(cashSnapshot([a],"2026-09-12T20:00:00Z",true).available,null);
 assert.equal(cashSnapshot([a,{...a,type:"credit",accountId:"card",available:5000}],"2026-09-10T20:00:00Z",true).available,90);
 assert.equal(cashSnapshot([a],"2026-09-10T20:00:00Z",false).available,null);
});
test("current month and missing coverage never provide percentage comparisons",()=>{
 const partial=periodPair("month","2026-12-26")!;
 const sample:Timeline={rows:[{...blank("2026-12"),journalIn:100}],from:partial.current.from,to:partial.current.to,historyScope:null,historyAsOf:null,bank:{available:false,excludedAccounts:2,latestSync:null,sources:[]}};
 assert.equal(comparisonState(partial,sample,sample).canCompare,false);
 assert.equal(ledgerTotals(null),null);
 assert.equal(ledgerTotals({...sample,rows:[blank("2026-12")]})?.known,false);
});
test("cohort and contacts are dated in Los Angeles; confirmed sale isn't bank payment",()=>{
 const first={lead_id:"a",name:"synthetic",phone:null,email:null,notes:null,source:"facebook",source_tag:"meta",source_tag_detail:"FB",created_at:"2026-07-02T02:00:00Z",pipeline_status:{status_code:"CONTACTED",name_ru:"Контакт",is_closed:false},outcome_stage:"CLOSED_WON",historical_reconciliation:{checked_at:"2026-07-01T00:00:00Z",decision:"attempt_observed",decision_detail:"",next_action:"check",next_touch_at:null,events:[{at:"2026-07-02T02:30:00Z",channel:"email",direction:"out",source_ref:"example",detail:""}]}} as ApiLead;
 const later={...first,lead_id:"b",created_at:"2026-07-02T18:00:00Z"};
 const s=salesSummary([first,later],[...LEAD_STAGES],{}, {from:"2026-07-01",to:"2026-07-01"},"2026-07-03T00:00:00Z");
 assert.equal(s.cohortCount,1);assert.equal(s.explicitWon,1);assert.equal(s.analytics.totals.paid,0);assert.equal(s.firstTouch.medianMinutes,30);
 assert.doesNotMatch(JSON.stringify(s),/synthetic|"example"/);
});
