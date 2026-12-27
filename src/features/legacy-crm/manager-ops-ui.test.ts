import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { MANAGER_OPS_CSS } from "./manager-ops-ui";

test("the manager board is owner-only and does not rewrite the installer screen", () => {
  const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  const installer = readFileSync("private/legacy/installer-day.js", "utf8");
  assert.match(legacy, /case 'managerOps': return u\.role === 'owner'/);
  assert.match(legacy, /\['managerOps', 'Менеджеры сейчас'/);
  assert.match(readFileSync("private/legacy/manager-ops.js", "utf8"), /function renderManagerOps\(/);
  assert.doesNotMatch(installer, /managerOps/);
});

test("dark manager cards are solid deep green with a bright border, glow and white title", () => {
  assert.match(MANAGER_OPS_CSS, /html\[data-rp-crm-theme="emerald"\] #mops \.mops-card/);
  assert.match(MANAGER_OPS_CSS, /background:#0b3a30!important/);
  assert.match(MANAGER_OPS_CSS, /border:1px solid #3dff8a!important/);
  assert.match(MANAGER_OPS_CSS, /box-shadow:0 0 16px 1px rgb\(61 255 138/);
  assert.match(MANAGER_OPS_CSS, /color:#ffffff!important/);
  assert.match(MANAGER_OPS_CSS, /html\[data-rp-crm-theme="emerald"\] #mops \.mops-card[\s\S]*background:#0b3a30!important/);
});
