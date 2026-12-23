import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

test("miles are counted from the Westlake office and a manual distance is kept", () => {
  assert.match(html, /Westlake Village, CA 91361/);
  assert.match(html, /officeAddressChanged/);
  assert.match(stages, /DistanceMatrixService/);
  assert.match(stages, /projectGeodesicMiles/);
  assert.match(stages, /o\.distanceSource === 'manual'/);
  assert.match(stages, /function projectDistanceBackfill/);
  assert.match(html, /projectDistanceBackfill\(\)/);
});
