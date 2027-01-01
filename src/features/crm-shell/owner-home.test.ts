import assert from "node:assert/strict";
import test from "node:test";

import { ownerBankSnapshotNote, monthlyFixedFromOpex, ownerCashflow, ownerFunnel, ownerPeriodRange, ownerPeriodLabel, ownerPeriodCosts, ownerFixedByDay, ownerProfitBlock, ownerSources, pendingMaterials } from "./owner-home";

test("owner week is Monday to Sunday in Los Angeles", () => {
  const range = ownerPeriodRange("week", 0, new Date("2026-12-28T20:00:00Z"));
  assert.equal(range.start, "2026-12-28");
  assert.equal(range.end, "2027-01-04");
});

test("funnel counts only the selected period and leaves conversion empty when the step above is zero", () => {
  const funnel = ownerFunnel({
    range: { start: "2026-12-28", end: "2027-01-04" },
    leads: [{ createdAt: "2026-12-29T18:00:00Z" }, { createdAt: "2026-12-01T18:00:00Z" }],
    orders: [
      { id: "a", measurementAt: "2026-12-29T18:00:00Z", measurementDoneAt: "2026-12-30T18:00:00Z", proposalSentAt: "2026-12-30T20:00:00Z", payments: [{ amount: 1200, date: "2026-12-28" }] },
      { id: "b", measurementAt: "2026-12-30T18:00:00Z", measurementDoneAt: "2026-11-01T18:00:00Z", payments: [{ amount: 400, date: "2026-11-02" }] },
      { id: "c", measurementAt: "2027-01-02T18:00:00Z", payments: [{ amount: 900, date: "2027-01-04" }] },
    ],
  });
  assert.equal(funnel.leads, 1);
  assert.equal(funnel.measured, 1);
  assert.equal(funnel.proposed, 1);
  assert.equal(funnel.paid, 1);
  assert.equal(funnel.averageCheck, 1200);
  assert.equal(ownerFunnel({ range: { start: "2026-12-28", end: "2027-01-04" }, leads: [], orders: [] }).leadToMeasure, null);
});

test("sources show CPL only when ad spend was recorded", () => {
  const leads = [{ id: "1", code: "google", detail: null }, { id: "2", code: "google", detail: null }];
  assert.equal(ownerSources(leads, null).cpl, null);
  assert.equal(ownerSources(leads, 100).cpl, 50);
});

test("fixed costs stay empty when the expense list has no company rows", () => {
  assert.equal(monthlyFixedFromOpex([]), null);
  assert.equal(monthlyFixedFromOpex([{ amount: 1000, frequency: "monthly", active: true, category: "rent" }]), 1000);
  const block = ownerProfitBlock({ contribution: 800, monthlyFixed: 1000, period: "month", taxPercent: 25 });
  assert.equal(block?.beforeTax, -200);
  assert.equal(block?.tax, 0);
  assert.equal(ownerProfitBlock({ contribution: 800, monthlyFixed: null, period: "week", taxPercent: 25 }), null);
});

test("cashflow and materials stay unknown when the CRM has no such rows", () => {
  assert.equal(pendingMaterials([{ id: "a" }]), null);
  assert.equal(ownerCashflow({ owed: 500, payroll: 200, materials: null })?.net, 300);
});

test("fixed monthly cost uses actual LA calendar days and sums to the monthly charge", () => {
  const opex = [
    { amount: 3100, category: "rent" },
    { amount: 9000, category: "marketing" },
    { amount: 600, scope: "personal" },
    { amount: 100, active: false },
    { amount: 100, costBehavior: "variable" },
    { amount: 100, category: "tax" },
  ];
  const days = ownerFixedByDay(opex, { start: "2026-12-28", end: "2027-01-04" })!;
  assert.equal(Object.keys(days).length, 7);
  assert.equal(Object.values(days).reduce((sum, amount) => sum + amount, 0), 700);
  const feb = ownerFixedByDay([{ amount: 1000 }], { start: "2028-02-01", end: "2028-03-01" })!;
  assert.equal(Object.keys(feb).length, 29);
  assert.equal(Math.round(Object.values(feb).reduce((sum, amount) => sum + amount, 0) * 100), 100000);
  const dst = ownerFixedByDay(opex, { start: "2027-03-13", end: "2027-03-15" })!;
  assert.deepEqual(dst, { "2027-03-13": 100, "2027-03-14": 100 });
  assert.deepEqual(ownerPeriodRange("day", 0, new Date("2027-01-01T01:00:00Z")), { start: "2026-12-31", end: "2027-01-01" });
  assert.deepEqual(ownerPeriodRange("month", 0, new Date("2027-01-01T01:00:00Z")), { start: "2026-12-01", end: "2027-01-01" });
});

