import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { tagChipStyle } from "./tag-colour";

// Owner, 2026-12-13: «квадратными и прозрачными цветными».
test("a tag is a square chip with a see-through fill of its own colour", () => {
  assert.deepEqual(tagChipStyle("#DC2626"), {
    backgroundColor: "#dc262638",
    borderColor: "#dc2626",
    color: "color-mix(in srgb, #dc2626 72%, black)",
    borderRadius: "3px",
  });
  assert.equal(tagChipStyle("not-a-colour").borderColor, "#64748b");
});

test("the project list, the project tile and the working CRM draw the same chip", () => {
  for (const file of ["app/crm/projects/page.tsx", "src/features/crm-shell/project-card.tsx"]) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /style=\{tagChipStyle\(tag\.color\)\}/, file);
    assert.doesNotMatch(source, /rounded-full border px-2 text-\[11px\][^"]*" style=\{tagChipStyle/, file);
  }
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(html, /\.project-tag \{[^}]*border-radius: 3px;[^}]*background: color-mix\(in srgb, var\(--tag\) 22%, transparent\);/);
});
