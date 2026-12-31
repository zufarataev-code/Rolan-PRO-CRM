import test from "node:test";
import assert from "node:assert/strict";
import { buildHistoricalAnalytics, historicalDirection, historicalEstimate } from "./analytics";
import type { HistoricalSource, History, Order, OwnerRateProfile } from "./economics";

const rates:OwnerRateProfile={effectiveDate:"2026-12-26",material:{solar:100,smart:500},labor:{solar:250,smart:500},dispatchMinimum:20000,managerPercent:5};
const make=(code:string,date="2026-01-01",direction="solar"): {r:Order;s:HistoricalSource}=>{
  const r:Order={id:code,c:"100",po:code,status:"Paid in Full",inv:"",bill:90000,paid:90000,price:90000,date,day:"2026-01-02",area:5000,panes:2,lines:[{k:"solar",a:5000,n:2,models:["model"],src:"verified",roll:6000,sizes:["60 x 60"],widths:"60"}],flags:[],hint:"solar",installers:"",loc:"",crm:"",crmPaid:null,internal:code+"0",invoice:code+"1",history:{state:"done",day:"2026-01-02",basis:[],team:["Ринат","Нурик"],posted:false,assigned:false,protectedPay:false,hold:false}};
  const s:HistoricalSource={code,internal:r.internal,status:r.status,direction,glassArea:5000,windows:[{room:"Room",film:"Model",qty:2,widthIn:60,heightIn:60,operation:"film_scope"}],green:true,greenValue:80000,greenValueBasis:"invoice",datedReceipts:[{invoice:r.invoice,date:"2026-02-28 16:00:00",cents:40000}],hold:false,evidence:[]};
  return {r,s};
};
function history(...records:ReturnType<typeof make>[]):History {return {version:1,asOf:"2026-12-26",projectScope:{from:"2026-01-01",to:"2026-02-28"},clients:{},rows:records.map(x=>x.r),sourceEvidence:records.map(x=>x.s),ownerRates:rates,bank:[],receipts:[]};}
test("historical cost uses independent value, cut plan, one dispatch and manager rate; unknown extras block margin",()=>{
  const {r,s}=make("1");
  const x=historicalEstimate(r,s,rates);
  assert.deepEqual([x.film,x.crew,x.rinat,x.nurik,x.manager,x.margin,x.roll],[6000,20000,10000,10000,4000,null,6000]);
  assert.equal(x.contribution,50000);
  assert.equal(historicalEstimate({...r,history:{...r.history!,extrasCents:10000}},s,rates).margin,40000);
  assert.equal(historicalEstimate({...r,panes:1},s,rates).film,null);
  assert.equal(historicalEstimate(r,{...s,direction:"smart"},rates).film,null);
  assert.equal(historicalEstimate(r,{...s,direction:"solar_candidate"},rates).crew,null);
  assert.equal(historicalEstimate({...r,internal:"9"},s,rates).manager,null);
  assert.equal(historicalEstimate(r,{...s,hold:true},rates).crew,null);
  assert.equal(historicalEstimate(r,{...s,green:false},rates).manager,null);
  assert.equal(historicalEstimate(r,s).film,null);
  assert.equal(historicalEstimate({...r,history:{...r.history!,extrasCents:10000}},{...s,greenValueBasis:"approved_quote"},rates).margin,null);
});
test("created projects and dated receipts are independent, including last day; held and quote costs do not masquerade as cleared invoice commission",()=>{
  const a=make("1"),b=make("2","2026-02-01","mixed_solar_smart"),c=make("3","2026-02-02","solar_candidate");
  b.s.hold=true;c.s.greenValueBasis="approved_quote";
  const r=buildHistoricalAnalytics(history(a,b,c))!;
  assert.equal(r.total.reviewed,3);assert.equal(r.total.geometry,3);
  assert.equal(r.total.heldGreen,1);assert.equal(r.total.invoice.count,2);assert.equal(r.total.heldInvoice.count,1);
  assert.equal(r.total.quote.count,1);assert.equal(r.total.manager.count,1);assert.equal(r.total.film.count,1);
  assert.equal(r.total.contribution.count,1);assert.equal(r.total.contribution.cents,50000);
  assert.equal(r.total.receipts.cents,120000);
  assert.equal(r.months[0].reviewed,1);assert.equal(r.months[0].receipts.count,0);
  assert.equal(r.months[1].reviewed,2);assert.equal(r.months[1].receipts.count,3);
  assert.equal(r.directions.reduce((n,x)=>n+x.reviewed,0),3);
  assert.equal(r.directionByMonth["2026-02"].reduce((n,x)=>n+x.receipts.count,0),3);
  assert.equal(buildHistoricalAnalytics({...history(a),sourceEvidence:undefined}),null);
});
test("direction rules preserve uncertain and mixed records instead of counting them twice",()=>{
  for (const k of ["unknown", "solar_candidate", "smart_test_candidate", "alternative_smart_or_mirror", "security_or_removal"]) assert.equal(historicalDirection(k),"Уточнить");
  assert.equal(historicalDirection("mixed_solar_smart"),"Смешанные");
  assert.equal(historicalDirection("solar_removal"),"Солнцезащитная");
  assert.equal(historicalDirection("smart_and_glass"),"Smart");
});

test("planning coverage preserves exact cut estimate, lower bound and strict separate totals",()=>{
  const a=make("1"),b=make("2"),c=make("3");
  b.r.area=6000;
  c.s.green=false;
  const aa=buildHistoricalAnalytics(history(a,b,c))!;
  assert.deepEqual([aa.total.film.count,aa.total.crew.count,aa.total.manager.count],[1,1,2]);
  assert.deepEqual([aa.total.planning.closed.count,aa.total.planning.closed.film.count,aa.total.planning.closed.film.cents],[2,2,11000]);
  assert.equal(aa.total.planning.open.film.cents,6000);
  assert.equal(aa.total.planning.open.commission.cents,4500);
});

test("conditional unknown direction is not included in the film and labor sums",()=>{
  const a=make("1","2026-01-01","unknown");a.s.hold=true;
  const v=buildHistoricalAnalytics(history(a))!;
  assert.equal(v.total.planning.held.count,1);
  assert.equal(v.total.planning.held.film.count,0);
  assert.equal(v.total.planning.held.crew.count,0);
  assert.equal(v.total.planning.held.complete,0);
  assert.equal(v.total.planning.held.partial,1);
  assert.equal(v.total.film.count,0);
});

test("no source, no rate and mismatched direction cannot become verified cost",()=>{
  const a=make("1"),b=make("2","2026-01-01","mixed_solar_smart");
  b.r.area=7000;
  const z=buildHistoricalAnalytics({...history(a,b),sourceEvidence:[b.s]})!;
  assert.equal(z.total.planning.unverified.count,1);
  assert.equal(z.total.planning.closed.film.count,0);
  assert.equal(z.total.planning.closed.complete,0);
  const noRates=buildHistoricalAnalytics({...history(a),ownerRates:undefined})!;
  assert.equal(noRates.total.planning.closed.none,1);
});
