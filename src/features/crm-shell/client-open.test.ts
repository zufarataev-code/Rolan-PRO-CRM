import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { clientEditorReady, tapOpensCard } from "./client-open";

const control = (selector: string) => ({ closest: (wanted: string) => (wanted.split(", ").includes(selector) ? {} : null) });

test("a tap opens the client's edit window only once the frame stands on «Клиенты» and knows the client", () => {
  const win = (view: string, known: boolean, fn = true) => ({
    document: { querySelector: () => ({ getAttribute: () => view }) } as unknown as Document,
    openClientContactProfile: fn ? () => undefined : undefined,
    getClient: (id: string) => (known && id === "c1" ? { id } : undefined),
  });
  assert.equal(clientEditorReady(win("clients", true), "c1"), true);
  assert.equal(clientEditorReady(win("leads", true), "c1"), false);
  assert.equal(clientEditorReady(win("clients", false), "c1"), false);
  assert.equal(clientEditorReady(win("clients", true, false), "c1"), false);
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(html, /function openClientContactProfile\(clientId, orderId = ''\)/);
  assert.match(html, /data-view="\$\{academyEsc\(state\.view\)\}"/);
});

test("the card's own phone, WhatsApp, project links and buttons keep their action; selecting text does not open", () => {
  assert.equal(tapOpensCard({ closest: () => null }), true);
  for (const selector of ["a", "button", "input", "select", "textarea", "label", "summary"]) {
    assert.equal(tapOpensCard(control(selector)), false, selector);
  }
  assert.equal(tapOpensCard({ closest: () => null }, "Chang"), false);
  assert.equal(tapOpensCard(null), true);
});

test("the clients page opens the edit window from the card and from the name", () => {
  const page = readFileSync("app/crm/clients/page.tsx", "utf8");
  assert.match(page, /onClick=\{openCard\}/);
  assert.match(page, /onClick=\{\(\) => onOpen\(client\)\}/);
  assert.doesNotMatch(page, /\/crm\/section\/clients/);
  assert.match(page, /openWorkingDialog\(\{ section: "clients", id: client.id, reload \}\)/);
  const frame = readFileSync("src/features/crm-shell/working-frame.tsx", "utf8");
  assert.match(frame, /clientEditorReady\(win, dialog.id\)/);
  assert.match(frame, /win\.openClientContactProfile!\(dialog.id\)/);
  assert.match(frame, /win\.openClientModal!\(\)/);
});

test("search results close on a tap outside, when the window loses focus and on another screen", () => {
  const search = readFileSync("src/features/crm-shell/global-search.tsx", "utf8");
  assert.match(search, /document\.addEventListener\("pointerdown", outside, true\)/);
  assert.match(search, /window\.addEventListener\("blur", close\)/);
  assert.match(search, /\}, \[pathname\]\);/);
  assert.match(search, /ref=\{rootRef\}/);
});

test("the light search field, its results and the user menu paint dark text inside the dark phone top bar", () => {
  const css = readFileSync("app/crm/release-ocean.css", "utf8");
  // The phone top bar whitens every child through the inherited text fill; the light boxes must undo it.
  assert.match(css, /\.rp-crm \.rp-crm-topbar \{\n {4}padding-top: env\(safe-area-inset-top\);[\s\S]*?-webkit-text-fill-color: #f4fff9;/);
  assert.match(css, /\.rp-crm \.rp-search-field,\n\.rp-crm \.rp-search-field input \{\n {2}color: #0c2e28;\n {2}-webkit-text-fill-color: #0c2e28;/);
  assert.match(css, /\.rp-crm \.rp-search-field input::placeholder \{\n {2}color: #5b7a73;\n {2}-webkit-text-fill-color: #5b7a73;/);
  assert.match(css, /\.rp-crm \.rp-search-results \*,\n\.rp-crm \.rp-user-menu \* \{\n {2}-webkit-text-fill-color: currentColor;/);
});
