import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { canonicalRolePath, notificationPathForRoles } from "../../lib/auth/canonical-route";
import { destinationForRoles } from "../../lib/auth/destination";
import { installerEntryHtml } from "../legacy-crm/single-entry";
import { calendarEventHref } from "./calendar-route";
import { fieldCabinet } from "./field-cabinet";
import { INSTALLER_HASH_PATHS, INSTALLER_SECTIONS, INSTALLER_VIEW_PATHS, installerFrame, installerMayOpen, installerPathFor, installerSectionAt } from "./installer-sections";
import { INSTALLER_NAV, crmNavFor } from "./nav";

// Owner, 2026-12-28: «у монтажников два каких-то кабинета… Удали старую, не делай задвоения, возьми это за правило».
const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

/** Where a page of the working CRM opened as a page of its own sends the installer; null = it stays. */
function leaves(hash: string, framed = false) {
  const script = /<script[^>]*>([\s\S]*)<\/script>/.exec(installerEntryHtml(INSTALLER_HASH_PATHS))?.[1] ?? "";
  let to: string | null = null;
  const window: Record<string, unknown> = { location: { hash, replace: (href: string) => { to = href; } } };
  window.self = window;
  window.top = framed ? {} : window;
  vm.runInNewContext(script, { window });
  return to;
}

test("an installer never lands in the working CRM: sign-in, notifications, calendar and old addresses lead to /crm", () => {
  assert.equal(destinationForRoles(["INSTALLER"]), "/crm");
  assert.match(notificationPathForRoles(["INSTALLER"]), /^\/crm/);
  for (const path of ["/installer", "/installer/today", "/installer/jobs", "/installer/jobs/j1", "/legacy-crm/installer/notifications"]) assert.match(canonicalRolePath(path), /^\/crm/, path);
  assert.equal(calendarEventHref({ projectId: "p-1", consultationId: "", leadId: "" }, "installer"), "/crm/projects/p-1");
  assert.equal(calendarEventHref({ projectId: "", consultationId: "c-1", leadId: "" }, "installer"), "/crm/visits/c-1");
  for (const hash of ["", "#/", "#/dashboard", "#/more", "#/workday", "#/payroll", "#/analytics", "#/installations", "#/order/o-7/card", "#/consultation/c-2", "#/section/payroll", "#/nothing"]) {
    const to = leaves(hash);
    assert.ok(to?.startsWith("/crm"), `${hash} → ${to}`);
    assert.ok(installerMayOpen(String(to)), `${to} is a page of his cabinet`);
    if (hash !== "#/section/payroll") assert.equal(to, installerPathFor(hash), "one rule in both places");
    assert.equal(leaves(hash, true), null, "inside /crm the frame is not moved");
  }
});

test("one left menu: every section by its own name, no «Ещё», one «Академия»", () => {
  assert.deepEqual(crmNavFor("installer"), INSTALLER_NAV);
  const items = INSTALLER_NAV.flatMap((group) => group.items);
  assert.deepEqual(items.map((item) => item.title), ["Сегодня", "Календарь", "Мои работы", "Мои задачи", "Зарплата", "Аналитика", "Документы", "Налоги", "Академия", "Гена", "Профиль"]);
  for (const item of items) {
    assert.ok(String(item.href).startsWith("/crm"), item.title);
    assert.ok(installerMayOpen(String(item.href)), item.title);
  }
  assert.equal(new Set(items.map((item) => item.href)).size, items.length);
});

test("sections change without a reload: one frame, only its address after «#» differs", () => {
  const frames = INSTALLER_SECTIONS.map((section) => installerFrame(section.href)).filter((frame) => frame !== null);
  assert.equal(frames.length, INSTALLER_SECTIONS.length - 1, "the calendar is drawn by /crm itself");
  for (const frame of [...frames, installerFrame("/crm/projects/o-7"), installerFrame("/crm/visits/c-2")]) assert.match(String(frame?.src), /^\/legacy-crm#\//);
  assert.equal(installerSectionAt("/crm/section/payroll/")?.key, "payroll");
  for (const path of ["/crm/projects", "/crm/leads", "/crm/team", "/crm/section/settings", "/crm/clients"]) assert.equal(installerMayOpen(path), false, path);
});

test("the working CRM has no installer cabinet of its own any more", () => {
  for (const file of ["src/features/legacy-crm/installer-cabinet.ts", "src/components/installer-workday-control.tsx"]) assert.equal(existsSync(file), false, file);
  // Its menu, phone dock and home screens are gone, not hidden.
  const menus = legacy.slice(legacy.indexOf("const navItems ="), legacy.indexOf("const compactViewport ="));
  assert.doesNotMatch(menus, /role === 'installer'/);
  for (const name of ["renderInstallerDashboard", "renderInstallerMore", "renderInstallerPayHistory", "renderInstallerAnalytics", "renderCanonicalInstallerWorkday", "installerPayCardHtml", "installerServiceRingsHtml"]) {
    assert.ok(!legacy.includes(`function ${name}(`), name);
    assert.ok(!legacy.includes(`${name}(`), `${name} is not called`);
  }
  for (const file of readdirSync("private/legacy").filter((name) => name.endsWith(".js"))) {
    assert.doesNotMatch(readFileSync(`private/legacy/${file}`, "utf8"), /function (renderInstallerPayExtras|installerAccrualStatementHtml|claimInstallerTodayHtml)\(/, file);
  }
  // Every screen its engine still draws for him has a page in /crm.
  const views = [...legacy.slice(legacy.indexOf("} else if (u.role === 'installer') {")).slice(0, 2500).matchAll(/case '([A-Za-z]+)':/g)].map((match) => match[1]);
  assert.ok(views.length >= 10);
  for (const view of views) if (!["orderDetails", "projectSettings", "more"].includes(view)) assert.ok(INSTALLER_VIEW_PATHS[view], `${view} has its page in /crm`);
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
