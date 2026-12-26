import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Owner's rule: no dark text on a dark plate. In the light theme the service rows of a group card
// were dark plates with dark letters; now they are a pale tint of their kind with dark letters.
test("in the light theme a calendar service row is pale with dark letters", () => {
  const tokens = readFileSync("app/crm/contrast-tokens.css", "utf8");
  assert.match(tokens, /html:not\(\[data-rp-crm-theme="emerald"\]\) \.rp-crm:not\(\[data-rp-crm-role="installer"\]\) \.crm-cal-row \{\s*background: color-mix\(in srgb, var\(--crm-cal\) 16%, #ffffff\) !important;\s*color: #002e32 !important;/);
  assert.match(tokens, /:is\(\.crm-cal-row-kind, \.crm-cal-row-time\) \{\s*color: #002e32 !important;/);
  assert.match(tokens, /\.crm-cal-row-crew i \{\s*background: #d4ebe1 !important;/);
});
