import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

test("miles are counted from the Agoura Hills office and a manual distance is kept", () => {
  assert.match(html, /5320 Derry Ave Ste N, Agoura Hills, CA 91301/);
  assert.doesNotMatch(html, /615 Hampshire Road/);
  assert.match(html, /officeAddressChanged/);
  assert.match(stages, /DistanceMatrixService/);
  assert.match(stages, /projectGeodesicMiles/);
  assert.match(stages, /o\.distanceSource === 'manual'/);
  assert.match(stages, /function projectDistanceBackfill/);
  assert.match(html, /projectDistanceBackfill\(\)/);
});
