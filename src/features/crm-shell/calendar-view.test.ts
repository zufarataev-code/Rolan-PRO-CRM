import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { calendarViewHref, readCalendarView, safeCalendarReturnTo } from "./calendar-view";
import { calendarEventHref } from "./calendar-route";
import { safeCrmReturnTo } from "./return-to";

test("calendar URL restores the exact day, week, month, selected day and filters without carrying role data", () => {
  for (const mode of ["day","week","month"] as const) {
    const view = {mode,anchor:"2026-12-19",selected:"2026-12-21",kind:"install",showMap:false,mapScope:"day" as const,districtPeriod:"6" as const,district:"Westlake Village · Южный район"};
    const href=calendarViewHref(view);
    assert.deepEqual(readCalendarView(href.split("?")[1],"2026-12-30",true),view);
    assert.equal(safeCalendarReturnTo(href),href);
    assert.equal(safeCrmReturnTo(href),href);
    for (const role of ["owner","manager","measurer","installer"] as const) {
      const link=new URL(calendarEventHref({projectId:"p",consultationId:"",leadId:""},role,href),"https://crm.test");
      assert.equal(link.searchParams.get("returnTo"),href);
      if(role==="installer"||role==="measurer") {
        assert.equal(link.pathname,"/legacy-crm");
        assert.equal(link.hash,"#/order/p/card");
      } else assert.equal(link.pathname,"/crm/projects/p");
    }
  }
});

test("invalid and unrelated query fields cannot create a calendar filter or a return outside the CRM", () => {
  assert.deepEqual(readCalendarView("?mode=annual&day=2026-02-30&selected=2026-01-32&kind=evil&map=bad&mapScope=month&districtPeriod=9&district64=%%%&role=owner&returnTo=https://evil.test","2026-12-30",false),
    {mode:"week",anchor:"2026-12-30",selected:"2026-12-30",kind:"all",showMap:false,mapScope:"period",districtPeriod:"12",district:""});
  for(const bad of ["https://evil.test","//evil.test","/crm/other","/crm/calendar/../evil","/crm/calendar?returnTo=https://evil.test","/crm/calendar%2F..","/crm/calendar?day=x#evil"]) {
    assert.equal(safeCalendarReturnTo(bad),null);
    const link=new URL(calendarEventHref({projectId:"p",consultationId:"",leadId:""},"measurer",bad),"https://crm.test");
    assert.equal(link.searchParams.get("returnTo"),null);
    assert.equal(link.pathname,"/legacy-crm");
  }
});

test("the legacy field calendar back button validates and follows only the same calendar URL", async () => {
  const html=readFileSync("private/legacy/rolanpro-crm-cloud.html","utf8");
  const start=html.indexOf("function fieldCalendarReturnHref(");
  const end=html.indexOf("\nfunction selectAppView",start);
  const assigned:string[]=[];
  const location={search:"",assign:(href:string)=>assigned.push(href)};
  const context=vm.createContext({URLSearchParams,location,state:{view:"orderDetails",openOrderId:"p"}});
  vm.runInContext(html.slice(start,end),context);
  const href="/crm/calendar?mode=week&day=2026-12-19&kind=install";
  location.search="?returnTo="+encodeURIComponent(href);
  vm.runInContext("openFieldCalendar()",context);
  assert.equal(assigned.at(-1),href);
  location.search="?returnTo="+encodeURIComponent("https://evil.test");
  vm.runInContext("openFieldCalendar()",context);
  assert.equal(assigned.at(-1),"/crm/calendar");
  assert.match(html,/fieldCalendarReturnHref\(\)\s*\? '<button[^>]*onclick="returnFromFieldCalendarProject\(\)">← Календарь/);
  location.search="?returnTo="+encodeURIComponent(href);
  Object.assign(context,{cloudHasPendingChanges:()=>true,cloudPersistConfirmed:async()=>false,alert:()=>{}});
  const count=assigned.length;
  await vm.runInContext("returnFromFieldCalendarProject()",context);
  assert.equal(assigned.length,count,"a failed save does not discard work");
  Object.assign(context,{cloudPersistConfirmed:async()=>true});
  await vm.runInContext("returnFromFieldCalendarProject()",context);
  assert.equal(assigned.at(-1),href);
});

test("installer technical card returns to the calendar only when opened from it", () => {
  const html=readFileSync("private/legacy/rolanpro-crm-cloud.html","utf8");
  const start=html.indexOf("function renderInstallerTechnicalWorkspace(");
  const end=html.indexOf("\nfunction renderOrderDetails(",start);
  const context=vm.createContext({
    fieldCalendarReturnHref:()=>"/crm/calendar?mode=day&day=2026-12-19",
    orderAddress:()=>"",measureAllWindows:()=>[],installerOrderPrimaryAction:()=>({}),
    installerPayStatus:()=>({amount:0}),fmtMoney:()=>"0",academyEsc:(s:string)=>s,
    fmtInstallSpan:()=>"",getOrderStatus:()=>({color:""}),T:()=>"",
    renderOrderActionCard:()=>"",projectLines:()=>[],renderInstallerServiceProgress:()=>"",
    renderTechnicalSheetHtml:()=>"",
  });
  vm.runInContext(html.slice(start,end),context);
  const render=()=>vm.runInContext("renderInstallerTechnicalWorkspace({id:'p',number:'P1'}, {}, {id:'installer'})",context) as string;
  assert.match(render(),/class="btn-ghost order-clean-back" onclick="returnFromFieldCalendarProject\(\)">← Календарь/);
  Object.assign(context,{fieldCalendarReturnHref:()=>""});
  assert.match(render(),/onclick="state.view='installations'; location.hash=''; render\(\);">← Работы/);
  assert.doesNotMatch(render(),/returnFromFieldCalendarProject/);
});