test("period expenses distinguish delivery, posted bank, CRM and project budget without stacking", () => {
  const range = { start: "2026-12-01", end: "2027-01-01" };
  const rows = ["2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"].map(key => ({
    key, label: key, revenue: 1000, received: 500, installs: 1, works: 1, payroll: 200, costs: 400, net: 600, marginPct: 60, advertisingAllocated: 50, advertisingCash: 80,
  }));
  const pulse = { period: "month" as const, shift: 0, start: range.start, end: "2026-12-31", weekStarts: "monday" as const, timeZone: "America/Los_Angeles", rows, totals: { revenue: 5000, received: 2500, installs: 5, works: 5, payroll: 1000, payrollToPay: 1000, costs: 2000, net: 3000, marginPct: 60 } };
  const result = ownerPeriodCosts({ pulse, range, opex: [{ amount: 3100 }], googleByDay: { "2026-12-01": 40 }, bankByDay: { "2026-12-01": 100 } });
  assert.equal(result.bankPosted, 100);
  assert.equal(result.googleDelivery, 40);
  assert.equal(result.crmRecorded, 400);
  assert.equal(result.allocation, 250);
  assert.equal(result.fixedCosts, 3100);
  assert.equal(result.rows[0].fixedCosts, 600);
  assert.equal(result.rows[4].fixedCosts, 400);
  assert.equal(result.rows[0].contribution, 600);
  assert.equal(result.rows[1].bankPosted, null);
  assert.equal(result.rows[1].googleDelivery, null);
  assert.equal(result.rows[1].contribution, 600);
  assert.equal(result.incompleteAdvertising, true);
  const google = ownerPeriodCosts({ pulse, range, opex: [], googleByDay: { "2026-12-01": 40 }, bankByDay: null });
  assert.equal(google.googleDelivery, 40);
  assert.equal(google.bankPosted, null);
  assert.equal(google.rows[0].contribution, 600);
  assert.equal(google.rows[0].fixedCosts, null);
  const crm = ownerPeriodCosts({ pulse, range, opex: [], googleByDay: null, bankByDay: null });
  assert.equal(crm.crmRecorded, 400);
  assert.equal(crm.googleDelivery, null);
  assert.equal(crm.bankPosted, null);
  assert.equal(crm.rows[0].contribution, 600);
});

test("cross-period advertising dates stay separate; December Meta debit never suppresses Google delivery or January settlement", () => {
  const totals = { revenue: 0, received: 0, installs: 0, works: 0, payroll: 0, payrollToPay: 0, costs: 0, net: 0, marginPct: 0 };
  const data = { googleByDay: { "2026-12-20": 120, "2026-12-21": 0 }, bankByDay: { "2026-12-22": 478, "2027-01-01": 120 } };
  const get = (period: "day" | "month", start: string, end: string, keys: string[]) => ownerPeriodCosts({
    range: { start, end }, opex: [], ...data,
    pulse: { period, shift: 0, start, end, weekStarts: "monday", timeZone: "America/Los_Angeles", totals,
      rows: keys.map(key => ({ ...totals, key, label: key, net: 120, advertisingAllocated: 30, advertisingCash: 0 })) },
  });
  const d20 = get("day", "2026-12-20", "2026-12-21", ["2026-12-20"]);
  const d21 = get("day", "2026-12-21", "2026-12-22", ["2026-12-21"]);
  const d22 = get("day", "2026-12-22", "2026-12-23", ["2026-12-22"]);
  const dec = get("month", "2026-12-01", "2027-01-01", ["2026-11-30","2026-12-07","2026-12-14","2026-12-21","2026-12-28"]);
  const jan = get("month", "2027-01-01", "2027-02-01", ["2026-12-28","2027-01-04","2027-01-11","2027-01-18","2027-01-25"]);
  assert.equal(d20.googleDelivery, 120);
  assert.equal(d20.bankPosted, null);
  assert.equal(d21.googleDelivery, 0);
  assert.equal(d22.googleDelivery, null);
  assert.equal(d22.bankPosted, 478);
  assert.equal(dec.googleDelivery, d20.googleDelivery);
  assert.equal(dec.bankPosted, d22.bankPosted);
  assert.equal(dec.rows[2].googleDelivery, 120);
  assert.equal(dec.rows[3].bankPosted, 478);
  assert.equal(jan.googleDelivery, null);
  assert.equal(jan.bankPosted, 120);
  assert.equal(d20.contribution, 120);
  assert.equal(d22.contribution, 120);
  assert.equal(dec.contribution, 600);
  assert.equal(jan.contribution, 600);
  assert.equal(dec.incompleteAdvertising, true);
});


