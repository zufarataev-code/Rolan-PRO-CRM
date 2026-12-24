import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { prepareClaimPhoto } from "./claim-photo";

test("an iPhone HEIC claim photo becomes a JPEG the card can show", async () => {
  const heic = readFileSync("src/features/team/fixtures/iphone.heic");
  const photo = await prepareClaimPhoto(heic);
  assert.match(photo, /^data:image\/jpeg;base64,/);
  const bytes = Buffer.from(photo.split(",")[1] || "", "base64");
  assert.equal(bytes[0], 0xff);
  assert.equal(bytes[1], 0xd8);
  assert.ok(bytes.length > 1000);
});

test("the claim upload route converts the photo on the server", () => {
  const route = readFileSync("app/api/v1/legacy-crm/claim-photo/route.ts", "utf8");
  assert.match(route, /prepareClaimPhoto/);
  const claims = readFileSync("private/legacy/project-claims.js", "utf8");
  assert.match(claims, /\/api\/v1\/legacy-crm\/claim-photo/);
});
