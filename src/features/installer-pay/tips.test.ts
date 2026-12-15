import assert from "node:assert/strict";
import test from "node:test";

import { installerTipAmount, installerTipShare, tipFamilyFromService, tipPreset } from "./tips";

test("each film family has the owner's check and the three tip buttons", () => {
  assert.deepEqual(tipPreset("sun_decorative"), { family: "sun_decorative", checkMinimumUsd: 600, amounts: [50, 90, 120], defaultAmount: 90 });
  assert.deepEqual(tipPreset("protective"), { family: "protective", checkMinimumUsd: 1000, amounts: [100, 150, 200], defaultAmount: 150 });
  assert.deepEqual(tipPreset("smart"), { family: "smart", checkMinimumUsd: 2500, amounts: [150, 250, 375], defaultAmount: 250 });
});

test("a service code picks one family", () => {
  assert.equal(tipFamilyFromService("SOLAR"), "sun_decorative");
  assert.equal(tipFamilyFromService("decorative"), "sun_decorative");
  assert.equal(tipFamilyFromService("PRIVACY"), "sun_decorative");
  assert.equal(tipFamilyFromService("SAFETY"), "protective");
  assert.equal(tipFamilyFromService("SMART_FILM"), "smart");
  assert.equal(tipFamilyFromService(""), null);
});

test("the installer receives the whole tip, a custom amount, or nothing", () => {
  assert.equal(installerTipAmount("preset", "protective"), 150);
  assert.equal(installerTipShare(installerTipAmount("preset", "smart")), 250);
  assert.equal(installerTipAmount("custom", "sun_decorative", 75.5), 75.5);
  assert.equal(installerTipAmount("custom", "sun_decorative", -10), 0);
  assert.equal(installerTipAmount("none", "smart"), 0);
});
