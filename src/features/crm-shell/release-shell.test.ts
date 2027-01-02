import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { searchRead } from "./global-search";
import { EMBED_FRAME_CSS } from "../legacy-crm/embed-frame";

test("inside /crm the working title strip is not shown; the shell bar is the only one", () => {
  assert.match(EMBED_FRAME_CSS, /html\[data-rp-embed="1"\] \.app-topbar,\nhtml\[data-rp-embed="1"\] \.topbar-title/);
  assert.match(EMBED_FRAME_CSS, /display: none !important;/);
  const ui = readFileSync("src/features/crm-shell/ui.tsx", "utf8");
  assert.doesNotMatch(ui, /rp-coastal-page-header/);
  assert.match(ui, /<h1 className="rp-screen-title">\{title\}<\/h1>/);
  assert.match(readFileSync("app/crm/release-ocean.css", "utf8"), /\.rp-screen-title/);
  assert.match(ui, /Раздел недоступен/);
});

test("global search is the working CRM's own match, reused by the shell", () => {
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(html, /function crmGlobalSearchHits\(q\)/);
  assert.match(html, /const hits = crmGlobalSearchHits\(q\)/);
  assert.match(readFileSync("src/features/crm-shell/global-search.tsx", "utf8"), /crmGlobalSearchHits/);
  assert.match(readFileSync("src/features/crm-shell/shell.tsx", "utf8"), /<GlobalSearch clients=\{!isFieldRole\(role\)\} \/>/);
  assert.match(readFileSync("src/features/crm-shell/global-search.tsx", "utf8"), /rp-search-toggle/);
  assert.match(readFileSync("app/crm/release-ocean.css", "utf8"), /grid-template-areas: "logo search end"/);
  assert.match(readFileSync("src/features/legacy-crm/embed-frame.ts", "utf8"), /overflow-x: hidden/);
  assert.match(readFileSync("src/features/crm-shell/shell.tsx", "utf8"), /<UnreadBell /);
});

test("search waits until the working CRM can answer, then uses that answer", () => {
  assert.deepEqual(searchRead(null, "acme"), { ready: false });
  assert.deepEqual(searchRead({}, "acme"), { ready: false });
  const hits = { orders: [{ id: "o1", number: "R-1", client: "Acme", status: "Новый", date: "" }], clients: [] };
  assert.deepEqual(searchRead({ crmGlobalSearchHits: () => hits }, "acme"), { ready: true, hits });
  assert.deepEqual(searchRead({ crmGlobalSearchHits: () => null as never }, "acme"), { ready: true, hits: { orders: [], clients: [] } });
  assert.match(readFileSync("src/features/crm-shell/global-search.tsx", "utf8"), /setInterval/);
});

// Owner, 2026-12-16: «перестал работать умный поиск». On a computer the field is always shown and the phone toggle
// is hidden, so results must turn on from typing in the field, not only from the toggle.
test("search results turn on from the field itself, and a slow start is said, not silent", () => {
  const ui = readFileSync("src/features/crm-shell/global-search.tsx", "utf8");
  const change = ui.slice(ui.indexOf("onChange={"), ui.indexOf("onFocus={"));
  assert.match(change, /activeRef\.current = true/);
  assert.match(ui.slice(ui.indexOf("onFocus={"), ui.indexOf("onKeyDown={")), /activeRef\.current = true/);
  assert.doesNotMatch(ui, /expandedRef/);
  assert.match(ui, /Загружаю поиск…/);
  assert.match(ui, /Поиск ещё не загрузился/);
  // An answer that arrives while waiting also cancels the "not loaded" note, so found results stay on screen.
  assert.match(ui, /window\.clearInterval\(timer\);\n\s*window\.clearTimeout\(stop\);/);
  assert.match(readFileSync("app/crm/release-ocean.css", "utf8"), /^\.rp-search-toggle \{ display: none; \}/m);
});

test("the shell switches the working CRM language through a function, and the embedded page follows the real bar height", () => {
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(html, /function crmToggleUiLanguage\(\)/);
  const shell = readFileSync("src/features/crm-shell/shell.tsx", "utf8");
  assert.match(shell, /crmToggleUiLanguage/);
  assert.doesNotMatch(shell, /win\.state\.lang/);
  assert.match(readFileSync("app/crm/crm.css", "utf8"), /--crm-header-offset/);
  assert.match(shell, /--crm-header-offset/);
});

test("the sidebar is plain and the header cluster is one row", () => {
  const shell = readFileSync("src/features/crm-shell/shell.tsx", "utf8");
  const css = readFileSync("app/crm/release-ocean.css", "utf8");
  assert.doesNotMatch(shell, /rp-side-veins/);
  assert.doesNotMatch(css, /rp-side-veins/);
  assert.match(css, /\.rp-crm \.rp-bar-end \{\n  display: flex;/);
  assert.match(css, /\[data-crm-unread\] a \{\n    width: 32px;/);
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(html, /embedded \? 'position:absolute;right:14px;bottom:96px;z-index:70;'/);
  assert.match(html, /\(Number\(db\.settings\?\.complexityCoefs\?\.\[k\]\) \|\| 1\)\.toFixed\(2\)/);
});

test("the ocean photograph is the /crm canvas and is not blurred", () => {
  const css = readFileSync("app/crm/release-ocean.css", "utf8");
  assert.match(css, /bg-ocean-1280\.webp/);
  assert.match(css, /bg-ocean-2560\.webp/);
  assert.doesNotMatch(css, /bg-ocean-interior-4k\.jpg/);
  assert.match(css, /backdrop-filter: none !important/);
  assert.ok(readFileSync("public/brand/bg-ocean-1280.webp").byteLength > 1000);
  assert.ok(readFileSync("public/brand/bg-ocean-1280.webp").byteLength < 120000);
});
