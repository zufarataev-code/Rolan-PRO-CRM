import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import test from "node:test";

import { crmNavFor, crmNavImage } from "./nav";

// Owner, 2026-12-12: «сделай иконки меню реалистичными, цветными».
test("every menu item has its own colour icon file, small enough to load with the menu", () => {
  for (const role of ["owner", "manager"] as const) {
    const seen = new Set<string>();
    for (const item of crmNavFor(role).flatMap((group) => group.items)) {
      const src = crmNavImage(item);
      assert.ok(src, `${item.title} has a colour icon`);
      assert.match(src!, /^\/brand\/menu\/[a-z]+\.webp$/);
      assert.ok(existsSync(`public${src}`), `${src} is in the repository`);
      assert.ok(statSync(`public${src}`).size < 8000, `${src} is small`);
      assert.ok(!seen.has(src!), `${src} is used once`);
      seen.add(src!);
    }
  }
  assert.equal(crmNavImage({ title: "Нет такого пункта" }), null, "an unknown item falls back to the line glyph");
  assert.ok(existsSync("public/brand/menu/fluent-emoji-LICENSE.txt"), "the icons' licence travels with them");
});

test("the menu and the phone dock draw the colour icon, the line glyph only as a fallback", () => {
  const shell = readFileSync("src/features/crm-shell/shell.tsx", "utf8");
  assert.match(shell, /<NavIcon item=\{item\} Icon=\{Icon\} size=\{22\} \/>/);
  assert.match(shell, /<NavIcon item=\{item\} Icon=\{Icon\} size=\{26\} \/>/);
  assert.match(shell, /if \(!src\) return <Icon /);
  assert.match(shell, /alt="" aria-hidden="true"/, "the title next to it names the item; the picture is decoration");
});
