import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Owner, 2026-12-26: no dark panels in the light theme. The client card's sea header in /crm is light there.
test("the client card on the clients page has a light sea header in the light theme", () => {
  const css = readFileSync("app/crm/clients/client-card.module.css", "utf8");
  const light = ':global(html:not([data-rp-crm-theme="emerald"])) .banner {';
  assert.ok(css.includes(`${light}\n  --cc-banner-ink: #002e32;`));
  assert.ok(css.includes('url("/brand/bg-ocean-1280.webp") center 55% / cover no-repeat #dcecee;'));
  assert.ok(css.includes(':global(html:not([data-rp-crm-theme="emerald"])) .banner > div:first-child { background: transparent; }'));
});
