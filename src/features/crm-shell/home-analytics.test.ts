import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("the owner home keeps the analytics block that #996 moved off «Главная»", () => {
  const page = readFileSync("app/crm/page.tsx", "utf8");
  assert.match(page, /function OwnerAnalytics/);
  assert.match(page, /data\.user\.role === "owner" \? <OwnerAnalytics \/>/);
  assert.match(page, /label="Аналитика"/);
  assert.match(page, /data-owner-period-table/);
  assert.match(page, /crm-home-pulse-cards/);
  assert.match(page, /period=\$\{choice\.unit\}/);
  assert.match(page, /href="\/crm\/analytics"/);
  const css = readFileSync("app/crm/three-sections.css", "utf8");
  assert.match(css, /crm-m-tiles\.is-analytics/);
  assert.match(css, /data-rp-crm-theme="emerald".*is-analytics/s);
});
