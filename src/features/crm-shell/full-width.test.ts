import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { EMBED_FRAME_CSS } from "../legacy-crm/embed-frame";

// Owner, 2026-12-24: on a computer the CRM takes the whole screen. The page used to stop at 1440px, so a
// 2560px monitor showed 424px of empty photo on each side.
const css = readFileSync("app/crm/crm.css", "utf8");
const rule = (source: string, selector: string) => {
  const start = source.indexOf(`\n${selector} {`);
  assert.ok(start >= 0, `${selector} is missing`);
  return source.slice(start, source.indexOf("}", start));
};

test("the shell gives the page and the top bar the whole width", () => {
  for (const selector of [".rp-crm-content", ".rp-crm-topbar-inner"]) {
    const body = rule(css, selector);
    assert.match(body, /\n  width: 100%;/, selector);
    assert.doesNotMatch(body, /max-width|min\(100%/, selector);
  }
});

test("the control center does not add its own limit inside the shell", () => {
  assert.doesNotMatch(rule(readFileSync("app/legacy-crm/control-center/control-center.css", "utf8"), ".cc-wrap"), /max-width/);
});

test("a paragraph, not the page, keeps a readable line", () => {
  assert.match(css, /\.rp-crm-content p:not\(\.text-center\) \{\s*max-width: 90ch;/);
  assert.match(EMBED_FRAME_CSS, /\.app-content p:not\(\.text-center\),[^{]*\{ max-width: 90ch; \}/);
});
