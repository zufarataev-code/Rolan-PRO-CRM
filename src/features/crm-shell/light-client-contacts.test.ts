import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const glass = readFileSync("src/features/legacy-crm/living-glass.ts", "utf8");
const ink = readFileSync("src/features/legacy-crm/ink.ts", "utf8");

test("the client contacts editor is dark emerald only in the dark theme", () => {
  assert.match(glass, /\$\{EMERALD\} \$\{WORKSPACE\} \.modal-content\.workspace-modal:has\(#client-contact-phone\) \{\s*background: #0b2c28 !important;/);
  assert.doesNotMatch(glass, /\$\{UI\}\.workspace-modal:has\(#client-contact-phone\) \{\s*background: #0b2c28/);
});

test("in the light theme the client contacts editor is pale with white fields and readable hints", () => {
  const light = '${THEME}:not([data-rp-crm-theme="emerald"]) ${WORKSPACE} .modal-content.workspace-modal:has(#client-contact-phone)';
  assert.ok(glass.includes(`${light} {\n  background: var(--client-card-surface) !important;`));
  assert.ok(glass.includes(`${light} :is(input, select, textarea) {\n  background: #ffffff !important;`));
  assert.ok(glass.includes(`${light} :is(input, textarea)::placeholder {`));
});

test("ink keeps no client photo header dark in the light theme", () => {
  const always = ink.slice(ink.indexOf("const ALWAYS_DARK"), ink.indexOf("];", ink.indexOf("const ALWAYS_DARK")));
  assert.doesNotMatch(always, /client-contact-phone|client-passport|data-client-projects|orders-command-head/);
  const emeraldOnly = ink.slice(ink.indexOf("const DARK_ONLY_IN_EMERALD"), ink.indexOf("];", ink.indexOf("const DARK_ONLY_IN_EMERALD")));
  for (const name of ["#client-contact-phone) > .flex:first-child", ".client-passport) .order-workspace-modal-head", "[data-client-projects]) > .flex:first-child", ".orders-command-head"]) {
    assert.ok(emeraldOnly.includes(name), name);
  }
  assert.match(ink, /\$\{EMERALD\} :where\(\$\{DARK_ONLY_IN_EMERALD\.join\(", "\)\}\)/);
});

test("in the light theme the sea headers use the daylight photo under a white veil, with dark letters", () => {
  const start = glass.indexOf("${LIGHT_OFFICE} :is(\n  .card:has(> div > [data-client-projects]) > .flex:first-child,");
  assert.ok(start > 0);
  const block = glass.slice(start, glass.indexOf("${UI} .card:has(> div > [data-client-projects]) { border-block-start", start));
  assert.match(block, /rgb\(255 255 255 \/ \.95\)/);
  assert.match(block, /url\("\/brand\/bg-ocean-1280\.webp"\)/);
  assert.doesNotMatch(block, /crm-client\/ocean\.webp/);
  assert.match(block, /\)::before \{ content: none; \}/);
  assert.match(block, /color: #002e32 !important;/);
  assert.match(block, /\.order-workspace-close/);
});

test("on a phone the sea headers take an even, strong veil, so the subtitle stays readable over the photo", () => {
  assert.match(glass, /@media \(max-width: 760px\) \{\n  \$\{LIGHT_OFFICE\} :is\([\s\S]*?rgb\(255 255 255 \/ \.93\) 0%, rgb\(255 255 255 \/ \.86\) 100%\)/);
});

test("«Клиент и связь» keeps client-card ink on its tiles, and a dark sheet in the dark theme", () => {
  assert.ok(glass.includes("${UI}.order-workspace-modal:has(.client-passport) .client-passport-detail span {\n  color: var(--client-card-muted) !important;"));
  assert.ok(glass.includes("${UI}.order-workspace-modal:has(.client-passport) .client-passport-detail strong {\n  color: var(--client-card-text) !important;"));
  assert.ok(glass.includes("${EMERALD} ${WORKSPACE} .order-workspace-modal:has(.client-passport) .order-workspace-modal-body {\n  background: var(--client-card-surface) !important;"));
  assert.doesNotMatch(glass, /\$\{UI\}\.order-workspace-modal:has\(\.client-passport\) \.order-workspace-modal-body \{/);
  const emeraldOnly = ink.slice(ink.indexOf("const DARK_ONLY_IN_EMERALD"), ink.indexOf("];", ink.indexOf("const DARK_ONLY_IN_EMERALD")));
  assert.ok(emeraldOnly.includes(".client-passport) .order-workspace-modal-body"));
});

test("the client card on the clients page has the same light sea header in the light theme", () => {
  const css = readFileSync("app/crm/clients/client-card.module.css", "utf8");
  const light = ':global(html:not([data-rp-crm-theme="emerald"])) .banner {';
  assert.ok(css.includes(`${light}\n  --cc-banner-ink: #002e32;`));
  assert.ok(css.includes('url("/brand/bg-ocean-1280.webp") center 55% / cover no-repeat #dcecee;'));
  assert.ok(css.includes(':global(html:not([data-rp-crm-theme="emerald"])) .banner > div:first-child { background: transparent; }'));
});
