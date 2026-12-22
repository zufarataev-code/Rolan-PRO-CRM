import assert from "node:assert/strict";
import test from "node:test";

import { LIVING_GLASS_CSS } from "./living-glass";

test("dark modal tables and payroll tiles use light ink", () => {
  assert.match(LIVING_GLASS_CSS, /\[data-rp-crm-theme="emerald"\] \.modal-content table[\s\S]*#E8F5EF !important/);
  assert.match(LIVING_GLASS_CSS, /\.modal-content table :is\(th, \.text-gray-500, \.text-slate-500\)[\s\S]*#B9D3C8 !important/);
  assert.match(LIVING_GLASS_CSS, /\.modal-content \.emp-tile \{[\s\S]*rgb\(8 36 32\)/);
  assert.match(LIVING_GLASS_CSS, /\.modal-content :is\(h1, h2, h3, h4\)[\s\S]*#E8F5EF !important/);
});
