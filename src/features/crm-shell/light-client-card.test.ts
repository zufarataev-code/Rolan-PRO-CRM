import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Owner, 2026-12-26: no dark panels in the light theme. The client card's sea header in /crm is light there.
// Owner, 2026-12-28: fixed in the card's own rules, nothing laid over them.
test("the client card's sea header is light in its own rule and dark only in the dark theme", () => {
  const css = readFileSync("app/crm/clients/client-card.module.css", "utf8");
  assert.ok(css.includes('.card {\n  --cc-deep: #064e53;\n  --cc-banner-ink: #002e32;'));
  assert.ok(css.includes(':global(html[data-rp-crm-theme="emerald"]) .card {\n  --cc-deep: #07504b;\n  --cc-banner-ink: #f4ffff;'));
  assert.ok(css.includes('url("/brand/bg-ocean-1280.webp") center 55% / cover no-repeat #dcecee;'));
  assert.ok(css.includes(':global(html[data-rp-crm-theme="emerald"]) .banner > div:first-child { background: rgb(5 39 45 / .74); }'));
  assert.ok(!css.includes(':global(html:not([data-rp-crm-theme="emerald"])) .banner'));
});
