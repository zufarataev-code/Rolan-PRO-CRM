import assert from "node:assert/strict";
import test from "node:test";
import { advertisingBankReport, advertisingDeliveryReport, advertisingFunnel, type AdBankRow, type AdOutcome } from "./report";

const day=new Date("2026-12-01T00:00:00Z");
const bankRow=(name:string,amount:number,more:Partial<AdBankRow>={}):AdBankRow=>({name,amount,category_code:"ADVERTISING",pending:false,date:day,account_id:"checking",...more});
const accounts=[{accountId:"checking",institution:"Chase"},{accountId:"bmo",institution:"BMO (US)"},{accountId:"paypal",institution:"PayPal"}];
test("posted bank ads split by merchant, exclude fees, pending and other account feeds",()=>{
  const r=advertisingBankReport([bankRow("GOOGLE *ADS",5541.39),bankRow("FACEBK *abc",831.69,{account_id:"bmo"}),bankRow("OVERDRAFT FEE FOR A $70.99 CARD PURCHASE - DETAILS: FACEBK",34),bankRow("OVERDRAFT FEE FOR A $5.20 CARD PURCHASE - DETAILS: FACEBK",34),bankRow("FACEBK pending",100,{pending:true}),bankRow("FACEBK",100,{account_id:"paypal"}),bankRow("GOOGLE Workspace",70,{category_code:"SERVICES"})],accounts);
  assert.deepEqual(r,{posted:{google:5541.39,meta:831.69,other:0},pending:{google:0,meta:100,other:0},daily:{"2026-12-01":{google:5541.39,meta:831.69,other:0}},excludedFees:68,accounts:2});
  assert.equal(advertisingBankReport([],[]),null);
});
const outcome=(projectId:string,more:Partial<AdOutcome>={}):AdOutcome=>({projectId,direction:"Смарт",measured:true,proposed:true,approved:true,paid:true,completed:true,approvedValue:5000,received:2500,completedValue:5000,gross:null,...more});
test("lead cohort does not count a proposal as receipt or completed work; duplicate ID and financial amount are not counted twice",()=>{
  const leads=[{id:"a",code:"google_ads"},{id:"a",code:"google_ads"},{id:"b",code:"meta"},{id:"c",code:"meta"},{id:"d",code:"call"}];
  const r=advertisingFunnel(leads,{a:outcome("p1",{gross:2000}),b:outcome("p2",{paid:false,received:0,completed:false,completedValue:0}),c:outcome("p3",{gross:null})});
  assert.equal(r?.groups.google.leads,1);assert.equal(r?.groups.google.gross,2000);
  assert.equal(r?.groups.meta.approved,2);assert.equal(r?.groups.meta.paid,1);assert.equal(r?.groups.meta.completed,1);assert.equal(r?.groups.meta.grossMissing,1);
  assert.equal(r?.groups.unattributed.leads,1);assert.equal(r?.groups.unattributed.linked,0);
  assert.equal(r?.directions.reduce((n,row)=>n+row.leads,0),4);
});
test("partial Google observations and verified closed days are never confused with a full period or cash",()=>{
  const evidence={version:1,sourceKind:"official_daily_delivery_export",currency:"USD",timeZone:"America/Los_Angeles",allAccountsIncluded:true,days:[
    {date:"2026-12-01",reviewedAt:"2026-12-03T00:00:00Z",reviewedBy:"owner",accounts:[{platform:"google",accountId:"1234567890",cents:10000,sourceRef:"report"},{platform:"meta",accountId:"12345678901",cents:2500,sourceRef:"report"}]}
  ]};
  const obs=[{customer_id:"1234567890",currency:"USD",segments_date:day,cost_amount:100}];
  const range={start:"2026-12-01",end:"2027-01-01"};
  const current=advertisingDeliveryReport({range,today:"2026-12-02",evidence,observed:obs});
  assert.equal(current.complete,true);assert.equal(current.closedEnd,"2026-12-02");assert.equal(current.reviewed?.total,125);
  const incomplete=advertisingDeliveryReport({range,today:"2026-12-03",evidence,observed:obs});
  assert.equal(incomplete.complete,false);assert.equal(incomplete.verifiedDays,1);assert.equal(incomplete.closedDays,2);assert.deepEqual(incomplete.googleObserved,{amount:100,days:1});
  assert.equal(advertisingDeliveryReport({range,today:"2026-12-01",evidence,observed:obs}).reviewed,null);
  assert.equal(advertisingDeliveryReport({range,today:"2026-12-03",evidence:undefined,observed:[]}).googleObserved,null);
});
