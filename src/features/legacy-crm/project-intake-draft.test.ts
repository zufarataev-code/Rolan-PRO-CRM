import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { clearProjectIntakeDrafts, projectIntakeDraftPresent } from "../crm-shell/project-intake-draft";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const helpers = html.slice(html.indexOf("const PROJECT_INTAKE_KEY"), html.indexOf("function openOrderModal()"));
const legacyKey = "rolanpro.project-intake.v1:office-1";

function fixture(data = new Map<string, string>()) {
  let role = "manager";
  const status = { textContent: "" };
  const inputs = new Map<string, any>([
    ["no-notes", {id:"no-notes", type:"textarea", value: "Measure second floor"}],
    ["no-client-notifications-muted", {id:"no-client-notifications-muted", type:"checkbox", checked:true}],
    ["no-draft-status", status],
  ]);
  const charges: string[] = [];
  const listeners = new Map<string, () => void>();
  const state = {
    _intakeDraftReady: true, pendingColdProspectId: null as string | null, _newOrderClient:"client-1",
    _newOrderAddressId:"address-2", _newOrderSiteType:"residential",
    _newOrderOfferingId:"film-1", _newOrderExtraOfferingIds:["silicone-1"],
    _newOrderMaterialsByService: {"film-1":"sku-2"}
  };
  const localStorage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
    get length() { return data.size; },
    key: (i: number) => Array.from(data.keys())[i] ?? null,
  };
  const context = {
    state, localStorage, Date, Event,
    window: { parent: {dispatchEvent: (event: Event) => { charges.push(event.type); }}, addEventListener: (name: string, f: () => void) => listeners.set(name, f) },
    currentUser: () => ({ id:"office-1", role }),
    document: {querySelector: () => true, getElementById: (id:string) => inputs.get(id), addEventListener: (name: string, f: () => void) => listeners.set(name, f)},
  };
  const api = runInNewContext(helpers + ";({readProjectIntakeDraft,captureProjectIntakeDraft,applyIntakeFields,projectIntakeKey,autosaveProjectIntakeDraft})", context);
  return {api, localStorage, inputs, charges, listeners, context, state, status, role: (value:string) => { role = value; }};
}

test("typing survives page exit and restores project fields on the same device", () => {
  const store = new Map<string,string>();
  const first = fixture(store);
  first.listeners.get("input")!();
  first.listeners.get("pagehide")!();
  assert.equal(first.status.textContent, "Черновик сохранён на этом устройстве");
  assert.deepEqual(first.charges, ["rolanpro-project-intake-change"]);
  const reopening = fixture(store);
  const draft = reopening.api.readProjectIntakeDraft();
  assert.equal(draft.state._newOrderAddressId, "address-2");
  assert.deepEqual(Array.from(draft.state._newOrderExtraOfferingIds), ["silicone-1"]);
  assert.equal(draft.state._newOrderMaterialsByService["film-1"], "sku-2");
  reopening.inputs.get("no-notes").value = "";
  reopening.inputs.get("no-client-notifications-muted").checked = false;
  reopening.api.applyIntakeFields(draft.fields);
  assert.equal(reopening.inputs.get("no-notes").value, "Measure second floor");
  assert.equal(reopening.inputs.get("no-client-notifications-muted").checked, true);
  assert.equal(projectIntakeDraftPresent(first.localStorage, "office-1"),true);
});

test("drafts are separate by user; blocked in preview and field roles; sign-out clears only draft keys", () => {
  const f = fixture();
  f.api.autosaveProjectIntakeDraft();
  f.localStorage.setItem("unrelated", "existing");
  assert.equal(projectIntakeDraftPresent(f.localStorage, "office-2"), false);
  f.role("installer");
  assert.equal(f.api.readProjectIntakeDraft(), null);
  f.role("manager");
  Reflect.set(f.context.window, "__ROLANPRO_PROJECT_INTAKE_PREVIEW__", true);
  assert.equal(f.api.readProjectIntakeDraft(), null);
  clearProjectIntakeDrafts(f.localStorage);
  assert.equal(f.localStorage.getItem(legacyKey), null);
  assert.equal(f.localStorage.getItem("unrelated"), "existing");
});

test("cold prospect does not replace a normal intake draft; expired or corrupt drafts do not show", () => {
  const f = fixture();
  f.api.autosaveProjectIntakeDraft();
  f.state.pendingColdProspectId = "unrelated";
  f.inputs.get("no-notes").value = "do not overwrite";
  assert.equal(f.api.autosaveProjectIntakeDraft(), false);
  assert.equal(f.api.readProjectIntakeDraft().fields["no-notes"], "Measure second floor");
  assert.equal(projectIntakeDraftPresent(f.localStorage, "office-1", Date.now() + 24*60*60*1000), false);
  f.localStorage.setItem(legacyKey, "invalid");
  assert.equal(f.api.readProjectIntakeDraft(), null);
});

test("save-as-draft exits before any project creation; clearing waits for the same confirmed order", () => {
  const draftGuard = html.indexOf("if (nextStep === 'draft')");
  assert.ok(draftGuard > html.indexOf("function createOrder(nextStep = 'project')"));
  assert.ok(draftGuard < html.indexOf("db.orders.push(o);", draftGuard));
  assert.match(html, /if \(ok && readProjectIntakeDraft\(draftKey\)\?\.submittedOrder === o\.id\)/);
});

test("a duplicate hash notification cannot reinitialize a visible intake form", () => {
  const parse = html.indexOf("function parseHash()");
  const route = html.slice(parse, html.indexOf("function crmSectionOpenAllowed", parse));
  assert.ok(route);
  assert.match(route, /!state\.modal\.includes\('erp-intake-modal'\)\) openOrderModal\(\)/);
  assert.match(html, /if \(html === __lastRenderedHtml && !state\._intakeDraftInitial\)/);
});
