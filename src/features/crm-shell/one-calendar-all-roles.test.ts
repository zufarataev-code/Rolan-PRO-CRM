import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { ROLE_CODES } from "@/lib/auth/constants";
import { getRolesForPath } from "@/lib/auth/rbac";
import { withoutOwnerMoney } from "@/features/legacy-crm/owner-money";

import { composeEngineSource, runCrmEngine } from "./engine";
import { crmNavFor, crmSectionSrc } from "./nav";
import { CRM_CALENDAR_ROLES, crmViewerRole } from "./server";
import type { CrmCalendar } from "./types";

// Owner, 2026-12-24: «Я просил сделать календарь у всех единый, но у замерщика и монтажников календарь как на
// скрине». The measurer still opened the old calendar of the working CRM; the installer had the shared one in
// colours of its own. Every role now opens /crm/calendar, the same screen; only the events differ.

const source = composeEngineSource();
const script = new vm.Script(source);
type Order = Record<string, unknown> & { id: string };
const payload = runCrmEngine<{ orders: Order[] }>(null, { legacyUserIds: [], role: "owner" }, { model: "overview" },
  new vm.Script(`${source}\ncrmShellRun = function () { seedDemo(); migrateSchema(); return JSON.stringify(db); };`));

/** Two projects in the same week: one measured by u_z1, the other by u_z2. */
function week() {
  const data = JSON.parse(JSON.stringify(payload)) as { orders: Order[] };
  const [mine, other] = data.orders;
  Object.assign(mine, { status: "measurement_scheduled", measurerId: "u_z1", consultationAt: "2026-12-21T18:00:00.000Z", measurementAt: "2026-12-22T19:00:00.000Z" });
  Object.assign(other, { status: "measurement_scheduled", measurerId: "u_z2", consultationAt: "2026-12-21T20:00:00.000Z", measurementAt: "2026-12-23T19:00:00.000Z" });
  return { data, mine, other };
}

test("field roles share the shell, but office API models stay closed", () => {
  for (const path of ["/crm/calendar", "/api/v1/crm-ui/calendar"]) {
    assert.equal(getRolesForPath(path), null, `${path} opens for every signed-in employee`);
  }
  for (const path of ["/api/v1/crm-ui/projects", "/api/v1/crm-ui/overview", "/api/v1/crm-ui/money"]) {
    const roles = getRolesForPath(path) ?? [];
    assert.ok(!roles.includes(ROLE_CODES.CONSULTANT), `the measurer does not open ${path}`);
    assert.ok(!roles.includes(ROLE_CODES.INSTALLER), `the installer does not open ${path}`);
  }
  assert.ok((CRM_CALENDAR_ROLES as readonly string[]).includes(ROLE_CODES.CONSULTANT));
  assert.equal(crmViewerRole([ROLE_CODES.CONSULTANT]), "measurer");
  assert.equal(crmViewerRole([ROLE_CODES.INSTALLER]), "installer");
  assert.equal(crmViewerRole([ROLE_CODES.MANAGER, ROLE_CODES.CONSULTANT]), "manager");
  assert.equal(crmViewerRole(["manager"]), "manager");
  assert.equal(crmViewerRole(["Менеджер"]), "manager");
  assert.equal(crmViewerRole(["SALES_LEAD"]), "manager", "an unrecognised staff role still gets the office calendar");
  assert.equal(crmViewerRole([ROLE_CODES.MANAGER, ROLE_CODES.CONSULTANT]), "manager", "a manager with a measurer flag stays office");
  assert.equal(crmViewerRole([ROLE_CODES.INSTALLER]), "installer");
  assert.equal(crmViewerRole([ROLE_CODES.CONSULTANT]), "measurer");
  assert.ok(crmNavFor("measurer").flatMap(g=>g.items).some(item=>item.href === "/crm/calendar"));
  assert.equal(crmSectionSrc("orders", "measurer"), null);
});

test("the measurer sees only his own consultations and measures", () => {
  const { data, mine, other } = week();
  const calendar = runCrmEngine<CrmCalendar>(data, { legacyUserIds: ["u_z1"], role: "measurer", timeZone: "UTC" }, { model: "calendar", from: "2026-12-21", to: "2026-12-27" }, script);
  assert.equal(calendar.user.role, "measurer");
  assert.equal(calendar.user.roleLabel, "Замерщик");
  const kinds = calendar.events.filter((event) => event.projectId === mine.id).map((event) => event.kind).sort();
  assert.deepEqual(kinds, ["consultation", "measure"]);
  assert.ok(!calendar.events.some((event) => event.projectId === other.id), "another measurer's visits stay out");
  assert.ok(calendar.events.every((event) => event.kind === "consultation" || event.kind === "measure"));
  assert.ok(calendar.events.every((event) => event.mine !== false));
});

