import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { isFontRequest } from "../../../e2e/quiet";

test("the icon stylesheet asks only for the woff2 file, and the legacy page preloads it", () => {
  const css = readFileSync("public/vendor/bootstrap-icons-1.11.3/bootstrap-icons.min.css", "utf8");
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(css, /bootstrap-icons\.woff2/);
  assert.doesNotMatch(css, /bootstrap-icons\.woff["?]/);
  assert.match(html, /rel="preload"[^>]+bootstrap-icons\.woff2/);
});

test("a quiet browser wait ignores font files and still notices an open page request", () => {
  assert.equal(isFontRequest("http://127.0.0.1:3000/vendor/bootstrap-icons-1.11.3/fonts/bootstrap-icons.woff?dd67"), true);
  assert.equal(isFontRequest("http://127.0.0.1:3000/fonts/brand/InterVariable.woff2"), true);
  assert.equal(isFontRequest("https://fonts.gstatic.com/s/manrope/v23/font.woff2"), true);
  assert.equal(isFontRequest("http://127.0.0.1:3000/api/v1/legacy-crm/state"), false);
  assert.equal(isFontRequest("http://127.0.0.1:3000/crm/leads"), false);
});
