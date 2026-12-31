import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { INK_CSS } from "./ink";
import { LIVING_GLASS_CSS } from "./living-glass";

test("dark modal tables and payroll tiles use light ink", () => {
  assert.match(LIVING_GLASS_CSS, /\[data-rp-crm-theme="emerald"\] \.modal-content table[\s\S]*#E8F5EF !important/);
  assert.match(LIVING_GLASS_CSS, /\.modal-content table :is\(th, \.text-gray-500, \.text-slate-500\)[\s\S]*#B9D3C8 !important/);
  assert.match(LIVING_GLASS_CSS, /\.modal-content \.emp-tile \{[\s\S]*rgb\(8 36 32\)/);
  assert.match(LIVING_GLASS_CSS, /\.modal-content :is\(h1, h2, h3, h4\)[\s\S]*#E8F5EF !important/);
});

// Owner: no white text on white. The body of a workspace window («Расчёт проекта») stays #fbfdff in the dark theme and a
// document is a white sheet, so the light ink for modal tables and headings must not reach inside them.
test("light sheets inside a dark window keep their dark ink", () => {
  const block = LIVING_GLASS_CSS.slice(LIVING_GLASS_CSS.indexOf("Modal tables and the employee tiles"));
  const rules = [...block.matchAll(/([^{}]*\.modal-content (?:table|:is\(h1, h2, h3, h4\))[^{}]*)\{([^}]*)\}/g)].filter(([, , body]) => /color: #/.test(body));
  assert.equal(rules.length, 4);
  for (const [, selector] of rules) {
    for (const part of selector.split(/,\n/)) assert.match(part, /:not\(\.order-workspace-modal-body \*, \.pdf-document \*, \.account-order-card, /, part.slice(0, 120));
  }
  assert.match(LIVING_GLASS_CSS, /\.order-workspace-modal-body:not\(\.hist-page\)[^{]*\{\s*--lg-text: #153339;/, "its body takes the light theme's ink inside /crm");
  assert.match(block, /\.modal-content table :is\(\.tag, button,[^{]*\{\s*-webkit-text-fill-color: currentColor !important;/, "a tag keeps its own ink on its own ground");
});

test("the pay terms window names its fields in light ink in the dark theme", () => {
  assert.match(LIVING_GLASS_CSS, /\[data-rp-crm-theme="emerald"\] \.modal-content:has\(#pc-type\) :is\(label, p\) \{\s*color: #D5F3E6 !important;/);
});

test("the project total on the dark overview cards: amber marks keep dark ink, the label and the link are light", () => {
  assert.match(LIVING_GLASS_CSS, /\.rpc \.project-total-edit :is\(\.tag, \.rp-price-manual\) \{\s*background: #FEF3C7 !important;\s*color: #78350F !important;\s*-webkit-text-fill-color: #78350F !important;/);
  assert.match(LIVING_GLASS_CSS, /\.rpc \.project-total-edit label \{\s*color: #E8F5EF !important;/);
  assert.match(LIVING_GLASS_CSS, /\.rpc :is\(input:not\([^{]*\{\s*background: #0d2821 !important;[^}]*-webkit-text-fill-color: #E8F5EF !important;/, "the sum in the field is light on a dark ground");
  assert.match(LIVING_GLASS_CSS, /\.rpc \.project-total-edit \.rp-price-reset \{\s*color: #8fd0b4 !important;/);
});

// The ink layer (ink.ts) is the last word on letters: it has to know the boxes of this release too.
test("the ink layer knows the pale sheet of the workspace windows and the dark fields of the extra-payment window", () => {
  const box = (selector: string) => INK_CSS.split("}").find((rule) => rule.includes(selector) && rule.includes("--ink:")) ?? "";
  assert.match(box(".order-workspace-modal-body:not(.hist-page)"), /--ink: #10312b;/, "dark letters on the pale sheet in both themes");
  const fields = INK_CSS.indexOf('[data-rp-crm-theme="emerald"]') >= 0
    ? INK_CSS.indexOf(":where(.installer-adjust-modal) :where(:is(input")
    : -1;
  assert.ok(fields > INK_CSS.indexOf("/* 2. Fields"), "after the general rule for fields, which has the same weight");
  assert.match(INK_CSS.slice(fields, fields + 400), /--ink: #f7fffb;/, "light letters in the dark fields of the dark theme");
  const lightAdjust = INK_CSS.indexOf(":where(.installer-adjust-modal) :where(:is(input", fields + 1);
  assert.ok(lightAdjust > fields, "the light theme names the extra-payment fields after the dark theme");
  assert.match(INK_CSS.slice(lightAdjust, lightAdjust + 400), /--ink: #10312b;/, "dark letters in the light extra-payment fields");
  const claimFields = INK_CSS.indexOf(":where(.claim-dialog) :where(:is(input");
  assert.ok(claimFields > lightAdjust, "the light claim window is named after the extra-payment fields");
  assert.match(INK_CSS.slice(claimFields, claimFields + 400), /--ink: #10312b;/, "dark letters in the light claim fields");
  const tail = (from: number) => INK_CSS.slice(from, INK_CSS.indexOf("{", from)).match(/:not\(\.pdf-document.*$/)?.[0].trim();
  assert.ok(tail(fields), "the document exception adds weight to a rule");
  assert.equal(tail(fields), tail(INK_CSS.indexOf("/* 2. Fields") + 1), "the same weight as the general rule for fields");
  for (const name of [".installer-adjust", ".installer-adjust-modal", ".installer-pay-breakdown"]) assert.match(box(`${name},`) || box(`${name})`), /--ink: #f7fffb;/, `${name} is dark in the dark theme`);
  assert.match(INK_CSS, /\[data-rp-crm-theme="emerald"\][^{]*:where\(\.claim-card, \.claim-dialog\) \{[^}]*--ink: #f7fffb;/, "claim windows stay dark in the dark theme");
});

test("the manager's pay block takes the ink of its card", () => {
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(html, /\.mgr-pay-terms \{[^}]*color:var\(--lg-accent/);
  assert.match(html, /\.mgr-plan-foot \{[^}]*color:var\(--text-muted/);
  assert.match(html, /\.mgr-link \{[^}]*color:var\(--lg-accent/);
});
