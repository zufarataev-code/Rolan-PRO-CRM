import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import sharp from "sharp";

import { academyPhotoKind, parseByteRange, prepareAcademyPhoto } from "./academy-media";

test("an iPhone HEIC step photo becomes a JPEG", async () => {
  const heic = readFileSync("src/features/legacy-crm/fixtures/iphone.heic");
  assert.equal(academyPhotoKind(heic), "heic");
  const jpeg = await prepareAcademyPhoto(heic);
  const meta = await sharp(jpeg).metadata();
  assert.equal(meta.format, "jpeg");
  assert.ok((meta.width || 0) > 200);
});

test("video byte ranges stay inside the file", () => {
  assert.deepEqual(parseByteRange("bytes=0-99", 1000), { start: 0, end: 99 });
  assert.deepEqual(parseByteRange("bytes=500-", 1000), { start: 500, end: 999 });
  assert.equal(parseByteRange("bytes=2000-3000", 1000), null);
});
