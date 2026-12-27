import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("the owner home keeps the analytics block that #996 moved off «Главная»", () => {
  const page = readFileSync("app/crm/page.tsx", "utf8");
  assert.match(page, /function OwnerAnalytics/);
  assert.match(page, /label="Аналитика"/);
  assert.match(page, /data-owner-period-table/);
  assert.match(page, /crm-home-pulse-cards/);
  assert.match(page, /period=\$\{choice\.unit\}/);
  assert.match(page, /href="\/crm\/analytics"/);
  const css = readFileSync("app/crm/three-sections.css", "utf8");
  assert.match(css, /crm-m-tiles\.is-analytics/);
  assert.match(css, /data-rp-crm-theme="emerald".*is-analytics/s);
});

test("the owner home is a finance dashboard; the urgent list stays on the manager home", () => {
  const page = readFileSync("app/crm/page.tsx", "utf8");
  assert.match(page, /function OwnerFigures/);
  assert.match(page, /function Missed/);
  assert.match(page, /Упущено менеджерами/);
  assert.match(page, /owner \? \([\s\S]*<OwnerFigures[\s\S]*\) : \([\s\S]*<Urgent data=\{data\}/);
  const server = readFileSync("src/features/crm-shell/money-server.ts", "utf8");
  assert.match(server, /LEAD_CALL_SLA_HOURS/);
  assert.match(server, /touches: \[\]/);
  const model = readFileSync("private/legacy/crm-shell-models.js", "utf8");
  assert.match(model, /function crmShellMissedKp/);
  assert.match(model, /touches: \[\]/);
  const css = readFileSync("app/crm/three-sections.css", "utf8");
  assert.match(css, /is-owner-home/);
  assert.match(css, /#0d4130/);
  assert.match(css, /#1eac55/);
  assert.match(page, /is-missed/);
});
