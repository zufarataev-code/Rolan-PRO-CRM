import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { PHONE_TOPBAR_CSS, PHONE_TOPBAR_HTML } from "./phone-topbar";

test("the phone top bar is one 56px row for every role, with a photo slot", () => {
  assert.match(PHONE_TOPBAR_CSS, /html\[data-rp-embed="1"\] body \.app-shell \.app-topbar \{ display: none !important; \}/);
  assert.match(PHONE_TOPBAR_CSS, /height: 56px/);
  assert.match(PHONE_TOPBAR_CSS, /html\[data-rp-embed="1"\] body \.app-shell \.app-topbar \{ display: none !important; \}/);
  assert.match(PHONE_TOPBAR_CSS, /border-radius: 12px/);
  assert.match(PHONE_TOPBAR_CSS, /width: 40px/);
  assert.match(PHONE_TOPBAR_CSS, /staff-photo-empty/);
  assert.match(PHONE_TOPBAR_CSS, /installer-today-hello/);
  assert.match(PHONE_TOPBAR_HTML, /aria-label", "Поиск"/);
  assert.match(PHONE_TOPBAR_HTML, /crmPickOwnPhoto/);
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(html, /function installerHelloHtml/);
  assert.match(html, /Привет, \$\{first\}/);
  assert.match(html, /rolanpro\|rolan\|pro/);
  assert.match(PHONE_TOPBAR_CSS, /order: 4/);
  assert.match(html, /Добавить фото/);
  assert.match(html, /function crmSaveOwnPhoto/);
  assert.match(readFileSync("app/legacy-crm/route.ts", "utf8"), /PHONE_TOPBAR_HTML/);
  assert.match(readFileSync("src/features/crm-shell/shell.tsx", "utf8"), /Добавить фото/);
  assert.match(readFileSync("app/crm/release-ocean.css", "utf8"), /@layer utilities \{\n    \.rp-crm header\.rp-crm-topbar \.rp-menu-btn \{ display: none !important; \}/);
  assert.match(readFileSync("app/crm/release-ocean.css", "utf8"), /grid-template-areas: "logo search end"/);
  assert.match(readFileSync("app/crm/release-ocean.css", "utf8"), /align-items: center !important/);
  assert.match(readFileSync("app/crm/overview-glass.css", "utf8"), /flex-wrap: nowrap/);
});
