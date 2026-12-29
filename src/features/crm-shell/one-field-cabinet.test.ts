import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { canonicalRolePath, notificationPathForRoles } from "../../lib/auth/canonical-route";
import { destinationForRoles } from "../../lib/auth/destination";
import { fieldEntryHtml } from "../legacy-crm/single-entry";
import { calendarEventHref } from "./calendar-route";
import { fieldCabinet } from "./field-cabinet";
import { FIELD_SECTIONS, fieldDock, fieldFrame, fieldHashPaths, fieldMayOpen, fieldPathFor, fieldSectionAt, fieldViewPaths, type FieldRole } from "./field-sections";
import { FIELD_NAV, crmNavFor } from "./nav";

const ROLES: FieldRole[] = ["installer", "measurer"];

// Owner, 2026-12-28: «у монтажников два каких-то кабинета… Удали старую, не делай задвоения, возьми это за правило».
const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

/** Where a page of the working CRM opened as a page of its own sends a field employee; null = it stays. */
function leaves(role: FieldRole, hash: string, framed = false) {
  const script = /<script[^>]*>([\s\S]*)<\/script>/.exec(fieldEntryHtml(fieldHashPaths(role)))?.[1] ?? "";
  let to: string | null = null;
  const window: Record<string, unknown> = { location: { hash, replace: (href: string) => { to = href; } } };
  window.self = window;
  window.top = framed ? {} : window;
  vm.runInNewContext(script, { window });
  return to as string | null;
}

test("an installer and a measurer never land in the working CRM: sign-in, notifications, calendar and old addresses lead to /crm", () => {
  for (const role of ["INSTALLER", "CONSULTANT"]) {
    assert.equal(destinationForRoles([role]), "/crm");
    assert.match(notificationPathForRoles([role]), /^\/crm/);
  }
  for (const path of ["/survey", "/survey/consultations/c1", "/installer", "/installer/today", "/installer/jobs", "/installer/jobs/j1", "/legacy-crm/installer/notifications"]) assert.match(canonicalRolePath(path), /^\/crm/, path);
  for (const role of ROLES) {
  assert.equal(calendarEventHref({ projectId: "p-1", consultationId: "", leadId: "" }, role), "/crm/projects/p-1");
  assert.equal(calendarEventHref({ projectId: "", consultationId: "c-1", leadId: "" }, role), "/crm/visits/c-1");
  for (const hash of ["", "#/", "#/dashboard", "#/more", "#/measurements", "#/workday", "#/payroll", "#/analytics", "#/installations", "#/order/o-7/card", "#/consultation/c-2", "#/section/payroll", "#/nothing"]) {
    const to = leaves(role, hash);
    assert.ok(to?.startsWith("/crm"), `${hash} → ${to}`);
    assert.ok(fieldMayOpen(role, String(to)), `${to} is a page of his cabinet`);
    if (hash !== "#/section/payroll") assert.equal(to, fieldPathFor(role, hash), "one rule in both places");
    assert.equal(leaves(role, hash, true), null, "inside /crm the frame is not moved");
  }
  }
});

test("one left menu: every section by its own name, no «Ещё», one «Академия»", () => {
  const titles: Record<FieldRole, string[]> = {
    installer: ["Сегодня", "Календарь", "Мои работы", "Мои задачи", "Зарплата", "Аналитика", "Документы", "Налоги", "Академия", "Гена", "Профиль"],
    measurer: ["Сегодня", "Календарь", "Мои задачи", "Статистика", "Зарплата", "Академия", "Агент"],
  };
  for (const role of ROLES) {
    assert.deepEqual(crmNavFor(role), FIELD_NAV[role]);
    const items = FIELD_NAV[role].flatMap((group) => group.items);
    assert.deepEqual([...items.map((item) => item.title)].sort(), [...titles[role]].sort());
    for (const item of items) {
      assert.ok(String(item.href).startsWith("/crm"), item.title);
      assert.ok(fieldMayOpen(role, String(item.href)), item.title);
    }
    assert.equal(new Set(items.map((item) => item.href)).size, items.length);
    // The phone's bottom row: his sections with the colour icons of the menu.
    for (const section of fieldDock(role)) assert.ok(existsSync(`public/brand/menu/${section.image}.webp`), section.key);
  }
});

