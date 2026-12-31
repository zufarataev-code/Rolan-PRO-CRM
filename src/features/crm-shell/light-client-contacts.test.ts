import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const glass = readFileSync("src/features/legacy-crm/living-glass.ts", "utf8");
const ink = readFileSync("src/features/legacy-crm/ink.ts", "utf8");
const crm = readFileSync("app/crm/crm.css", "utf8");

test("the client contacts editor is dark emerald only in the dark theme", () => {
  assert.match(glass, /\$\{EMERALD\} \$\{WORKSPACE\} \.modal-content\.workspace-modal:has\(#client-contact-phone\) \{\s*background: #0b2c28 !important;/);
  assert.doesNotMatch(glass, /\$\{UI\}\.workspace-modal:has\(#client-contact-phone\) \{\s*background: #0b2c28/);
});

test("in the light theme the client contacts editor is a pale emerald sheet with a mint header", () => {
  const light = '${LIGHT_THEME} ${WORKSPACE} .modal-content.workspace-modal:has(#client-contact-phone)';
  assert.ok(glass.includes(`${light} {\n  background: #e7f6ef !important;`));
  assert.ok(glass.includes(`${light} :is(input:not([type="checkbox"]), select, textarea) {\n  background: #ffffff !important;`));
  assert.ok(glass.includes("border: 1px solid #8fd0b4 !important;"));
  assert.ok(glass.includes(`${light} .btn-primary {\n  background: #004d4f !important;`));
  assert.ok(glass.includes(`${light} > .flex:first-child {\n  min-height: 0;\n  background: #d2e3da !important;`));
  assert.ok(glass.includes("background-image: none !important;"));
  assert.doesNotMatch(glass, /contacts window is a white sheet/);
});

test("ink keeps the contacts editor and extra-payment boxes dark only in the dark theme", () => {
  const always = ink.slice(ink.indexOf("const ALWAYS_DARK"), ink.indexOf("];", ink.indexOf("const ALWAYS_DARK")));
  assert.doesNotMatch(always, /client-contact-phone/);
  assert.doesNotMatch(always, /installer-adjust/);
  assert.match(ink, /const DARK_ONLY_IN_EMERALD/);
  assert.match(ink, /\$\{EMERALD\} :where\(\$\{DARK_ONLY_IN_EMERALD\.join\(", "\)\}\)/);
  assert.match(ink, /extra-pay window keeps a dark emerald title strip/);
});

test("light theme measurement chips and the installer pay breakdown keep dark letters", () => {
  assert.match(glass, /Light theme: measurement chips stay coloured and pale/);
  assert.match(glass, /\$\{LIGHT_THEME\} \.manager-measure-modal\.mm-v2-on :is\(\.mm-property-pill, \.mm-v2-pill/);
  const cabinet = readFileSync("src/features/legacy-crm/installer-cabinet.ts", "utf8");
  assert.match(cabinet, /Light theme: the installer order is a pale emerald sheet/);
  assert.match(cabinet, /html:not\(\[data-rp-crm-theme="emerald"\]\) body \.installer-pay-breakdown \*/);
});

test("contractor notes and team tabs are pale emerald in the light theme", () => {
  assert.match(crm, /\.rp-crm \.crm-contractors-lead \{[\s\S]*?background: #e7f6ef;/);
  assert.match(crm, /\.rp-crm \.crm-team-tabs button \{[\s\S]*?background: #e7f6ef;/);
  assert.match(crm, /html\[data-rp-crm-theme="emerald"\] \.rp-crm \.crm-team-tabs button \{[\s\S]*?background: #0d2821;/);
});