test("the office sees both measurers on the same calendar", () => {
  const { data, mine, other } = week();
  const calendar = runCrmEngine<CrmCalendar>(data, { legacyUserIds: ["u_o1"], role: "owner", timeZone: "UTC" }, { model: "calendar", from: "2026-12-21", to: "2026-12-27" }, script);
  assert.ok(calendar.events.some((event) => event.projectId === mine.id && event.kind === "measure"));
  assert.ok(calendar.events.some((event) => event.projectId === other.id && event.kind === "measure"));
});

test("hiding company money does not hide another employee's visit from a manager", () => {
  const { data, other } = week();
  const stripped = withoutOwnerMoney(data as Record<string, unknown>, ["u_m1"]);
  assert.equal((stripped.orders as unknown[]).length, data.orders.length);
  const calendar = runCrmEngine<CrmCalendar>(stripped, { legacyUserIds: ["u_m1"], role: "manager", timeZone: "UTC" }, { model: "calendar", from: "2026-12-21", to: "2026-12-27" }, script);
  assert.ok(calendar.events.some((event) => event.id.startsWith(other.id) && event.kind === "measure"), "the other project's measurement stays on the manager calendar");
});

test("field roles read service names without prices", () => {
  const models = readFileSync("private/legacy/crm-shell-models.js", "utf8");
  const body = models.slice(models.indexOf("function crmShellNoPrice("), models.indexOf("\n}", models.indexOf("function crmShellNoPrice(")) + 2);
  const ctx: Record<string, unknown> = {};
  vm.createContext(ctx);
  vm.runInContext(`${body}; this.noPrice = crmShellNoPrice;`, ctx);
  const noPrice = ctx.noPrice as (value: string) => string;
  assert.equal(noPrice("Смарт-плёнка · $5/кв. фут"), "Смарт-плёнка");
  assert.equal(noPrice("Монтаж блока $200"), "Монтаж блока");
  assert.equal(noPrice("Solar ($4.50 per sq ft) монтаж"), "Solar монтаж");
  assert.equal(noPrice("Zone $25 · день 1 из 2"), "Zone · день 1 из 2");
  assert.equal(noPrice("Электромонтаж · день 2 из 3"), "Электромонтаж · день 2 из 3");
  assert.match(models, /service: field \? crmShellNoPrice\(/);
});

test("the working CRM sends field roles to the shared calendar and never draws its old one for them", () => {
  const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(legacy, /key === 'calendar' && \(user\?\.role === 'installer' \|\| user\?\.role === 'measurer'\)\) \{ openFieldCalendar\(\)/);
  const measurer = legacy.slice(legacy.indexOf("} else if (u.role === 'measurer') {"), legacy.indexOf("} else if (u.role === 'installer') {"));
  assert.match(measurer, /case 'calendar': return openFieldCalendar\(\);/);
  assert.doesNotMatch(measurer, /renderCalendar\(\)/);
  const installer = legacy.slice(legacy.indexOf("} else if (u.role === 'installer') {"), legacy.indexOf("} else if (u.role === 'installer') {") + 900);
  assert.match(installer, /case 'calendar': return openFieldCalendar\(\);/);
  // Coming back from the calendar, the dock opens the measurer's own sections.
  assert.match(legacy, /const measurerView = h\.match\(\/\^#\\\/\(payroll\|tasks\|measurements\)\\\/\?\$\/\);/);
  assert.match(legacy, /#\\\/analytics\\\/\?\$\/\.test\(h\) && currentUser\(\)\?\.role === 'measurer'\)/);
  // A lead consultation opens in the field screens, never on the office-only leads page.
  assert.match(legacy, /const consultationHash = h\.match\(/);
  assert.match(legacy, /function openPendingConsultationCard\(\)/);
  const page = readFileSync("app/crm/calendar/page.tsx", "utf8");
  assert.match(page, /calendarEventHref\(event, role/);
  assert.match(readFileSync("src/features/crm-shell/calendar-route.ts", "utf8"), /if \(field\) return event\.consultationId \? `\/crm\/visits\//);
  assert.match(readFileSync("private/legacy/crm-shell-models.js", "utf8"), /consultationId: o\._canonicalConsultationId \|\| ''/);
});

test("the measurer and the installer open the owner's calendar «один в один»", () => {
  const css = readFileSync("app/crm/crm.css", "utf8");
  // Owner, 2026-12-24 «сделай такой же»: the measurer has no calendar colours of his own, so he sees the owner's.
  assert.doesNotMatch(css, /data-rp-crm-role="measurer"\][^{]*\.crm-cal-(event|day)/);
  assert.doesNotMatch(css, /data-rp-crm-role="measurer"\][^{]*\.bg-card/);
  // Owner, 2026-12-24 «не надо ломать существующий календарь»: the office top bar stays as main has it;
  // this change hides top-bar buttons for no role of its own.
  assert.doesNotMatch(css, /data-rp-crm-role="[a-z]+"\][^{]*\.rp-reload-desk/);
  assert.doesNotMatch(css, /data-rp-crm-role="[a-z]+"\][^{]*\.rp-menu-btn/);
  // Owner, 2026-12-26 «один в один»: the installer sees the owner's screen, only his own installs in it.
  const page = readFileSync("app/crm/calendar/page.tsx", "utf8");
  assert.doesNotMatch(page, /INSTALLER_WORK_CHIPS/);
  assert.match(page, /ownInstalls \? installerCalendarEvents\(/);
  assert.match(page, /CALENDAR_KINDS\.map/);
  // On /crm/calendar the installer's page takes the office look; his other screens keep the look of #977.
  assert.doesNotMatch(css, /data-rp-crm-role="installer"\][^{]*\.crm-cal-/);
  assert.match(readFileSync("src/features/crm-shell/shell.tsx", "utf8"), /data-rp-crm-look=\{isFieldRole\(role\) \? "office" : role\}/);
  // The day name and the empty day keep main's markup: the shared pale plate from contrast-tokens.css covers them.
  assert.match(page, /<h2 className="mb-2 text-sm font-bold first-letter:uppercase">/);
  const tokens = readFileSync("app/crm/contrast-tokens.css", "utf8");
  assert.doesNotMatch(tokens, /data-rp-crm-role="measurer"/);
  const shell = readFileSync("src/features/crm-shell/shell.tsx", "utf8");
  assert.match(shell, /whitespace-nowrap", role === "measurer" \? "text-\[10px\]"/);
  assert.match(shell, /fieldDock\(role\)/);
  assert.match(shell, /!fieldMayOpen\(role, pathname\)/);
  const layout = readFileSync("app/crm/layout.tsx", "utf8");
  assert.match(layout, /calendarViewerKind\(session\.roles\)/);
  assert.match(layout, /defaultKind === "installer" \|\| defaultKind === "measurer"/);
  assert.match(layout, /<CrmShell role=\{kind\}/);
  assert.match(readFileSync("src/features/crm-shell/server.ts", "utf8"), /listConsultationsForCalendar\(auth\.session\)/);
  assert.match(readFileSync("src/lib/auth/destination.ts", "utf8"), /return "\/crm"/);
});

test("field roles get the same colour icons and one menu", () => {
  const shell = readFileSync("src/features/crm-shell/shell.tsx", "utf8");
  assert.match(shell, /fieldDock\(role\)/);
  assert.match(shell, /crmNavFor\(role\)\.map/);
  for (const role of ['installer','measurer'] as const) {
    const items=crmNavFor(role).flatMap(group=>group.items);
    for(const key of ['analytics','payroll','tasks']) assert.ok(items.some(item=>item.href===`/crm/section/${key}` && item.image),key);
    assert.ok(items.every(item=>item.href.startsWith('/crm')));
  }
});

test("a quiet background save does not leave «Объединяем изменения…» on the screen", () => {
  const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(legacy, /if \(announceSave\) cloudStatus\('Объединяем изменения…'\);/);
  assert.match(legacy, /if \(announceSave\) cloudStatus\('Сохранено', 'green'\);\n\s*else cloudStatusClear\(\);/);
  assert.match(legacy, /function cloudStatusClear\(\)/);
});

test("historical measurement already stored on project appears on all authorized calendars once, without fabricated time",()=>{
  const {data,mine,other}=week();
  Object.assign(mine,{status:"completed",measurementAt:null,historicalMeasurementDate:"2026-11-02"});
  Object.assign(other,{status:"completed",measurementAt:null,historicalMeasurementDate:"2026-11-03"});
  const query={model:"calendar" as const,from:"2026-11-02",to:"2026-11-08"};
  for(const [role,id,count] of [["owner","u_o1",2],["manager","u_m1",1],["measurer","u_z1",1],["installer","u_i1",0]] as const){
    const cal=runCrmEngine<CrmCalendar>(data,{legacyUserIds:[id],role,timeZone:"UTC"},query,script);
    const events=cal.events.filter(e=>e.kind==="measure"&&[mine.id,other.id].includes(e.projectId));
    assert.equal(events.length,count,role);
    if(count>0){const ev=events.find(e=>e.projectId===mine.id)!;assert.equal(ev.day,"2026-11-02");assert.equal(ev.time,"—");}
  }
  mine.measurementAt="2026-11-02T16:00:00.000Z";
  const timed=runCrmEngine<CrmCalendar>(data,{legacyUserIds:["u_o1"],role:"owner",timeZone:"UTC"},query,script).events.filter(e=>e.kind==="measure"&&e.projectId===mine.id);
  assert.equal(timed.length,1);assert.notEqual(timed[0].time,"—");
});

test("field avatar opens the shared role menu instead of intercepting its only mobile tap", () => {
  const shell = readFileSync("src/features/crm-shell/shell.tsx", "utf8");
  assert.match(shell, /aria-label=\{isFieldRole\(role\) \? "Меню сотрудника" : undefined\}/);
  assert.match(shell, /\) : isFieldRole\(role\) \? \([\s\S]*?<span className="rp-user-photo rp-user-photo-empty" aria-hidden="true">/);
  assert.match(shell, /onClick=\{\(\) => pickOwnPhoto\(setPhoto\)\}>\{photo \? "Заменить фото" : "Добавить фото"\}/);
});
