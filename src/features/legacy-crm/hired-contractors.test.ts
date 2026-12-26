import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const page = readFileSync("src/features/contractors/directory.tsx", "utf8");

test("hired contractors from the service-providers list can be assigned like staff", () => {
  assert.match(page, /Поставщики услуг/);
  assert.match(page, /\+ Наёмный на подряд/);
  assert.match(stages, /function historyServiceProviders\(/);
  assert.match(stages, /historyPickContractor\(/);
  assert.match(stages, /installDraftToggleHired\(/);
  assert.match(stages, /hiredNames/);
  assert.match(stages, /оплата идёт в расходы проекта, не в зарплату/);
});
