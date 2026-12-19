import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { CHIP_BACKDROPS, MIN_CONTRAST, contrast, fillOver, tagChipColours, tagChipStyle } from "./tag-colour";

// Owner, 2026-12-13: «квадратными и прозрачными цветными».
test("a tag is a square chip with a light see-through fill of its own colour and a border of it", () => {
  const style = tagChipStyle("#DC2626");
  assert.equal(style.borderColor, "#dc2626");
  assert.equal(style.borderRadius, "3px");
  assert.match(style.backgroundColor, /^#[0-9a-f]{6}eb$/);
  assert.equal(style.WebkitTextFillColor, style.color);
  assert.equal(tagChipStyle("not-a-colour").borderColor, "#64748b");
});

// Owner, 2026-12-17 (iPad): «Не дозвонился» was pale text on a pale chip on the emerald table.
test("every default tag reads at WCAG AA on the light and on the dark CRM skin", () => {
  const defaults = ["#dc2626", "#64748b", "#7c3aed", "#2563eb", "#d97706", "#b45309", "#0891b2", "#334155", "#059669", "#CBD5E1", "#facc15"];
  for (const colour of defaults) {
    const { fill, text } = tagChipColours(colour);
    for (const backdrop of CHIP_BACKDROPS) {
      const ratio = contrast(text, fillOver(fill, backdrop));
      assert.ok(ratio >= MIN_CONTRAST, `${colour} on ${backdrop}: ${ratio.toFixed(2)}`);
    }
  }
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
