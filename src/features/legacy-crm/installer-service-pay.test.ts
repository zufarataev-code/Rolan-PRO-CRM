import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { installerServicePay } from "./installer-service-pay";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");

test("100 m of protective film at $3, two installers: $150 each", () => {
  const pay = installerServicePay({ qty: 100, rate: 3, crew: 2 });
  assert.equal(pay.coefficient, 1);
  assert.equal(pay.total, 300);
  assert.equal(pay.each, 150);
});

test("the same job with French windows: 300 × 1.2 = $360, $180 each", () => {
  const pay = installerServicePay({ qty: 100, rate: 3, french: true, crew: 2 });
  assert.equal(pay.coefficient, 1.2);
  assert.equal(pay.total, 360);
  assert.equal(pay.each, 180);
});

test("one installer on a standard job keeps the whole $300", () => {
  const pay = installerServicePay({ qty: 100, rate: 3, crew: 1 });
  assert.equal(pay.total, 300);
  assert.equal(pay.each, 300);
});

test("199.81 sq ft protective film at $3, k=1.2, two installers: $359.66 each", () => {
  const pay = installerServicePay({ qty: 199.81, rate: 3, french: true, crew: 2 });
  assert.equal(pay.coefficient, 1.2);
  assert.equal(pay.total, 719.32);
  assert.equal(pay.each, 359.66);
});

test("silicone done by a hired contractor pays the installer nothing", () => {
  const pay = installerServicePay({ qty: 180, rate: 1.5, crew: 1, contractor: true });
  assert.equal(pay.each, 0);
  assert.equal(pay.total, 0);
});

test("the new piece-rate rule stays off until the owner turns it on", () => {
  assert.match(stages, /function payrollPieceRateOn\(\)/);
  assert.match(stages, /db\.settings\?\.automations\?\.payrollPieceRate === true/);
  assert.match(stages, /payrollPieceRateOn\(\) \? installerFrenchFactor\(win\) : installerComplexityFactor\(o\)/);
});
