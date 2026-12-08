import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = readFileSync("app/crm/crm.css", "utf8");
const layer = css.slice(css.indexOf("«добавь в CRM динамичных красок»"));
const read = (path: string) => readFileSync(path, "utf8");

// Owner, 2026-12-07: «добавь в CRM динамичных красок» — colour and motion over the same screens.
test("the colour layer moves only what a phone moves for free", () => {
  assert.ok(layer.length > 1000);
  const frames = [...layer.matchAll(/@keyframes (rp-[\w-]+) \{([^\n]+)\}\n/g)];
  assert.ok(frames.length >= 6);
  for (const [, name, body] of frames) {
    const props = [...body.matchAll(/([\w-]+):/g)].map((match) => match[1]);
    for (const prop of props) assert.ok(["transform", "opacity", "stroke-dasharray"].includes(prop), `${name}: ${prop}`);
  }
  // Every animation starts from its keyframes and rests in the normal state, so «меньше движения»
  // (animation: none above) leaves each screen complete.
  assert.match(css, /prefers-reduced-motion: reduce\) \{\s*\.rp-crm \* \{\s*animation: none !important;/);
  assert.doesNotMatch(layer, /animation:[^;]*\b(forwards|both)\b/);
  assert.doesNotMatch(layer, /display:\s*none|visibility:\s*hidden/);
});

test("the screens carry the hooks the layer paints", () => {
  const hooks: Record<string, string[]> = {
    "src/features/crm-shell/ui.tsx": ["rp-title", "rp-ring-card", "rp-ring-arc", "rp-live", "rp-hero"],
    "src/features/crm-shell/shell.tsx": ["rp-nav-link", "rp-nav-icon", "rp-dock-link", "rp-main-brand"],
    "src/features/crm-shell/project-card.tsx": ["rp-project-card", "rp-bar"],
    "app/crm/page.tsx": ["rp-row", "rp-tile", "rp-donut"],
    "app/crm/projects/page.tsx": ["rp-stage-dot"],
  };
  for (const [path, names] of Object.entries(hooks)) {
    for (const name of names) {
      assert.ok(read(path).includes(name), `${path}: ${name}`);
      assert.ok(layer.includes(`.${name}`), `crm.css: .${name}`);
    }
  }
});