test("owner report period uses the common date format and LA civil date", () => {
  const now = new Date("2026-12-31T18:00:00Z");
  const label = (period: "day" | "week" | "month" | "quarter" | "year", shift = 0) => ownerPeriodLabel(period, ownerPeriodRange(period, shift, now), now);
  assert.equal(label("day"), "31 дек 2026");
  assert.equal(label("week"), "28 дек – 3 янв 2027");
  assert.equal(label("month"), "Декабрь 2026");
  assert.equal(label("quarter"), "4 квартал 2026");
  assert.equal(label("year"), "2026");
});

test("owner example: receipts independent of completed gross, direct costs, ads, fixed, tax", () => {
  const range = { start: "2026-12-28", end: "2027-01-04" };
  const row = { key: "2026-12-28", label: "Mon", revenue: 50000, received: 40000, installs: 5, works: 5, payroll: 10000, costs: 21500, net: 28500, marginPct: 57, advertisingAllocated: 1500, advertisingCash: 2000, projectFilm: 6000, projectInstallers: 8000, projectManager: 2500, projectOtherDirect: 3500 };
  const pulse = { period: "week" as const, shift: 0, start: range.start, end: "2027-01-03", weekStarts: "monday" as const, timeZone: "America/Los_Angeles", rows: [row], totals: { ...row, payrollToPay: 10000 } };
  const result = ownerPeriodCosts({pulse, range, opex: [{amount: 3000, frequency: "weekly"}], bankByDay: {"2026-12-28": 2000}, googleByDay: {"2026-12-28": 1000}, taxPercent: 25});
  assert.equal(result.directCosts, 20000);
  assert.equal(result.grossBeforeAdvertising, 30000);
  assert.equal(result.film, 6000); assert.equal(result.installers, 8000); assert.equal(result.manager, 2500); assert.equal(result.otherDirect, 3500);
  assert.equal(result.adSource, "bank"); assert.equal(result.recordedAdvertising, 2000);
  assert.equal(result.fixedCosts, 3000);
  assert.equal(result.recordedProfit?.beforeTax, 25000);
  assert.equal(result.recordedProfit?.tax, 6250);
  assert.equal(result.recordedProfit?.net, 18750);
  assert.equal(result.incompleteAdvertising, true);
  const loss = ownerPeriodCosts({pulse, range, opex:[{amount: 40000,frequency:"weekly"}],bankByDay:{"2026-12-28": 2000},googleByDay:null,taxPercent:25});
  assert.equal(loss.recordedProfit?.net,-12000); assert.equal(loss.recordedProfit?.tax,0);
  assert.equal(ownerPeriodCosts({pulse,range,opex:[{amount:3000,frequency:"weekly"}],bankByDay:null,googleByDay:null,taxPercent:25}).adSource,"crm");
  assert.equal(ownerPeriodCosts({pulse:{...pulse,rows:[{...row,advertisingCash:0}]},range,opex:[{amount:3000,frequency:"weekly"}],bankByDay:null,googleByDay:null,taxPercent:25}).recordedProfit,null);
});

test("old BMO balance is not made fresh by PayPal connection sync", () => {
  const note = ownerBankSnapshotNote({connected:true,test:false,cash:557.24,syncedAt:"2026-12-31T18:25:21Z",needsLogin:true,balanceDates:[
    {institution:"BMO",mask:"8527",updatedAt:"2026-12-26T11:02:12Z",needsLogin:true},
    {institution:"PayPal",mask:null,updatedAt:"2026-12-31T18:25:21Z",needsLogin:false},
  ]});
  assert.match(note,/2026-12-26 — 2026-12-31/);
  assert.match(note,/Нужен вход: BMO •8527/);
  assert.match(note,/Не доступный остаток/);
});

test("retired mirrored salary rows are excluded even if incorrectly marked active", () => {
  const plans = [
    { amount: 3000, active: true, category: "payroll", retiredBy:"team" },
    { amount: 4000, active: true, category: "payroll", retiredBy:"team" },
    { amount: 3000, active: true, category:"payroll" },
    { amount: 4000, active: true, category:"payroll" },
    { amount: 5320, active: true, category:"other" },
  ];
  assert.equal(monthlyFixedFromOpex(plans),12320);
  const days=ownerFixedByDay(plans,{start:"2026-11-01",end:"2026-12-01"})!;
  assert.equal(Math.round(Object.values(days).reduce((a,b)=>a+b,0)*100),1232000);
});

