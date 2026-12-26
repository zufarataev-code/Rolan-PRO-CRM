import assert from "node:assert/strict";
import test from "node:test";
import {addHistory, comparison, monthRows, safeBankAccounts, sumTimeline, validDay} from "./model";
import type {History} from "@/features/client-history/economics";
test("year, cross-year, leap date and invalid custom range",()=>{
  assert.equal(monthRows("2026-01-01","2026-12-26").length,12);
  assert.deepEqual(monthRows("2025-11-15","2026-01-02").map(r=>r.month),["2025-11","2025-12","2026-01"]);
  assert.equal(validDay("2026-02-29"),false);
  assert.equal(validDay("2024-02-29"),true);
  assert.equal(monthRows("2026-12-01","2026-01-01").length,0);
});
test("historical green project invoice and paid amount remain separate; missing bill isn't zero revenue",()=>{
  const rows=monthRows("2026-01-10","2026-02-15");
  const h={rows:[
    {history:{state:"done",day:"2026-01-15"},bill:20000,paid:5000},
    {history:{state:"done",day:"2026-01-16"},bill:null,paid:null},
    {history:{state:"done",day:"2026-01-09"},bill:90000,paid:90000},
    {history:{state:"verify",day:"2026-01-15"},bill:100000,paid:100000}
  ]} as unknown as History;
  addHistory(rows,h,"2026-01-10","2026-02-15");
  const total=sumTimeline(rows);
  assert.equal(total.historyDone,2);assert.equal(total.historyValue,200);assert.equal(total.historyPaid,50);assert.equal(total.historyMissing,1);
  assert.equal(total.journalIn,0);assert.equal(total.bankIn,0);
});
test("ambiguous duplicated bank identities are excluded instead of doubled",()=>{
  const base={institution:"BMO",mask:"1234",type:"depository",subtype:"checking"};
  assert.deepEqual(safeBankAccounts([{...base,id:"1"},{...base,id:"2"},{...base,id:"3",mask:"2222"},{...base,id:"4",mask:null}]),{ids:["3"],excludedAccounts:3});
  assert.equal(comparison(100,0),null);assert.equal(comparison(125,100),25);
});

test("AI receives only specified aggregate values, no client or raw account detail",async()=>{
  const {analyticsPrompt}=await import("./model");
  const row={...monthRows("2026-01-01","2026-01-31")[0],journalIn:1234,customer:"SENSITIVE",accountId:"PRIVATE"};
  const input={rows:[row],from:"2026-01-01",to:"2026-01-31",historyScope:null,historyAsOf:null,bank:{available:false,excludedAccounts:0,latestSync:null}};
  const prompt=analyticsPrompt(input);
  assert.match(prompt,/1234\.00 USD/);
  assert.match(prompt,/Банк не подтвержден/);
  assert.match(prompt,/Чистая\/валовая прибыль не сверена/);
  assert.doesNotMatch(prompt,/SENSITIVE|PRIVATE/);
});
