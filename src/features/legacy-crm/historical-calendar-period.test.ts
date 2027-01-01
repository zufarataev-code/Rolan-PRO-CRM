import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import {readFileSync} from "node:fs";
const stages=readFileSync("private/legacy/production-stages.js","utf8");
const html=readFileSync("private/legacy/rolanpro-crm-cloud.html","utf8");
const shell=readFileSync("private/legacy/crm-shell-models.js","utf8");
const fn=(source:string,name:string)=>{const start=source.indexOf("function "+name+"(");assert.ok(start>=0,name);return source.slice(start,source.indexOf("\n}\n",start)+3);};
const fixture=()=>({id:"imported",_imported:true,_importSource:"wiz",status:"completed",projectStartedAt:"2026-11-19T20:00:00Z",projectEndedAt:"2026-12-09T20:00:00Z",installationDoneAt:"2026-12-09T20:00:00Z",installationAt:"2026-11-19T08:00:00Z",serviceSchedules:[{id:"direction:protective_film",installerIds:["a","b"],installationAt:"2026-11-19T08:00:00Z",endsAt:""}],paid:40164.92,payments:[{id:"existing"}],payouts:[{id:"existing"}]});
function context(role="owner",id="owner") {
 const ctx:any={currentUser:()=>({role,id}),projectServiceGroups:()=>[{id:"direction:protective_film",name:"Protective"}],projectServiceAssignment:(o:any)=>o.serviceSchedules[0],orderEventInfo:()=>({title:"Монтаж",short:"Монтаж",icon:"x"}),installWorkKind:()=>"film",calendarEventInstant:(d:string)=>new Date(d+"T20:00:00Z")};
 vm.createContext(ctx);vm.runInContext(["calendarHistoricalProjectRange","payrollLaYmd","payrollAddDays"].map(n=>fn(stages,n)).join("\n"),ctx);
 return ctx;
}
test("Nov 19–Dec 9: 21 calendar days as read-only project period, not 21 installed visits or payroll trips",()=>{
 const o=fixture(), original=JSON.stringify(o), ctx=context();
 const events=ctx.calendarHistoricalProjectRange(o,"install");
 assert.equal(events.length,21);
 assert.equal(events[0].dt.toISOString().slice(0,10),"2026-11-19");assert.equal(events.at(-1).dt.toISOString().slice(0,10),"2026-12-09");
 assert.ok(events.every((event:any)=>event.historicalRange&&event.info.short==="Период"&&event.service.name.includes("не журнал визитов")));
 assert.equal(new Set(events.map((e:any)=>e.id)).size,21);
 assert.equal(events.at(-1).service.days,21);
 assert.equal(JSON.stringify(o),original);assert.equal(o.serviceSchedules[0].endsAt,"");
});
test("owner and manager, assigned installer only; other roles and conflicting or actual source visits stay on normal projection",()=>{
 const o=fixture();
 assert.equal(context("manager").calendarHistoricalProjectRange(o,"install").length,21);
 assert.equal(context("installer","a").calendarHistoricalProjectRange(o,"install").length,21);
 assert.equal(context("installer","not-assigned").calendarHistoricalProjectRange(o,"install"),null);
 assert.equal(context("measurer").calendarHistoricalProjectRange(o,"install"),null);
 assert.equal(context().calendarHistoricalProjectRange(o,"measure"),null);
 for(const changed of [{...o,_imported:false},{...o,status:"installation_scheduled"},{...o,installationDoneAt:"2026-12-08T20:00:00Z"},{...o,tintwizAppointmentHistory:{events:[{kind:"install"}]}},{...o,serviceSchedules:[{...o.serviceSchedules[0],endsAt:"2026-12-09T17:00:00"}]}])
   assert.equal(context().calendarHistoricalProjectRange(changed,"install"),null);
});
test("both calendar renderers identify historical period rather than an invented noon visit; payroll does not consume it",()=>{
 assert.match(fn(stages,"calendarPrimaryEventsForOrder"),/calendarHistoricalProjectRange/);
 assert.match(fn(html,"renderCalendarEventCard"),/ev\.historicalRange \? 'Период'/);
 assert.match(shell,/time: ev\.historicalRange \? "Период"/);
 for(const name of ["installPlanDayKeys","installTripCount","installerTravel","calcUserPayoutForPeriod"]) assert.doesNotMatch(fn(stages,name),/calendarHistoricalProjectRange|historical_period_/);
});
