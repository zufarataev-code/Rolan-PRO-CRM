import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Owner, 2026-12-17: «я сегодня не мог загрузить фотографии с объекта».
const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

test("no photo upload in the CRM refuses a phone photo for being over 2 MB", () => {
  assert.doesNotMatch(legacy, /\.size > 2 \* 1024 \* 1024/);
  assert.doesNotMatch(legacy, /photoSize: 'Не более 2 МБ'/);
});

test("the upload asks the server about storage at the moment of the upload, not from a flag read once", () => {
  assert.doesNotMatch(legacy, /const useStorage = __crmStorageEnabled === true/);
  const window = legacy.slice(legacy.indexOf("async function managerUploadQueuedPhoto("), legacy.indexOf("function addOrderPhoto("));
  const order = legacy.slice(legacy.indexOf("function addOrderPhoto("), legacy.indexOf("function setPhotoCategory("));
  assert.match(window, /await crmStorageReady\(\)/);
  assert.match(window, /crmPhotoToJpegFile\(item\.file, 1600/);
  assert.match(order, /await crmStorageReady\(\)/);
  assert.match(order, /crmPhotoEntriesWithoutStorage\(inp\.files/);
});

test("without storage a photo is shrunk on the phone, and the window-type photo is always shrunk", () => {
  assert.match(legacy, /async function crmShrinkPhoto\(file, maxSide = 2048, quality = 0\.82\)/);
  assert.match(legacy, /crmShrinkPhoto\(file, 1600, 0\.8\)/);
  const studio = legacy.slice(legacy.indexOf("function measureUploadWindowPhoto("), legacy.indexOf("async function measureAnalyzePhotoAI("));
  assert.match(studio, /await crmShrinkPhoto\(file\)/);
});

test("a photo with no browser type (iPhone HEIC) is typed from its name before the upload link is asked", () => {
  assert.match(legacy, /heic: 'image\/heic'/);
  const upload = legacy.slice(legacy.indexOf("async function crmUploadMedia("), legacy.indexOf("async function crmAddMediaFiles("));
  assert.match(upload, /const type = crmFileType\(file\);/);
});
