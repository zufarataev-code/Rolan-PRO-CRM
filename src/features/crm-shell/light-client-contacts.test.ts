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

test("in the light theme the client contacts editor is a white sheet with dark letters and bordered fields", () => {
  const light = '${LIGHT_THEME} ${WORKSPACE} .modal-content.workspace-modal:has(#client-contact-phone)';
  assert.ok(glass.includes(`${light} {\n  background: #ffffff !important;`));
  assert.ok(glass.includes(`${light} :is(input:not([type="checkbox"]), select, textarea) {\n  background: #ffffff !important;`));
  assert.ok(glass.includes("border: 1px solid #3f4f4b !important;"));
  assert.ok(glass.includes(`${light} .btn-primary {\n  background: #004d4f !important;`));
  assert.ok(glass.includes(`${light} > .flex:first-child {\n  min-height: 0;\n  background: #f7f8f9 !important;`));
});

test("ink keeps the contacts editor and extra-payment boxes dark only in the dark theme", () => {
  const always = ink.slice(ink.indexOf("const ALWAYS_DARK"), ink.indexOf("];", ink.indexOf("const ALWAYS_DARK")));
  assert.doesNotMatch(always, /client-contact-phone/);
  assert.doesNotMatch(always, /installer-adjust/);
  assert.match(ink, /const DARK_ONLY_IN_EMERALD/);
  assert.match(ink, /\$\{EMERALD\} :where\(\$\{DARK_ONLY_IN_EMERALD\.join\(", "\)\}\)/);
});

test("contractor notes and team tabs are light in the light theme", () => {
  assert.match(crm, /\.rp-crm \.crm-contractors-lead \{[\s\S]*?background: #ffffff;/);
  assert.match(crm, /\.rp-crm \.crm-team-tabs button \{[\s\S]*?background: #ffffff;/);
  assert.match(crm, /html\[data-rp-crm-theme="emerald"\] \.rp-crm \.crm-team-tabs button \{[\s\S]*?background: #0d2821;/);
});
