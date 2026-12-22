import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

test("employee pickers use the same card and a mint check when selected", () => {
  for (const rule of [".install-chip.on", ".hist-chip.on", ".work-person:has(input:checked)", ".project-estimate-assignee:has(input:checked)"]) {
    assert.match(html, new RegExp(rule.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  assert.match(html, /\.install-chip\.on::before \{ content:"✓ "/);
  assert.match(html, /\.hist-chip\.on::before \{ content: "✓"/);
  assert.match(html, /accent-color: #8fd0b4/);
});
