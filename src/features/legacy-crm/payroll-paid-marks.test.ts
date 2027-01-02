import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function load(name: string) {
  const start = stages.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  const next = stages.indexOf("\nfunction ", start + 1);
  return stages.slice(start, next < 0 ? stages.length : next);
}

const names = [
  "payrollLaYmd", "payrollLaWeekday", "payrollAddDays", "payrollLaWall", "payrollPeriodBounds",
  "payrollActiveWeekMark", "payrollWeekMarksBetween", "payrollWeekPaid", "payrollCarryRealTime", "payrollCarryStart",
  "payrollUserStartYmd", "payrollUserStart", "payrollCarryRaw", "payrollCarryParts", "payrollCarryBefore", "payrollLaterWeekMark",
];

// One person, one job worth 100 per accrual day; marks and payments are generic test numbers.
function sandbox(jobs: { at: string; amount: number }[], marks: { weekStart: string; amount: number }[], payments = 0) {
  const context = vm.createContext({
    db: {
      orders: jobs.map(job => ({ createdAt: "2026-11-02T18:00:00Z", installationDoneAt: job.at })),
      users: [],
      payrollWeekMarks: marks.map(mark => ({ userId: "u", ...mark })),
    },
    calcUserPayoutForPeriod: (_: string, from: Date, to: Date) => ({
      total: jobs.filter(job => new Date(job.at) >= from && new Date(job.at) <= to).reduce((sum, job) => sum + job.amount, 0),
    }),
    payrollPaidForPeriod: () => payments,
    getUser: () => null,
  });
  vm.runInContext(names.map(load).join("\n"), context);
  return context;
}

test("work moved to a later week after its week was paid is not owed again", () => {
  // Paid week of 7 Dec with the job in it, then the install date moved to the week of 14 Dec.
  const context = sandbox([{ at: "2026-12-16T20:00:00Z", amount: 300 }], [{ weekStart: "2026-12-07", amount: 300 }]);
  const week = context.payrollPeriodBounds("week", 0, "", "", new Date("2026-12-16T20:00:00Z"));
  const carry = context.payrollCarryBefore("u", week.start);
  assert.equal(carry, -300);
  const accrued = 300;
  const paid = context.payrollWeekPaid("u", week.start, week.end, week.startYmd);
  assert.equal(Math.max(0, accrued + carry - paid), 0);
});

test("old unpaid work still shows in «с прошлых недель» and is never cleared", () => {
  const context = sandbox([{ at: "2026-11-10T20:00:00Z", amount: 250 }], []);
  const week = context.payrollPeriodBounds("week", 0, "", "", new Date("2026-12-16T20:00:00Z"));
  const parts = context.payrollCarryParts("u", week.start);
  assert.equal(parts.carry, 250);
  assert.equal(parts.earned, 250);
});

test("a month counts the weeks marked paid inside it", () => {
  const context = sandbox([], [{ weekStart: "2026-12-07", amount: 120 }, { weekStart: "2026-12-14", amount: 80 }, { weekStart: "2026-11-30", amount: 50 }], 10);
  const month = context.payrollPeriodBounds("month", 0, "", "", new Date("2026-12-16T20:00:00Z"));
  assert.equal(context.payrollWeekPaid("u", month.start, month.end, ""), 210);
  const week = context.payrollPeriodBounds("week", 0, "", "", new Date("2026-12-16T20:00:00Z"));
  assert.equal(context.payrollWeekPaid("u", week.start, week.end, week.startYmd), 90);
});

test("an earlier week cannot be marked paid once a later week is marked", () => {
  const context = sandbox([], [{ weekStart: "2026-12-14", amount: 80 }]);
  assert.equal(context.payrollLaterWeekMark("u", "2026-12-07").weekStart, "2026-12-14");
  assert.equal(context.payrollLaterWeekMark("u", "2026-12-14"), null);
  assert.match(load("payrollMarkWeekPaid"), /payrollLaterWeekMark\(userId, weekStart\)/);
  assert.match(html, /!\(typeof payrollLaterWeekMark === 'function' && payrollLaterWeekMark\(p\.user\.id, bounds\.startYmd\)\)/);
});

