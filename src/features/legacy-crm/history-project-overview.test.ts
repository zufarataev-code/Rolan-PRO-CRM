import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
const html=readFileSync("private/legacy/rolanpro-crm-cloud.html","utf8");
const stages=readFileSync("private/legacy/production-stages.js","utf8");
const fn=(s:string,n:string)=>s.slice(s.indexOf("function "+n+"("),s.indexOf("\n}\n",s.indexOf("function "+n+"("))+3);
test("historical project defaults to one overview; explicit edit or unconfirmed draft alone uses entry form",()=>{
  const f=fn(html,"renderOrderDetails");
  assert.match(f,/\(plainEditOpen \|\| \(orderIsHistoricalDraft\(o\)/);
  assert.match(f,/historyCardEditable\(o\) && !\(typeof projectEditLocked === 'function' && projectEditLocked\(o,u\)\)/);
  assert.match(f,/projectIsHistory\(o\) && !orderIsHistoricalDraft\(o\) && canSeeMoney && \['owner','manager'\].includes\(u.role\)/);
  assert.ok(f.indexOf("renderHistoricalProjectOverview(o, c, u)")<f.indexOf("renderOrderCleanDetails(o, c, u"));
});
test("historical overview reads existing economics and project facts, and has no live stage / sync commands",()=>{
  const f=fn(stages,"renderHistoricalProjectOverview");
  assert.match(f,/projectOwnerFinanceHtml\(o,u,\{historical:true,compact:true\}\)/);
  assert.match(f,/u\?\.role === 'owner' && orderUserCanSeeInternalEconomics/);
  assert.match(f,/orderRevenue\(o\)/);
  assert.match(f,/orderPaidBeforeCrm\(o\)/);
  assert.match(f,/projectEditStart/);
  assert.match(f,/renderOrderCleanProgress\(o,\{model:true,reference:true,historical:true\}\)/);
  assert.doesNotMatch(f,/premiumSyncClientProposal|historyMarkDone|historyFinish|markDepositReceived|projectSetServiceProgress|openProjectInvoice|save\(\)/);
});
test("normal order entry clears previous edit and historical editor returns same id to overview",()=>{
  assert.match(fn(html,"openOrder"),/state\.plainEditOrderId = null/);
  assert.match(fn(stages,"historyDone"),/historyOpenFullCard\(oid\); return/);
  assert.match(fn(stages,"historyOpenFullCard"),/state\.openOrderId = oid/);
});
test("historical TintWiz overview exposes the same guarded direction review action as the editor",()=>{
  assert.match(fn(stages,"renderHistoricalProjectOverview"),/projectWizDirectionNoticeHtml\(o\)/);
  const notice=fn(stages,"projectWizDirectionNoticeHtml");
  assert.match(notice,/!projectIsWizImport\(o\) \|\| o\._directionCheckedAt \|\| !projectDirectionCanMove\(o\)/);
  assert.match(notice,/openProjectDirectionWindow/);
  assert.match(notice,/projectWizDirectionConfirm/);
});

test("completed overview uses the existing conditional claim link, without a new claim action",()=>{
  const f=fn(stages,"renderHistoricalProjectOverview");
  assert.match(f,/const claimNotice = typeof claimProjectBarHtml === 'function' \? claimProjectBarHtml\(o\) : ''/);
  assert.match(f,/claimNotice \? /);
  assert.doesNotMatch(f,/claimCreate|openClaimCreate/);
});


test("historical overview reads inline measured service geometry rather than showing false missing dimensions",()=>{
  const f=fn(stages,"renderHistoricalProjectOverview");
  assert.match(f,/projectActiveQuickLines\(o\).*historyMeasuresComplete\(historyLineMeasures\(line\)\)/);
  assert.match(f,/historyMeasureCount\(historyLineMeasures\(line\)\)/);
  assert.match(f,/historyMeasuresSqft\(historyLineMeasures\(line\)\)/);
  assert.match(f,/inlineCount && canEditHistory \? `projectEditStart/);
  assert.match(f,/fmtMoneyCents\(Number\(line.price\)\/Number\(line.qty\)\)/);
});
