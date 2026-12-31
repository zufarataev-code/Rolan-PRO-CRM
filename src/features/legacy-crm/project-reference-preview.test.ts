import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import vm from "node:vm";
const html=readFileSync("private/legacy/rolanpro-crm-cloud.html","utf8");
const stages=readFileSync("private/legacy/production-stages.js","utf8");
const fn=(s:string,n:string)=>{
  const start=s.indexOf(`function ${n}(`);
  const end=s.indexOf("\n}\n",start);
  assert.ok(start>=0&&end>start,n);
  return s.slice(start,end+3);
};
test("reference office header uses rendered progress model, actual finance and owner gate",()=>{
  const header=fn(html,"projectReferenceHeaderHtml");
  assert.match(header,/renderOrderCleanProgress\(o, \{ model: true, reference: true \}\)/);
  assert.match(header,/orderPaidTotal\(o\)/);
  assert.match(header,/orderExpectedDeposit\(o\)/);
  assert.match(header,/orderClientOwes\(o\)/);
  assert.match(header,/internalEconomics \?/);
  assert.match(header,/notices\.trim\(\)/);
  assert.match(header,/renderOrderActionCard\(actualNext\)/);
  assert.match(fn(html,"renderProjectCommandHeader"),/office && money && typeof projectReferenceHeaderHtml/);
});
test("reference document grid exposes only real commands and marks unavailable documents as disabled",()=>{
  const c:any=vm.createContext({academyEsc:(x:any)=>String(x??''),windowQtyOf:(win:any)=>win.qty||1,projectWindowsWord:()=>"окон",openContractorJob:()=>{}});
  vm.runInContext([fn(stages,"projectReferenceDocGroups"),fn(stages,"projectReferenceDocs")].join("\n"),c);
  const draft=c.projectReferenceDocs({id:"o"},null,[],[{win:{qty:3}}]);
  assert.equal(draft.count,6);
  assert.match(draft.html,/openProjectInvoice\('o'\)/);
  assert.match(draft.html,/openWorkOrder\('o'\)/);
  assert.match(draft.html,/printTechnicalSheet\('o'\)/);
  assert.match(draft.html,/openProjectSizes\('o'\)/);
  assert.match(draft.html,/3 окон/);
  assert.match(draft.html,/Клиенту[\s\S]*Команде[\s\S]*После монтажа/);
  assert.doesNotMatch(draft.html,/onclick="openSignedActDocument/);
  assert.doesNotMatch(draft.html,/onclick="premiumApplyClientOptions/);
  const signed=c.projectReferenceDocs({id:"o",actSignature:{name:"QA"}},{status:"Accepted",canonicalProposalId:"qa"},[],[{win:{qty:3}}]);
  assert.equal(signed.count,8);
  assert.match(signed.html,/onclick="openSignedActDocument\('o'\)"/);
  assert.match(signed.html,/onclick="premiumApplyClientOptions\('o'\)"/);
});
test("reference tabs are UI-only and keep each project's selected tab",()=>{
  let rendered=0;
  const c:any=vm.createContext({state:{},preservePositionForNextRender:()=>{},render:()=>rendered++});
  vm.runInContext(fn(stages,"projectReferenceTab"),c);
  c.projectReferenceTab("a","notes");c.projectReferenceTab("b","history");
  assert.equal(c.state.projectReferenceTabs.a,"notes");
  assert.equal(c.state.projectReferenceTabs.b,"history");
  c.projectReferenceTab("a","invalid");
  assert.equal(c.state.projectReferenceTabs.a,"notes");
  assert.equal(rendered,2);
  const feed=fn(stages,"projectReferenceFeedHtml");
  assert.match(feed,/staffNotesHtml\(o\)/);
  assert.match(feed,/projectTouchTrackerHtml\(o,c,u,money/);
  assert.match(feed,/projectFeedHistoryHtml\(o,u\)/);
  assert.match(feed,/installerAdjustmentPanelHtml\(o\)/);
  assert.match(feed,/projectRunningDepositHtml\(o,/);
  assert.match(feed,/projectCardGateChecklist\(o,/);
  assert.match(feed,/projectPassVisitHtml\(o\)/);
});

test("reference scope keeps one service ledger and no nested scroll, without changing shared edit actions",()=>{
  const scope=fn(stages,"renderProjectCardServices");
  assert.match(scope,/data-compact-scope/);
  assert.match(scope,/referenceCompact \? '' : `<div class="project-service-ledger-head"/);
  assert.match(scope,/referenceMaterial \+ officeFacts/);
  assert.match(scope,/referenceCompact \? referenceDetails : ''/);
  assert.match(scope,/referenceCompact \? `<details class="project-ref-schedule"><summary>Подсказки по составу проекта/);
  assert.match(scope,/projectCardSetPrice/);
  assert.match(scope,/projectCardRemoveLine/);
  assert.match(scope,/projectTotalEditHtml\(o\)/);
  assert.match(html,/\[data-compact-scope\] .project-service-list \{\s*max-height:none; overflow:visible/);
});

test("sent discounted quote, requested deposit and payment remain distinct from internal calculation",()=>{
  const order = {id:"qa",number:"QA-1",status:"proposal_sent",paid:0,kpOnline:{proposalId:"p1",depositId:"d1",depositStatus:"pending",amount:7581.51,signedAt:""}};
  const proposal = {canonicalProposalId:"p1",status:"Viewed"};
  let owes = false;
  const c:any = vm.createContext({
    state:{},getPremiumProposalByOrder:()=>proposal,orderExpectedDeposit:()=>12635.84,orderPaidTotal:()=>0,
    orderClientOwes:()=>owes,orderPaidBeforeCrm:()=>false,orderDebt:()=>15163.02,orderRevenue:()=>25271.67,
    projectCardDebtLabel:()=>owes?"Остаток":"К оплате",statusLabel:()=>"КП отправлено",
    renderOrderCleanProgress:(_o:any, opts:any)=>opts.model?{hue:"#ffaa00",current:3,overall:40,position:3,count:8,label:"КП"}:"",
    academyEsc:(v:any)=>String(v??""),fmtMoneyCents:(v:number)=>"$"+v.toFixed(2),
    projectPassHtml:()=>"",projectReferenceTeamHtml:()=>"",renderOrderActionCard:()=>"",
  });
  vm.runInContext(["projectReferenceCaptureQuote","projectReferenceQuoteEvidence","projectReferenceHeaderHtml"].map(n=>fn(html,n)).join("\n"),c);
  const before=JSON.stringify(order);
  const draw=()=>c.projectReferenceHeaderHtml(order,{name:"QA"},null,{user:{role:"owner"},internalEconomics:false,view:{label:"Сумма по строкам",amount:25271.67,noteHtml:"",waiting:false},totals:{},area:1684.78,rate:"$15",notices:"",finances:""});
  // Before the existing server fetch returns, the linked deposit is real but the sent total is unknown.
  let page=draw();
  assert.match(page,/Аванс запрошен<\/span><b>\$7581\.51/);
  assert.doesNotMatch(page,/Аванс запрошен \d+%|data-project-sent-quote|\$12635\.84/);
  assert.match(page,/КП не принято/);
  const response={proposal_id:"p1",selected_total_amount:15163.02,status:"viewed"};
  assert.equal(c.projectReferenceCaptureQuote(order,proposal,response),true);
  assert.equal(c.projectReferenceCaptureQuote(order,proposal,response),false);
  page=draw();
  assert.match(page,/Сумма по строкам<\/span><b>\$25271\.67/);
  assert.match(page,/data-project-sent-quote>КП отправлено: <b>\$15163\.02/);
  assert.match(page,/Аванс запрошен 50%<\/span><b>\$7581\.51/);
  assert.match(page,/Оплачено<\/span><b>\$0\.00/);
  assert.match(page,/КП не принято/);
  assert.match(page,/Просмотр КП зафиксирован/);
  assert.doesNotMatch(page,/Клиент открыл КП|Аванс запрошен 30%|\$12635\.84/);
  // An old or different version is never attached to a replacement quote.
  proposal.canonicalProposalId="p2";
  assert.equal(c.projectReferenceCaptureQuote(order,proposal,response),false);
  const evidence=c.projectReferenceQuoteEvidence(order,proposal);
  assert.equal(evidence.sent,null);
  assert.equal(evidence.requested,null);
  assert.equal(JSON.stringify(order),before);
  // The display cache follows the existing server read, not another request or a payment write.
  const sync=fn(stages,"premiumApplyServerProposalState");
  assert.match(sync,/prop\.canonicalProposalId !== answeredId\) return false;[\s\S]*?projectReferenceCaptureQuote\(o, prop, server\)/);
  const capture=fn(html,"projectReferenceCaptureQuote");
  assert.doesNotMatch(capture,/\b(?:fetch|save|addOrderPayment)\(/);
});
