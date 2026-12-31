import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/lib/auth/password";
import { assertServerUsesTestDatabase } from "./guard";
import { addDays } from "../src/features/crm-shell/calendar";
import { calendarViewHref, readCalendarView } from "../src/features/crm-shell/calendar-view";

const BASE=process.env.E2E_BASE_URL || "http://127.0.0.1:3000";
type Role="owner"|"manager"|"measurer"|"installer";
const cases: readonly [Role, number, "week"|"day"|"month"][]=[
  ["owner",1280,"week"], ["owner",390,"day"], ["manager",1280,"month"], ["manager",390,"week"],
  ["measurer",1280,"week"], ["measurer",390,"month"], ["installer",1280,"day"], ["installer",390,"week"],
];

async function main(){
  const prisma=new PrismaClient();
  await assertServerUsesTestDatabase(BASE,prisma);
  const {chromium}=createRequire(process.cwd()+"/package.json")(process.env.E2E_PLAYWRIGHT_MODULE||"playwright");
  const original=await prisma.legacyWorkspace.findUniqueOrThrow({where:{workspace_id:"primary"}});
  const payload=structuredClone(original.payload) as any;
  const cards=payload.users as {id:string;role:string}[];
  const people: Record<Role,{id:string;email:string}>=Object.fromEntries((["owner","manager","measurer","installer"] as const).map(role=>[role,{
    id:cards.find(c=>c.role===role)?.id||"",
    email:(role==="measurer"?"consultant":role)+"@rolanpro.local"
  }])) as Record<Role,{id:string;email:string}>;
  for(const role of Object.keys(people) as Role[])assert.ok(people[role].id,"test staff "+role);
  const otherInstaller=cards.find(c=>c.role==="installer"&&c.id!==people.installer.id)?.id;
  const otherMeasurer=cards.find(c=>c.role==="measurer"&&c.id!==people.measurer.id)?.id;
  assert.ok(otherInstaller&&otherMeasurer,"test workspace has another field staff member");
  const password=randomUUID();
  const today=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const target=addDays(today,-7);
  const order=(id:string,install:boolean,assignedTo:string)=>({
    id,number:"QA-"+id,clientId:"return-"+id,address:"100 Test St, Los Angeles, CA",status:install?"installation_scheduled":"measurement_scheduled",
    createdAt:target+"T12:00:00-08:00",managerId:people.manager.id,installerIds:install?[assignedTo]:[],measurerId:install?"":assignedTo,
    ...(install?{installationAt:target+"T20:00:00Z"}:{measurementAt:target+"T20:00:00Z"}),serviceType:"solar_film",
    extraServices:[],extraExpenses:[],payments:[],timeline:[],measurements:{rooms:[]},paid:0,
  });
  payload.orders=[order("cal-return-measure",false,people.measurer.id),order("cal-return-install",true,people.installer.id),
    order("cal-return-other-measure",false,otherMeasurer),order("cal-return-other-install",true,otherInstaller)];
  payload.clients=payload.orders.map((o:any)=>({id:o.clientId,name:o.id,address:o.address,phone:"+13105550123",email:"return@example.com",createdAt:target}));
  payload.tasks=[];
  let browser:any;
  try{
    for(const role of Object.keys(people) as Role[]){
      const p=people[role];await prisma.user.update({where:{email:p.email},data:{password_hash:hashPassword(password),must_change_password:false,legacy_user_ids:[p.id]}});
    }
    await prisma.legacyWorkspace.update({where:{workspace_id:"primary"},data:{payload,revision:{increment:1}}});
    browser=await chromium.launch({headless:true});
    for(const [role,width,mode] of cases){
      const context=await browser.newContext({viewport:{width,height:width<500?844:900},timezoneId:"America/Los_Angeles",reducedMotion:"reduce",...(width<500?{isMobile:true,hasTouch:true}: {})});
      const theme = (role === "owner" || role === "measurer") === (width === 390) ? "emerald" : "light";
      await context.addInitScript((theme:string)=>{try{localStorage.setItem("rp-crm-calendar-map","0");localStorage.setItem("rolanpro.crm.theme.v1",theme)}catch{}},theme);
      const login=await context.request.post(BASE+"/api/v1/auth/login",{data:{email:people[role].email,password}});assert.equal(login.status(),200,role+" login");
      await context.addCookies((await context.cookies()).map((c:any)=>({...c,secure:false})));
      // Opening and closing are navigation only. Block background writes in the fixture.
      await context.route("**/api/**",(route:any)=>{
        const req=route.request();if(req.method()==="GET"||req.method()==="HEAD")return route.continue();
        if(new URL(req.url()).pathname==="/api/v1/legacy-crm/state")return route.fulfill({json:{data:{revision:req.postDataJSON()?.revision,updated_at:new Date().toISOString()}}});
        return route.fulfill({status:503,json:{error:{message:"blocked by calendar return test"}}});
      });
      await context.route(/^https:\/\/(photon\.komoot\.io|nominatim\.openstreetmap\.org|router\.project-osrm\.org)\//,(route:any)=>route.abort());
      const page=await context.newPage();
      const kind=role==="installer"?"install":"measure";
      const id=kind==="install"?"cal-return-install":"cal-return-measure";
      const initial=calendarViewHref({mode,anchor:mode==="week"?today:target,selected:mode==="week"?today:target,kind:"all",showMap:false,mapScope:"period",districtPeriod:"12",district:""});
      await page.goto(BASE+initial,{waitUntil:"domcontentloaded"});
      const modeText={week:"Неделя",day:"День",month:"Месяц"}[mode];
      const period=page.getByRole("group",{name:"Дата работ",exact:true});
      await period.getByRole("button",{name:modeText,exact:true}).waitFor({timeout:45_000});
      if(mode==="week")await period.getByRole("button",{name:"Назад",exact:true}).click();
      else{
        await period.getByRole("button",{name:"Назад",exact:true}).click();
        await period.getByRole("button",{name:"Вперёд",exact:true}).click();
      }
      const filter=page.locator("ol.crm-cal-kinds button").filter({hasText:kind==="install"?"Монтажи":"Замеры"});
      await filter.click();
      const event=page.locator(`a[href*="${id}"]:visible`).first();
      await event.waitFor({timeout:30_000});
      const expected=page.url();
      assert.equal(readCalendarView(new URL(expected).search,today,true).kind,kind);
      assert.equal(readCalendarView(new URL(expected).search,today,true).mode,mode);
      assert.equal(readCalendarView(new URL(expected).search,today,true).anchor,mode==="month"?target.slice(0,8)+"01":target);
      if(role==="measurer")assert.equal(await page.locator('a[href*="cal-return-other-measure"]:visible').count(),0);
      if(role==="installer")assert.equal(await page.locator('a[href*="cal-return-other-install"]:visible').count(),0);
      const href=await event.getAttribute("href");
      assert.equal(new URL(href!,BASE).searchParams.get("returnTo"),new URL(expected).pathname+new URL(expected).search);
      await event.click();
      let back:any=null;
      for(let i=0;i<180&&!back;i++){
        for(const frame of page.frames()){
          const candidate=frame.locator(".order-clean-back").first();
          if(await candidate.isVisible().catch(()=>false)){back=candidate;break;}
        }
        if(!back)await page.waitForTimeout(250);
      }
      assert.ok(back,role+" project card back button did not open");
      if(role==="installer"||role==="measurer")assert.match(await back.innerText(),/Календарь/);
      // A saved edit may still be waiting for the server ack. Use an isolated
      // acknowledged-save fixture on the actual working frame; never touch a live record.
      if (role === "owner" && width === 390) {
        const frame = page.frames().find((f:any) => /legacy-crm/.test(f.url()));
        assert.ok(frame);
        await frame!.evaluate(() => {
          const win = window as any;
          win.__returnSaveCalls = 0;
          win.cloudHasPendingChanges = () => true;
          win.cloudPersistConfirmed = () => {
            win.__returnSaveCalls++;
            return new Promise<boolean>(resolve => { win.__ackReturnSave = resolve; });
          };
        });
        await back.click();
        await frame!.locator('[data-rp-calendar-return]').waitFor({state:"visible"});
        assert.match(await frame!.locator('[data-rp-calendar-return]').innerText(), /Сохраняю/);
        assert.equal(await frame!.evaluate(() => document.querySelector('.app-shell')?.getAttribute('data-view')), 'orderDetails', "legacy onclick must not render old screen before save");
        assert.match(new URL(page.url()).pathname, /^\/crm\/projects\//);
        assert.equal(await frame!.evaluate(() => (window as any).__returnSaveCalls), 1);
        await frame!.evaluate(() => { (window as any).__ackReturnSave(true); (window as any).cloudHasPendingChanges=()=>false; });
      } else await back.click();
      await page.waitForURL(expected,{timeout:30_000});
      await page.locator(`a[href*="${id}"]:visible`).first().waitFor({timeout:30_000});
      assert.equal(await filter.getAttribute("aria-pressed"),"true");
      assert.equal(await period.getByRole("button",{name:modeText,exact:true}).getAttribute("aria-pressed"),"true");
      if(role==="owner"&&width===390||role==="installer"&&width===390){
        await page.locator(`a[href*="${id}"]:visible`).first().click();
        await page.waitForURL((url:URL)=>url.pathname==="/legacy-crm"||url.pathname.startsWith("/crm/projects/"));
        await page.goBack();
        await page.waitForURL(expected,{timeout:30_000});
        await page.locator(`a[href*="${id}"]:visible`).first().waitFor({timeout:30_000});
      }
      // The parked legacy frame can finish an old hashchange after browser
      // Back. Reproduce that delayed message while the native calendar is
      // visible: it must not take the user back into the project.
      if (role === "owner" && width === 390) {
        await page.evaluate((projectId: string) => {
          window.dispatchEvent(new MessageEvent("message", {
            origin: window.location.origin,
            data: { type: "rp-crm-navigate", href: "/crm/projects/" + projectId + window.location.search },
          }));
        }, id);
        await page.waitForTimeout(500);
        assert.equal(page.url(), expected, "parked frame must not reopen the calendar project");
        assert.equal(await filter.getAttribute("aria-pressed"), "true");
      }
      // Today is the only intentional reset, using precisely the shared control.
      await period.getByRole("button",{name:"Сегодня",exact:true}).click();
      await page.waitForURL((url:URL)=>{
        const restored=readCalendarView(url.search,today,true);
        return restored.mode==="day"&&restored.anchor===today&&restored.selected===today&&restored.kind===kind;
      });
      assert.equal(await period.getByRole("button",{name:"День",exact:true}).getAttribute("aria-pressed"),"true");
      console.log("calendar period restored",role,width,mode,kind,theme);
      await context.close();
    }
  }finally{
    await prisma.legacyWorkspace.update({where:{workspace_id:"primary"},data:{payload:original.payload as object,revision:{increment:1}}});
    await browser?.close();await prisma.$disconnect();
  }
}
main().catch(error=>{console.error(error);process.exit(1);});