test("the payroll page explains «с прошлых недель» and an overpayment", () => {
  assert.match(html, /payrollCarryNoteHtml\(p\.user\.id, start/);
  assert.match(html, /Переплата на начало/);
  assert.match(load("payrollCarryNoteHtml"), /role !== 'owner'/);
});

test("«с прошлых недель» starts at the first real date: empty dates and 1 January 1970 are skipped", () => {
  const context = vm.createContext({
    db: {
      orders: [
        { createdAt: null, paidAt: null, installationDoneAt: "", actSignedAt: "T12:00:00.000Z" },
        { createdAt: 0, paidAt: "1970-01-01T00:00:00.000Z" },
        { createdAt: "2025-07-31T18:00:00Z", installationDoneAt: "2025-08-04T18:00:00Z" },
      ],
      users: [{ id: "u", hiredAt: null, createdAt: "1970-01-01T00:00:00Z", payConfig: { guaranteedSince: "" } }],
      payrollWeekMarks: [],
    },
    calcUserPayoutForPeriod: () => ({ total: 0 }),
    payrollPaidForPeriod: () => 0,
  });
  vm.runInContext(names.map(load).join("\n"), context);
  assert.equal(context.payrollCarryStart().toISOString(), "2025-07-31T18:00:00.000Z");
});

test("two partial payments carry only the remainder, reject overpayment and undo just the last one", () => {
  const c = sandbox([{at:"2026-12-16T12:00:00Z",amount:3000}],[]);
  const errors: string[] = [];
  let n = 0;
  Object.assign(c, { state:{currentUserId:"owner"},currentUser:()=>({role:"owner"}),uid:()=>String(++n),
    confirm:()=>true,alert:(msg:string)=>errors.push(msg),save:()=>{},render:()=>{} });
  vm.runInContext(["payrollMarkWeekPaid","payrollUndoWeekPaid"].map(load).join("\n"),c);
  const mark = (s:string) => c.payrollMarkWeekPaid("u","2026-12-14",s,"2026-12-16");
  const due = () => c.payrollCarryBefore("u",new Date("2026-12-21T08:00:00Z"));
  mark("1000.25");
  mark("300,15");
  assert.equal(due(),1699.6);
  for(const invalid of ["1700", "0", "-1", "abc","1.001"]) mark(invalid);
  assert.equal(errors.length,5);
  mark("1699.60");
  assert.equal(due(),0);
  c.payrollUndoWeekPaid("u","2026-12-14");
  assert.equal(due(),1699.6);
  c.currentUser=()=>({role:"manager"});
  mark("100");
  assert.equal(due(),1699.6);
});

test("the owner can correct an imported manual receipt, including unverified manual card marks but never linked receipts", () => {
  const manual = {id:"pay", amount:3000,method:"zelle",confirmed:true};
  const order = {payments:[manual],paid:3000,number:"example",timeline:[],paymentCorrections:[]};
  const c = vm.createContext({getOrder:()=>order,historyCardEditable:()=>true,historyIsDraft:()=>false,currentUser:()=>({role:"owner"}),
    state:{currentUserId:"owner"},orderPaidTotal:()=>manual.amount,orderRevenue:()=>3000,orderPaidBeforeCrm:()=>false,
    alert:()=>{},confirm:()=>true,fmtMoneyCents:String,save:()=>{},historyRefresh:()=>{}});
  vm.runInContext(["historyEditableReceipt","historyCorrectReceipt"].map(load).join("\n"),c);
  c.historyCorrectReceipt("o","pay",3000,"1200.15","manual entry");
  assert.equal(order.paid,1200.15);
  assert.equal(manual.amount,1200.15);
  assert.equal(order.paymentCorrections.length,1);
  assert.equal(c.historyEditableReceipt(order,{...manual,bankTransactionId:"t"}),false);
  assert.equal(c.historyEditableReceipt(order,{...manual,method:"card"}),false);
  const card = {id:"old",amount:2500,recordedAt:"2026-12-21", recordedBy:"owner",method:"card"};
  assert.equal(c.historyEditableReceipt(order,card),true);
  assert.equal(c.historyEditableReceipt(order,{...card,stripeChargeId:"verified"}),false);
  c.historyCorrectReceipt("o","pay",3000,"0","stale");
  assert.equal(order.paid,1200.15);
});

test("Zelle matches only a single confirmed recipient and flags near-date duplicates", () => {
  const old = {id:"a",name:"ZELLE TO INSTALLER ZELLE",day:"2026-12-15",amount:100};
  const tx = {...old,id:"b",day:"2026-12-31",name:"ZELLE TO INSTALLER"};
  const db = { payrollWeekMarks: [{userId:"a",bankTransactionId:"a"}], payrollPayments:[{userId:"a",amount:100,paidOn:"2026-12-30"}] };
  const c = vm.createContext({db,state:{_zelleFeed:[old,tx]}});
  vm.runInContext(["payrollZelleDuplicate","payrollZelleCandidate","payrollZelleUsed"].map(load).join("\n"),c);
  assert.equal(c.payrollZelleCandidate(tx),"a");
  assert.equal(c.payrollZelleUsed(old),true);
  assert.equal(c.payrollZelleUsed(tx),false);
  assert.equal(c.payrollZelleDuplicate(tx,"a"),true);
  assert.equal(c.payrollZelleDuplicate(tx,"b"),false);
  db.payrollWeekMarks.push({userId:"b",bankTransactionId:"a"});
  assert.equal(c.payrollZelleCandidate(tx),"");
});
