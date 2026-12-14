import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { EMBED_FRAME_CSS } from "../legacy-crm/embed-frame";

test("inside /crm the working title strip is not shown; the shell bar is the only one", () => {
  assert.match(EMBED_FRAME_CSS, /html\[data-rp-embed="1"\] \.app-topbar,\nhtml\[data-rp-embed="1"\] \.topbar-title/);
  assert.match(EMBED_FRAME_CSS, /display: none !important;/);
  const ui = readFileSync("src/features/crm-shell/ui.tsx", "utf8");
  assert.doesNotMatch(ui, /rp-coastal-page-header/);
  assert.match(ui, /Раздел недоступен/);
});

test("global search is the working CRM's own match, reused by the shell", () => {
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(html, /function crmGlobalSearchHits\(q\)/);
  assert.match(html, /const hits = crmGlobalSearchHits\(q\)/);
  assert.match(readFileSync("src/features/crm-shell/global-search.tsx", "utf8"), /crmGlobalSearchHits/);
  assert.match(readFileSync("src/features/crm-shell/shell.tsx", "utf8"), /<GlobalSearch \/>/);
  assert.match(readFileSync("src/features/crm-shell/shell.tsx", "utf8"), /<UnreadBell /);
});

test("the ocean photograph is the /crm canvas and is not blurred", () => {
  const css = readFileSync("app/crm/release-ocean.css", "utf8");
  assert.match(css, /bg-ocean-interior-4k\.jpg/);
  assert.match(css, /backdrop-filter: none !important/);
  assert.ok(readFileSync("public/brand/bg-ocean-interior-4k.jpg").byteLength > 1000);
});
