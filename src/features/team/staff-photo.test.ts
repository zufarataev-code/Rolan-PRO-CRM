import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import sharp from "sharp";

import { prepareStaffPhoto, staffPhotoKind, STAFF_PHOTO_SIZE } from "./staff-photo";

async function portraitSize(dataUrl: string) {
  const bytes = Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
  const meta = await sharp(bytes).metadata();
  return { width: meta.width, height: meta.height, format: meta.format };
}

test("an iPhone HEIC portrait becomes a 200px JPEG", async () => {
  const heic = readFileSync("src/features/team/fixtures/iphone.heic");
  assert.equal(staffPhotoKind(heic), "heic");
  const photo = await prepareStaffPhoto(heic);
  assert.match(photo, /^data:image\/jpeg;base64,/);
  assert.deepEqual(await portraitSize(photo), { width: STAFF_PHOTO_SIZE, height: STAFF_PHOTO_SIZE, format: "jpeg" });
});

test("a phone JPEG larger than 5 MB becomes a 200px JPEG", async () => {
  const raw = Buffer.alloc(3200 * 2400 * 3);
  for (let index = 0; index < raw.length; index += 1) raw[index] = (index * 37) % 256;
  const jpeg = await sharp(raw, { raw: { width: 3200, height: 2400, channels: 3 } }).jpeg({ quality: 100 }).toBuffer();
  assert.ok(jpeg.length > 5 * 1024 * 1024, `fixture is ${jpeg.length} bytes`);
  assert.equal(staffPhotoKind(jpeg), "jpeg");
  const photo = await prepareStaffPhoto(jpeg);
  assert.match(photo, /^data:image\/jpeg;base64,/);
  assert.deepEqual(await portraitSize(photo), { width: STAFF_PHOTO_SIZE, height: STAFF_PHOTO_SIZE, format: "jpeg" });
});

test("the employee photo upload sends the file to the server instead of decoding HEIC in the browser", () => {
  const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  const shell = readFileSync("src/features/crm-shell/shell.tsx", "utf8");
  const route = readFileSync("app/api/v1/legacy-crm/staff-photo/route.ts", "utf8");
  assert.match(legacy, /\/api\/v1\/legacy-crm\/staff-photo/);
  assert.match(legacy, /document\.body\.appendChild\(inp\)/);
  assert.match(shell, /\/api\/v1\/legacy-crm\/staff-photo/);
  assert.match(shell, /document\.body\.appendChild\(input\)/);
  assert.match(route, /requireRequestSession\(request, LEGACY_WORKSPACE_VIEW_ROLES\)/);
  assert.match(route, /prepareStaffPhoto/);
});
