import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { tagChipStyle, tagInk } from "./tag-colour";

// Owner, 2026-12-12: «ещё теги цветные должны быть».
test("a tag is a filled chip in its own colour, with text that reads on it", () => {
  assert.deepEqual(tagChipStyle("#dc2626"), { backgroundColor: "#dc2626", borderColor: "#dc2626", color: "#ffffff" });
  assert.equal(tagInk("#2563eb"), "#ffffff");
  assert.equal(tagInk("#facc15"), "#16201f", "dark text on a light colour");
  assert.equal(tagInk("#d97706"), "#16201f", "amber is too light for white 11px text");
  assert.deepEqual(tagChipStyle("not-a-colour"), { backgroundColor: "#64748b", borderColor: "#64748b", color: "#ffffff" });
});

test("the project list, the project tile and the working CRM all fill the chip", () => {
  for (const file of ["app/crm/projects/page.tsx", "src/features/crm-shell/project-card.tsx"]) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /style=\{tagChipStyle\(tag\.color\)\}/, file);
    assert.doesNotMatch(source, /style=\{\{ color: tag\.color, borderColor: tag\.color \}\}/, file);
  }
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(html, /\.project-tag \{[^}]*color: var\(--tag-ink, #fff\); background: var\(--tag\); border: 1px solid var\(--tag\);/);
  assert.match(html, /button\.project-tag:not\(\.is-on\) \{ color: var\(--tag\); background: color-mix\(in srgb, var\(--tag\) 12%, white\)/, "in the picker an unchosen tag stays light, so chosen and unchosen differ");
  const stages = readFileSync("private/legacy/production-stages.js", "utf8");
  assert.match(stages, /class="project-tag" style="--tag:\$\{tag\.color\};--tag-ink:\$\{projectTagInk\(tag\.color\)\}"/);
});
