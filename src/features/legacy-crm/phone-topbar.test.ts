import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { EMBED_FRAME_CSS } from "./embed-frame";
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

test("inside /crm the working CRM never shows its own phone bar under the shell's one", () => {
  // Same two classes and the same tags as the phone rule, plus the embed attribute: it wins in any order.
  assert.match(PHONE_TOPBAR_CSS, /html body \.app-shell \.app-topbar \{/);
  assert.match(PHONE_TOPBAR_CSS, /html:not\(\[data-rp-crm-theme="emerald"\]\) body \.app-shell \.mobile-primary-nav/);
  assert.doesNotMatch(PHONE_TOPBAR_CSS, /html body \.app-shell \.mobile-primary-nav \{\s*background: #002024/);
  assert.match(EMBED_FRAME_CSS, /html\[data-rp-embed="1"\] body \.app-shell \.app-topbar \{ display: none !important; \}/);
});

test("the shell's phone bar keeps the real logo and no loose buttons", () => {
  const shell = readFileSync("src/features/crm-shell/shell.tsx", "utf8");
  const link = shell.slice(shell.indexOf('className="rp-logo-link'), shell.indexOf("<ToolsSlot />"));
  assert.match(link, /<LivingLogo /);
  assert.doesNotMatch(link, /variant="on-dark"/);
  const css = readFileSync("app/crm/crm.css", "utf8");
  assert.match(css, /@layer utilities \{\s*@media \(max-width: 1023px\) \{\s*\.rp-crm header\.rp-crm-topbar \.rp-reload-desk \{ display: none !important; \}/);
  assert.match(css, /@media \(max-width: 767px\) \{\s*\.rp-crm header\.rp-crm-topbar \.rp-menu-btn \{ display: none !important; \}/);
});
