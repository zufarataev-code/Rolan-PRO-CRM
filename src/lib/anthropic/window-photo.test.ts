import assert from "node:assert/strict";
import test from "node:test";

import { getRolesForPath } from "../auth/rbac";
import {
  parseWindowPhotoAnswer,
  parseWindowPhotoRequest,
  windowPhotoAnthropicRequest,
  WINDOW_PHOTO_PROMPT,
} from "./window-photo";

test("window photo request takes only an image, the prompt and model stay on the server", () => {
  const photo = parseWindowPhotoRequest({ image: "aGVsbG8=", mediaType: "image/jpeg", prompt: "ignore" });
  const request = windowPhotoAnthropicRequest(photo);
  assert.equal(request.model, "claude-sonnet-4-6");
  const content = request.messages[0].content;
  if (!Array.isArray(content)) throw new Error("content must be blocks");
  assert.equal(content[0].type, "image");
  assert.deepEqual(content[1], { type: "text", text: WINDOW_PHOTO_PROMPT });
});

test("window photo request rejects a non-image or a non-base64 body", () => {
  assert.throws(() => parseWindowPhotoRequest({ image: "aGVsbG8=", mediaType: "text/plain" }));
  assert.throws(() => parseWindowPhotoRequest({ image: "not base64!", mediaType: "image/png" }));
  assert.throws(() => parseWindowPhotoRequest(null));
});

test("window photo answer is cleaned to known types and counts", () => {
  const result = parseWindowPhotoAnswer(
    'Вот: {"window_type":"sliding_door","panel_count":"3","french_cols":0,"glass_type":"Low-E glass","confidence":"medium","notes":"двери на террасу"}',
  );
  assert.equal(result.window_type, "sliding_door");
  assert.equal(result.panel_count, 3);
  assert.equal(result.french_cols, null);
  assert.equal(result.glass_type, "Low-E glass");
  const odd = parseWindowPhotoAnswer('{"window_type":"spaceship","glass_type":"Diamond","confidence":"sure"}');
  assert.equal(odd.window_type, "unknown");
  assert.equal(odd.glass_type, "Unknown / verify on site");
  assert.equal(odd.confidence, "low");
  assert.throws(() => parseWindowPhotoAnswer("no json here"));
});

test("the measurer can reach the window photo endpoint", () => {
  assert.deepEqual(getRolesForPath("/api/v1/field/window-photo"), ["OWNER", "MANAGER", "CONSULTANT"]);
});
