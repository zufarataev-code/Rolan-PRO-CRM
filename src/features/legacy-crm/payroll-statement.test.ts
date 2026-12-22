import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

test("the weekly statement lists each service, silicone, removal, hours and miles", () => {
  assert.match(html, /payrollWeekStatementHtml\(p\.user, p\.breakdown, start, end\)/);
  assert.match(stages, /function payrollWeekStatementHtml/);
  assert.match(stages, /Силикон:/);
  assert.match(stages, /Снятие плёнки:/);
  assert.match(stages, /Часы:/);
  assert.match(stages, /Мили:/);
  assert.match(stages, /ожидает закрытия/);
  assert.match(stages, /Печать ведомости/);
  assert.match(stages, /÷ \$\{line\.crew\}/);
});