test("confirmed advertising completely replaces planned share and never doubles bank or CRM cash", () => {
  const range = {start:"2026-12-30",end:"2027-01-01"};
  const rows = ["2026-12-30","2026-12-31"].map(key => ({key,label:key,revenue:1000,received:900,installs:1,works:1,payroll:200,costs:400,net:600,marginPct:60,advertisingAllocated:50,advertisingCash:70}));
  const totals = {revenue:2000,received:1800,installs:2,works:2,payroll:400,payrollToPay:0,costs:800,net:1200,marginPct:60};
  const pulse = {period:"week" as const,shift:0,start:range.start,end:"2026-12-31",weekStarts:"monday" as const,timeZone:"America/Los_Angeles",rows,totals};
  const base = {pulse,range,opex:[{amount:310,frequency:"monthly"}],googleByDay:{"2026-12-30":60},bankByDay:{"2026-12-30":550},taxPercent:25};
  const verified = {"2026-12-30":{google:60,meta:40,total:100},"2026-12-31":{google:0,meta:0,total:0}};
  const actual = ownerPeriodCosts({...base,verifiedDeliveryByDay:verified});
  assert.equal(actual.incompleteAdvertising,false);
  assert.equal(actual.adSource,"verified_delivery");
  assert.equal(actual.actualAdvertising,100);
  assert.equal(actual.recordedAdvertising,100);
  assert.equal(actual.grossBeforeAdvertising,1300);
  assert.equal(actual.recordedProfit?.beforeTax,1180);
  assert.equal(actual.recordedProfit?.net,885);
  assert.equal(actual.rows[0].actualBeforeTax,540);
  assert.equal(actual.rows[1].actualBeforeTax,640);
  assert.equal(actual.bankPosted,550);
  assert.equal(actual.crmRecorded,140);
  assert.equal(actual.allocation,100);
  assert.equal(actual.contribution,1200);
  const partial = ownerPeriodCosts({...base,verifiedDeliveryByDay:{"2026-12-30":verified["2026-12-30"]}});
  assert.equal(partial.incompleteAdvertising,true);
  assert.equal(partial.actualAdvertising,null);
  assert.equal(partial.coverage.coveredDays,1);
  assert.equal(partial.coverage.expectedDays,2);
  assert.equal(partial.rows[1].actualBeforeTax,null);
  assert.equal(partial.adSource,"bank");
  const zero = ownerPeriodCosts({...base,verifiedDeliveryByDay:{"2026-12-30":{google:0,meta:0,total:0},"2026-12-31":verified["2026-12-31"]}});
  assert.equal(zero.actualAdvertising,0);
  assert.equal(zero.recordedAdvertising,0);
  assert.equal(zero.adSource,"verified_delivery");
});

test("actual daily coverage reaggregates across day, week, month, quarter and year, including leap day", () => {
  const now=new Date("2024-12-31T20:00:00Z");
  for(const unit of ["day","week","month","quarter","year"] as const) {
    const range=ownerPeriodRange(unit,0,now);
    const start=Date.parse(range.start+"T00:00:00Z"), end=Date.parse(range.end+"T00:00:00Z");
    const dates=Array.from({length:(end-start)/86400000},(_,i)=>new Date(start+i*86400000).toISOString().slice(0,10));
    const verified=Object.fromEntries(dates.map(date=>[date,{google:1.01,meta:2.02,total:3.03}]));
    const totals={revenue:0,received:0,installs:0,works:0,payroll:0,payrollToPay:0,costs:0,net:0,marginPct:0};
    const pulse={period:unit,shift:0,start:range.start,end:dates.at(-1)!,weekStarts:"monday" as const,timeZone:"America/Los_Angeles",rows:[],totals};
    const input={pulse,range,opex:[{amount:1,frequency:"daily"}],googleByDay:null,bankByDay:null,verifiedDeliveryByDay:verified};
    const complete=ownerPeriodCosts(input);
    assert.equal(complete.incompleteAdvertising,false,unit);
    assert.equal(complete.coverage.expectedDays,dates.length);
    assert.equal(complete.actualAdvertising,Number((dates.length*3.03).toFixed(2)));
    assert.equal(complete.recordedProfit?.tax,0);
    if(unit==="year") assert.equal(dates.length,366);
    delete verified[dates[0]];
    assert.equal(ownerPeriodCosts(input).incompleteAdvertising,true,unit);
    assert.equal(ownerPeriodCosts(input).actualAdvertising,null);
  }
});
