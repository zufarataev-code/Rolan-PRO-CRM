import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { CRM_NAVIGATE_MESSAGE, crmNavigateTarget, crmProjectFrame } from "./nav";
import { EMBED_FRAME_CSS, EMBED_FRAME_SCRIPT } from "../legacy-crm/embed-frame";

// Owner, 2026-12-08: «карточка в карточке — недопустимо»; «в карточке клиента нажимаю „КП“ — открывается
// другая карточка клиента, где снова выбор КП». One project has one card, at one address.

test("/crm/projects/<id> shows the working card itself in the one frame of the visit", () => {
  assert.deepEqual(crmProjectFrame("/crm/projects/o123"), { title: "Проекты", src: "/legacy-crm#/order/o123" });
  assert.deepEqual(crmProjectFrame("/crm/projects/o%20x/"), { title: "Проекты", src: "/legacy-crm#/order/o%20x" });
  assert.equal(crmProjectFrame("/crm/projects"), null, "the list of projects is the new screen");
  assert.equal(crmProjectFrame("/crm/projects/o1/edit"), null);
  assert.equal(crmProjectFrame("/crm/clients"), null);
  const shell = readFileSync("src/features/crm-shell/shell.tsx", "utf8");
  assert.match(shell, /const embedKey = sectionKey === "newProject" \? "" : sectionKey;/);
  assert.match(shell, /const section = isFieldRole\(role\) \? fieldFrame\(role, pathname\) : embedKey \? crmSectionSrc\(embedKey, role\) : \(crmProjectFrame\(pathname\) \?\? crmAgentFrame\(pathname\) \?\? crmTeamFrame\(pathname, role, teamOffstaff\) \?\? crmMoneyFrame\(pathname, role, moneyTab\)\);/);
});

test("the frame follows only an address inside /crm", () => {
  const go = (href: unknown) => crmNavigateTarget({ type: CRM_NAVIGATE_MESSAGE, href });
  assert.equal(go("/crm/projects/o1"), "/crm/projects/o1");
  assert.equal(go("/crm/projects"), "/crm/projects");
  assert.equal(go("https://example.com/crm"), null);
  assert.equal(go("//example.com/crm"), null);
  assert.equal(go("/crm/../login"), null);
  assert.equal(go("/legacy-crm"), null);
  assert.equal(go("/crm/projects?x=1"), "/crm/projects?x=1");
  assert.equal(go("/crm/calendar?mode=week&day=2026-12-23"), "/crm/calendar?mode=week&day=2026-12-23");
  assert.equal(go("/crm/calendar?returnTo=https://evil.example"), null);
  assert.equal(crmNavigateTarget({ type: "other", href: "/crm" }), null);
  assert.equal(crmNavigateTarget("/crm"), null);
});

function frame(parentPath: string) {
  const posted: Array<{ data: unknown; origin: string }> = [];
  let onHash: (() => void) | null = null;
  const win: Record<string, unknown> = {
    location: { hash: "", origin: "https://crm.test" },
    parent: { location: { pathname: parentPath }, postMessage: (data: unknown, origin: string) => posted.push({ data, origin }) },
    addEventListener: (name: string, fn: () => void) => {
      if (name === "hashchange") onHash = fn;
    },
  };
  win.self = win;
  win.top = {};
  vm.runInNewContext(EMBED_FRAME_SCRIPT.replace(/<\/?script>/g, ""), {
    window: win,
    document: { documentElement: { setAttribute: () => undefined } },
    decodeURIComponent,
    encodeURIComponent,
    String,
  });
  const hash = (value: string, path = parentPath) => {
    (win.location as { hash: string }).hash = value;
    (win.parent as { location: { pathname: string } }).location.pathname = path;
    onHash?.();
  };
  return { posted, hash };
}

// The script runs in its own vm realm; its objects are compared by value, not by prototype.
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

test("a project opened inside the working CRM moves the address to its card; leaving the card goes to the list", () => {
  const fromClients = frame("/crm/section/clients");
  fromClients.hash("#/order/o77");
  assert.deepEqual(plain(fromClients.posted), [{ data: { type: "rp-crm-navigate", href: "/crm/projects/o77" }, origin: "https://crm.test" }]);

  const card = frame("/crm/projects/o77");
  card.hash("#/order/o77");
  assert.equal(card.posted.length, 0, "already at its address: nothing moves");
  card.hash("#/order/o77/edit");
  assert.equal(card.posted.length, 0, "the plain edit stays in the same card");
  card.hash("#/section/leads");
  assert.equal(card.posted.length, 0, "the frame itself switching sections is not a move");
  card.hash("");
  assert.deepEqual(plain(card.posted.map((item) => item.data)), [{ type: "rp-crm-navigate", href: "/crm/projects" }], "«← Проекты» returns to the list");
});