test("sections change without a reload: one frame, only its address after «#» differs", () => {
  for (const role of ROLES) {
    const frames = FIELD_SECTIONS[role].map((section) => fieldFrame(role, section.href)).filter((frame) => frame !== null);
    assert.equal(frames.length, FIELD_SECTIONS[role].length - 1, "the calendar is drawn by /crm itself");
    for (const frame of [...frames, fieldFrame(role, "/crm/projects/o-7"), fieldFrame(role, "/crm/visits/c-2")]) assert.match(String(frame?.src), /^\/legacy-crm#\//);
    assert.equal(fieldSectionAt(role, "/crm/section/payroll/")?.key, "payroll");
    for (const path of ["/crm/projects", "/crm/leads", "/crm/team", "/crm/section/settings", "/crm/clients"]) assert.equal(fieldMayOpen(role, path), false, `${role} ${path}`);
  }
});

test("the working CRM has no cabinet of its own for them any more", () => {
  for (const file of ["src/features/legacy-crm/installer-cabinet.ts", "src/components/installer-workday-control.tsx", "src/features/legacy-crm/surveyor-task-actions.ts"]) assert.equal(existsSync(file), false, file);
  // Its menu, phone dock and home screens are gone, not hidden.
  const menus = legacy.slice(legacy.indexOf("const navItems ="), legacy.indexOf("const compactViewport ="));
  assert.doesNotMatch(menus, /role === '(installer|measurer)'/);
  for (const name of ["renderMeasurerTasks", "buildMeasurerRouteBar", "renderInstallerDashboard", "renderInstallerMore", "renderInstallerPayHistory", "renderInstallerAnalytics", "renderCanonicalInstallerWorkday", "installerPayCardHtml", "installerServiceRingsHtml"]) {
    assert.ok(!legacy.includes(`function ${name}(`), name);
    assert.ok(!legacy.includes(`${name}(`), `${name} is not called`);
  }
  for (const file of readdirSync("private/legacy").filter((name) => name.endsWith(".js"))) {
    assert.doesNotMatch(readFileSync(`private/legacy/${file}`, "utf8"), /function (renderInstallerPayExtras|installerAccrualStatementHtml|claimInstallerTodayHtml)\(/, file);
  }
  // Every screen its engine still draws for him has a page in /crm.
  const views = [...legacy.slice(legacy.indexOf("} else if (u.role === 'installer') {")).slice(0, 2500).matchAll(/case '([A-Za-z]+)':/g)].map((match) => match[1]);
  assert.ok(views.length >= 10);
  for (const view of views) if (!["orderDetails", "projectSettings", "more"].includes(view)) assert.ok(fieldViewPaths("installer")[view], `${view} has its page in /crm`);
});

test("his page looks like the rest of /crm: no colours of its own", () => {
  const css = ["app/crm/crm.css", "app/crm/contrast-tokens.css"].map((file) => readFileSync(file, "utf8")).join("\n");
  assert.doesNotMatch(css.replaceAll(':not([data-rp-crm-look="installer"])', ""), /data-rp-crm-look="installer"/);
});

test("a person with both field cards chooses the cabinet; an installer alone has only his", () => {
  assert.equal(fieldCabinet(["INSTALLER"], undefined), "installer");
  assert.equal(fieldCabinet(["INSTALLER"], "measurer"), "installer");
  assert.equal(fieldCabinet(["CONSULTANT"], "installer"), "measurer");
  assert.equal(fieldCabinet(["CONSULTANT", "INSTALLER"], "measurer"), "measurer");
  assert.equal(fieldCabinet(["CONSULTANT", "INSTALLER"], "installer"), "installer");
});
