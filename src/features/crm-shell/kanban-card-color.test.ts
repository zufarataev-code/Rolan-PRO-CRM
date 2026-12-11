import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

import { DIRECTIONS, DIRECTION_ALIASES } from "../legacy-crm/entity-tokens";

const nativeCss = readFileSync("app/crm/crm.css", "utf8");
const legacyHtml = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const legacyTheme = readFileSync("src/features/legacy-crm/living-glass.ts", "utf8");
const card = readFileSync("src/features/crm-shell/project-card.tsx", "utf8");

test("both Project boards fill each entire card with its own accent", () => {
  assert.match(card, /className="rp-kanban-project-card /);
  assert.match(card, /"--rp-project-tone": tone/);
  assert.doesNotMatch(card, /borderLeftColor|borderLeftWidth/);
  assert.match(nativeCss, /background-color: color-mix\(in srgb, var\(--rp-project-tone,/);
  assert.match(legacyTheme, /background-color: color-mix\(in srgb, var\(--accent,/);
  assert.doesNotMatch(legacyHtml, /\.kanban-card::before|kanban-card-top/);
});

test("an unmeasured project takes its existing direction colour; B2B and Premium still take precedence", () => {
  const source = legacyHtml.slice(legacyHtml.indexOf("function orderKanbanAccent("), legacyHtml.indexOf("function orderKanbanUrgency("));
  const context = {
    getClient: (id: string) => ({ type: id === "company" ? "commercial" : "residential" }),
    orderKanbanRevenue: (o: { revenue?: number }) => o.revenue ?? 0,
    windowCatalog: (w: unknown) => w,
    rpDirectionKey: (k: string) => DIRECTION_ALIASES[k],
    rpDir: (k: keyof typeof DIRECTIONS) => DIRECTIONS[k],
  };
  const get = runInNewContext(source + "\norderKanbanAccent;", context) as (order: Record<string, unknown>) => { color: string; label: string };
  assert.equal(get({ serviceType: "solar_film" }).color, DIRECTIONS.solar.color);
  assert.equal(get({ serviceType: "smart_film" }).color, DIRECTIONS.smart.color);
  assert.equal(get({ serviceType: "smart_film", measurements: { rooms: [{ windows: [{ category: "privacy" }] }] } }).color, DIRECTIONS.privacy.color);
  assert.equal(get({ clientId: "company", serviceType: "smart_film" }).label, "B2B");
  assert.equal(get({ revenue: 5000, serviceType: "solar_film" }).label, "Premium");
});

function srgb(hex: string) {
  return hex.match(/\w\w/g)!.map((component) => parseInt(component, 16) / 255);
}
function luminance(rgb: number[]) {
  const lin = rgb.map((c) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

test("the full opaque fills stay distinct and all primary/secondary text passes 4.5:1 in both themes", () => {
  const accents = Object.values(DIRECTIONS).map((tone) => tone.color).concat(["#0f172a", "#2563eb", "#059669"]);
  for (const [block, foregrounds] of [
    [nativeCss.slice(nativeCss.indexOf("/* A project’s category"), nativeCss.indexOf(".rp-crm [data-crm-unread]")), [["#153339", "#334b50", "#0d5047"], ["#effbf5", "#bad8ce", "#a0ecd0"]]],
    [legacyTheme.slice(legacyTheme.indexOf("/* Match the modern Projects board"), legacyTheme.indexOf("${UI} .project-command-contact {")), [["#153339", "#334b50", "#15563e", "#801e24"], ["#effbf5", "#bad8ce", "#9ff0c6", "#ffb3b8"]]],
  ] as const) {
    const rules = [...block.matchAll(/--rp-project-card-base: (#[\da-f]+);\s+--rp-project-card-weight: (\d+)%/gi)];
    assert.equal(rules.length, 2);
    for (const [i, [, base, percent]] of rules.entries()) {
      assert.ok(base.length === 4 || base.length === 7, "base is opaque");
      const baseRgb = srgb(base.length === 4 ? [...base.slice(1)].map((c) => c.repeat(2)).join("") : base);
      const weight = Number(percent) / 100;
      const backgrounds = accents.map((accent) => baseRgb.map((c, channel) => c * (1 - weight) + srgb(accent)[channel] * weight));
      assert.equal(new Set(backgrounds.map((background) => background.map((c) => Math.round(c * 255)).join(","))).size, accents.length);
      for (const background of backgrounds) {
        for (const foreground of foregrounds[i]) {
          const a = luminance(background);
          const b = luminance(srgb(foreground));
          assert.ok((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5, foreground);
        }
      }
    }
  }
  assert.match(card, /rp-kanban-project-dot/);
  assert.match(nativeCss, /\.rp-kanban-project-dot\s*\{\s*background-color: var\(--rp-project-tone/);
});