test("closing the plain edit, which changes no address, still returns the address to the list", () => {
  const posted: unknown[] = [];
  let view = "dashboard";
  let watch: (() => void) | null = null;
  const parent = { location: { pathname: "/crm/projects/o77" }, postMessage: (data: unknown) => posted.push(data) };
  const win = { location: { hash: "#/order/o77/edit", origin: "https://crm.test" }, parent, addEventListener: () => undefined, top: {} };
  vm.runInNewContext(EMBED_FRAME_SCRIPT.replace(/<\/?script>/g, ""), {
    window: Object.assign(win, { self: win }),
    document: {
      documentElement: { setAttribute: () => undefined },
      body: {},
      querySelector: () => ({ getAttribute: () => view }),
    },
    MutationObserver: class {
      constructor(fn: () => void) { watch = fn; }
      observe() {}
    },
  });
  const show = (next: string) => { view = next; watch?.(); };
  show("dashboard");
  assert.equal(posted.length, 0, "the frame starting up is not leaving a card");
  show("orderDetails");
  show("orders");
  assert.deepEqual(plain(posted), [{ type: "rp-crm-navigate", href: "/crm/projects" }]);
  parent.location.pathname = "/crm/section/leads";
  show("orderDetails");
  show("leads");
  assert.equal(posted.length, 1, "the shell moving to another section is not a move back to the list");
});

test("the card shows no second search and no second «+ Проект» above it", () => {
  assert.ok(EMBED_FRAME_CSS.includes('html[data-rp-embed="1"] .app-shell[data-view="orderDetails"] .app-topbar .topbar-search'));
  assert.ok(EMBED_FRAME_CSS.includes('html[data-rp-embed="1"] .app-shell[data-view="orderDetails"] .app-topbar button[onclick="openOrderModal()"]'));
});

test("a lead becomes a project in the one working CRM, not in a second CRM inside a side panel", () => {
  const leads = readFileSync("app/crm/leads/page.tsx", "utf8");
  assert.doesNotMatch(leads, /<Sheet|WorkingFrame/);
  assert.doesNotMatch(leads, /\/crm\/section\/leads/);
  assert.match(leads, /openWorkingDialog\(\{ section: "leads", id: lead.id, reload \}\)/);
  const frame = readFileSync("src/features/crm-shell/working-frame.tsx", "utf8");
  assert.match(frame, /getAttribute\("data-view"\) !== dialog.section[\s\S]*win\.canonicalLeadRow\?\.\(dialog.id\)[\s\S]*win\.convertLead!\(dialog.id\)/);
});

test("calendar Back consumes the legacy click and waits for confirmation with a single native return", async () => {
  const href = "/crm/calendar?mode=week&day=2026-12-23";
  let click: ((event: any) => void) | undefined;
  let acknowledge!: (ok: boolean) => void;
  let saves = 0, prevented = 0, stopped = 0, alerts = 0;
  const posted: unknown[] = [];
  let cover: any;
  const parent = { location: { pathname: "/crm/projects/o77", search: "?returnTo=" + encodeURIComponent(href) }, postMessage: (data: unknown) => { posted.push(data); parent.location.pathname = "/crm/calendar"; } };
  const win: any = { location: { hash: "#/order/o77", origin: "https://crm.test" }, parent, top: {}, addEventListener() {}, cloudHasPendingChanges: () => true, cloudPersistConfirmed: () => { saves++; return new Promise<boolean>(resolve => { acknowledge = resolve; }); }, alert: () => alerts++ };
  win.self = win;
  const doc = { documentElement: { setAttribute() {}, getAttribute: () => "emerald" },
    addEventListener(name: string, fn: any) { if (name === "click") click = fn; },
    createElement: () => ({ setAttribute() {}, style: {}, textContent: "", remove() { cover = null; } }),
    body: { appendChild(node: any) { cover = node; } } };
  vm.runInNewContext(EMBED_FRAME_SCRIPT.replace(/<\/?script>/g, ""), {window:win,document:doc,URLSearchParams,decodeURIComponent,encodeURIComponent,String,setTimeout,clearTimeout});
  const event = { target: { closest: () => true }, preventDefault: () => prevented++, stopImmediatePropagation: () => stopped++ };
  click?.(event); click?.(event);
  assert.equal(prevented, 2); assert.equal(stopped, 2); assert.equal(saves, 1);
  assert.equal(posted.length, 0); assert.match(cover.textContent,/Сохраняю/);
  acknowledge(false);
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(posted.length, 0); assert.equal(alerts,1); assert.equal(cover,null);
  click?.(event);
  assert.equal(saves,2); acknowledge(true);
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.deepEqual(plain(posted),[{ type:"rp-crm-navigate",href }]);
  assert.equal(cover,null);
});
