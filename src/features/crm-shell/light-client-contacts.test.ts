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

test("ink keeps only the photo header of the contacts editor dark in both themes", () => {
  const always = ink.slice(ink.indexOf("const ALWAYS_DARK"), ink.indexOf("];", ink.indexOf("const ALWAYS_DARK")));
  assert.match(always, /:has\(#client-contact-phone\) > \.flex:first-child/);
  assert.doesNotMatch(always, /:has\(#client-contact-phone\)",/);
  assert.match(ink, /\$\{EMERALD\} :where\(\$\{DARK_ONLY_IN_EMERALD\.join\(", "\)\}\)/);
});
