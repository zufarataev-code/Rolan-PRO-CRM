import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { crmProjectFrame, crmProjectHref } from "../crm-shell/nav";

// Owner, 2026-12-17: «Добавить услуги проекта» did nothing, and a new service line came with «Смарт» already chosen.
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const fn = (src: string, name: string) => {
  const a = src.indexOf(`function ${name}(`);
  assert.ok(a >= 0, name);
  return src.slice(a, src.indexOf("\n}\n", a) + 3);
};

test("the «Добавить услуги проекта» button opens the service picker instead of scrolling to nothing", () => {
  const next = fn(html, "projectServicesNextAction");
  assert.match(next, /projectOpenAddServices\(/);
  assert.doesNotMatch(next, /data-project-card-services/);
  assert.match(fn(html, "projectOpenAddServices"), /openProjectDirectionPicker|openServiceCashier/);
  assert.match(html, /#\\\/order\\\/\(\[\^\/\]\+\)\\\/services/, "the card opened at …/services opens the picker");
});

test("the dashboard's next step for a project without services opens the picker", () => {
  assert.equal(crmProjectHref({ id: "o1", nextKey: "add_services" }), "/crm/projects/o1/services");
  assert.equal(crmProjectHref({ id: "o1", nextKey: "measure" }), "/crm/projects/o1");
  assert.equal(crmProjectFrame("/crm/projects/o1/services")?.src, "/legacy-crm#/order/o1/services");
  assert.equal(crmProjectFrame("/crm/projects/o1")?.src, "/legacy-crm#/order/o1");
});

test("a new service line has no direction until the manager picks one", () => {
  assert.doesNotMatch(fn(html, "projectEstimateAddQuickLine"), /'smart_film'/);
  assert.doesNotMatch(fn(html, "projectEstimateSyncQuickServices"), /'smart_film'/);
  assert.doesNotMatch(fn(stages, "quickEntryNewLine"), /filmDirections\(\)\[0\]/);
  assert.match(fn(stages, "quickEntryLineSkipReason"), /line\?\.dir \? 'выберите услугу' : 'выберите направление'/);
  assert.match(fn(html, "projectQuickCompletionIssues"), /не выбрано направление/);
  assert.match(fn(html, "projectQuickLineFilms"), /if \(!line\?\.serviceType\) return \[\];/);
});
