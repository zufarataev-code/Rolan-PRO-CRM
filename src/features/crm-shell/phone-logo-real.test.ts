import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Owner, 2026-12-08: only the real logo, never recoloured; 2026-12-19: never white on white.
test("the phone top bar shows the real dark logo in its off-white cell, in both themes", () => {
  const css = readFileSync("app/crm/release-ocean.css", "utf8");
  const phone = css.slice(css.indexOf("Phone and tablet keep the dark bar"));
  assert.doesNotMatch(phone.slice(0, 1200), /html:not\(\[data-rp-crm-theme="emerald"\]\) \.rp-crm header\.rp-crm-topbar \.rp-logo-link/);
  assert.match(phone, /\.rp-crm header\.rp-crm-topbar \.rp-logo-link \{\s*padding: 4px 8px;\s*border-radius: 8px;\s*background: #f4f8f6;/);
  assert.match(phone, /\.rp-logo-link \.rp-living-logo img \{\s*content: url\("\/brand\/rolan-pro-logo-dark\.svg"\) !important;/);
  assert.match(phone, /\.rp-logo-link \.rp-living-logo__snow \{\s*display: block !important;/);
  assert.doesNotMatch(phone, /\.rp-logo-link \.rp-living-logo__snow \{\s*display: none !important;/);
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\) \{\s*\.rp-crm header\.rp-crm-topbar \.rp-living-logo__flake \{\s*animation: rp-living-logo-snow 4\.8s linear infinite !important;/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.rp-crm header\.rp-crm-topbar \.rp-living-logo__flake \{\s*animation: none !important;/);
  const shell = readFileSync("src/features/crm-shell/shell.tsx", "utf8");
  const link = shell.slice(shell.indexOf('className="rp-logo-link'), shell.indexOf("</Link>", shell.indexOf('className="rp-logo-link')));
  assert.match(link, /variant="on-light"/);
});
