import assert from "node:assert/strict";
import { test } from "node:test";
import { conflictingGoogleDays, deliveryAmounts, parseDeliveryExport, planDeliveryImport, readDeliveryEvidence, verifiedDeliveryForRange, type VerifiedDeliveryDay } from "./evidence";

const range = {start:"2026-11-29",end:"2026-12-02"};
const today = "2026-12-31";
const dates = ["2026-11-29","2026-11-30","2026-12-01"];
const make = () => ({ ...range, sourceKind:"official_daily_delivery_export",currency:"USD",timeZone:"America/Los_Angeles",allAccountsIncluded:true,
  accounts:[
    {platform:"google",accountId:"123-456-7890",sourceRef:"Google report A",currency:"USD",timeZone:"America/Los_Angeles",rows:dates.map((date,i)=>({date,cents:[10001,0,20000][i]}))},
    {platform:"google",accountId:"9876543210",sourceRef:"Google report B",currency:"USD",timeZone:"America/Los_Angeles",rows:dates.map((date,i)=>({date,cents:[0,0,1][i]}))},
    {platform:"meta",accountId:"act_12345678901",sourceRef:"Meta report C",currency:"USD",timeZone:"America/Los_Angeles",rows:dates.map((date,i)=>({date,cents:[3700,0,15000][i]}))},
  ] });
const parsed = () => { const result = parseDeliveryExport(make(),today); assert.ok(result.ok); return result.days; };
const saved = (): VerifiedDeliveryDay[] => parsed().map(day=>({...day,reviewedBy:"owner",reviewedAt:"2026-12-31T12:00:00Z"}));
const observation = (date:string,cost_amount:unknown,customer_id="1234567890",currency="USD") => ({customer_id,currency,segments_date:new Date(date+"T00:00:00Z"),cost_amount});

test("closed LA days, canonical account IDs, scope and explicit zero; cents conserved across months", () => {
  const days = parsed();
  assert.equal(days.length,3);
  assert.deepEqual(deliveryAmounts(days),{google:300.02,meta:187,total:487.02});
  assert.deepEqual(deliveryAmounts([days[1]]),{google:0,meta:0,total:0});
  assert.deepEqual(days[0].accounts.map(x=>x.accountId),["1234567890","9876543210","12345678901"]);
  assert.equal(parseDeliveryExport({...make(),end:"2026-12-01"},"2026-11-30").ok,false);
  assert.equal(parseDeliveryExport({...make(),start:"2026-02-30"},today).ok,false);
});
test("reject billing statements, wrong currencies/timezones, incomplete daily coverage, guessed zero, duplicate account/day",()=>{
  assert.equal(parseDeliveryExport({...make(),sourceKind:"billing_statement"},today).ok,false);
  assert.equal(parseDeliveryExport({...make(),allAccountsIncluded:false},today).ok,false);
  const bad = make(); bad.accounts[0].currency="EUR"; assert.equal(parseDeliveryExport(bad,today).ok,false);
  const zone = make(); zone.accounts[0].timeZone="UTC"; assert.equal(parseDeliveryExport(zone,today).ok,false);
  const missing=make(); missing.accounts[0].rows.splice(1,1); assert.equal(parseDeliveryExport(missing,today).ok,false);
  const dup=make(); dup.accounts[0].rows[1].date=dup.accounts[0].rows[0].date; assert.equal(parseDeliveryExport(dup,today).ok,false);
  const twice=make(); twice.accounts.push({...twice.accounts[0],accountId:"1234567890"}); assert.equal(parseDeliveryExport(twice,today).ok,false);
  const fake=make(); fake.accounts[0].rows[0].cents=1.01; assert.equal(parseDeliveryExport(fake,today).ok,false);
  const negative=make(); negative.accounts[0].rows[0].cents=-1; assert.equal(parseDeliveryExport(negative,today).ok,false);
  const one=make(); one.accounts.pop(); assert.equal(parseDeliveryExport(one,today).ok,false);
});
test("official amount matches observed Google at account-day rounded cent; missing scripts do not mean zero",()=>{
  const days=parsed();
  const observed=[observation(dates[0],55.001),observation(dates[0],45.006),observation(dates[2],200)];
  assert.deepEqual(conflictingGoogleDays(days,observed),[]);
  const p=planDeliveryImport([],days,observed); assert.equal(p.ok,true);
  assert.deepEqual(conflictingGoogleDays(days,[observation(dates[0],100)]),[dates[0]]);
  assert.deepEqual(conflictingGoogleDays(days,[observation(dates[1],1,"1111111")]),[dates[1]]);
  assert.deepEqual(conflictingGoogleDays(days,[observation(dates[2],200,"1234567890","EUR")]),[dates[2]]);
  assert.deepEqual(conflictingGoogleDays(days,null),dates);
});
test("exact replay is no-op; changed amounts or account scope conflict rather than replace",()=>{
  const days=parsed(), old=saved();
  const replay=planDeliveryImport(old,days,[]); assert.ok(replay.ok); assert.equal(replay.additions.length,0); assert.equal(replay.duplicate,3);
  const changed=parsed(); changed[0].accounts[0].cents++;
  assert.equal(planDeliveryImport(old,changed,[]).ok,false);
  const scope=parsed(); scope[0].accounts[0].accountId="9999999999";
  assert.equal(planDeliveryImport(old,scope,[]).ok,false);
  assert.equal(planDeliveryImport([],days,[observation(dates[0],1)]).ok,false);
  assert.equal(planDeliveryImport([],days,null).ok,false);
});
test("partial/corrupt/unavailable or later changed Google observations invalidate coverage, never hide conflicts",()=>{
  const payload={version:1,sourceKind:"official_daily_delivery_export",currency:"USD",timeZone:"America/Los_Angeles",allAccountsIncluded:true,days:saved()};
  const verified=verifiedDeliveryForRange(payload,{start:"2026-11-30",end:"2026-12-03"},[observation(dates[2],999)]);
  assert.deepEqual(verified,{"2026-11-30":{google:0,meta:0,total:0}});
  assert.equal(verifiedDeliveryForRange(payload,range,null),null);
  assert.equal(readDeliveryEvidence({...payload,days:[payload.days[0],payload.days[0]]}),null);
  assert.equal(readDeliveryEvidence(null),null);
  assert.equal(readDeliveryEvidence({...payload,currency:"EUR"}),null);
  assert.deepEqual(verifiedDeliveryForRange(undefined,range,[]),{});
});
