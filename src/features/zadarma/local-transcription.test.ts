import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, writeFile, mkdir, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import {
  averageSpeedRatio,
  clearLocalTranscriptionResult,
  enqueueLocalTranscription,
  estimateWaitSeconds,
  isNightHour,
  jobStem,
  readLocalTranscriptionJob,
  waitsForNight,
} from "./local-transcription";

test("job file names are safe for any Zadarma call id", () => {
  assert.equal(jobStem("in_1733:abc/../x"), "in_1733_abc_.._x");
  assert.equal(jobStem("1733.12345"), "1733.12345");
});

test("night window wraps midnight and long calls wait for it", () => {
  assert.equal(isNightHour(23, "22-7"), true);
  assert.equal(isNightHour(6, "22-7"), true);
  assert.equal(isNightHour(7, "22-7"), false);
  // 21:00 UTC = 13:00 in Los Angeles in December.
  const afternoon = new Date("2026-12-07T21:00:00Z");
  const night = new Date("2026-12-08T07:00:00Z");
  const previous = process.env.CALL_TRANSCRIBE_DAYTIME;
  delete process.env.CALL_TRANSCRIBE_DAYTIME;
  try {
    assert.equal(waitsForNight(120, afternoon, 600, "22-7"), true, "the work day leaves every recording for night");
    assert.equal(waitsForNight(900, afternoon, 600, "22-7"), true);
    assert.equal(waitsForNight(120, night, 600, "22-7"), false);
    process.env.CALL_TRANSCRIBE_DAYTIME = "on";
    assert.equal(waitsForNight(120, afternoon, 600, "22-7"), false);
    assert.equal(waitsForNight(900, afternoon, 600, "22-7"), true);
    assert.equal(waitsForNight(900, night, 600, "22-7"), false);
  } finally {
    if (previous === undefined) delete process.env.CALL_TRANSCRIBE_DAYTIME;
    else process.env.CALL_TRANSCRIBE_DAYTIME = previous;
  }
});

test("wait estimate uses the measured server speed", () => {
  assert.equal(averageSpeedRatio([0.5, 0.7, "x", -1]), 0.6);
  assert.equal(averageSpeedRatio([]), null);
  assert.equal(estimateWaitSeconds(120, 0, 0.5), 150);
  assert.equal(estimateWaitSeconds(120, 60, 0.5), 180);
});

test("queue hand-off: enqueue, queued position, done result, cleanup", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "spool-"));
  await enqueueLocalTranscription("first", { buffer: new Uint8Array([1, 2, 3]).buffer, type: "audio/mpeg" }, 90, dir);
  await utimes(path.join(dir, "inbox", "first.json"), new Date(Date.now() - 5000), new Date(Date.now() - 5000));
  await enqueueLocalTranscription("call:2", { buffer: new Uint8Array([1]).buffer, type: "audio/wav" }, 30, dir);

  const files = (await readdir(path.join(dir, "inbox"))).sort();
  assert.deepEqual(files, ["call_2.json", "call_2.wav", "first.json", "first.mp3"]);
  const meta = JSON.parse(await readFile(path.join(dir, "inbox", "call_2.json"), "utf8"));
  assert.equal(meta.pbx_call_id, "call:2");
  assert.equal(meta.audio_file, "call_2.wav");

  const queued = await readLocalTranscriptionJob("call:2", dir);
  assert.equal(queued.state, "queued");
  assert.equal(queued.state === "queued" && queued.ahead, 90);

  await mkdir(path.join(dir, "done"), { recursive: true });
  await writeFile(path.join(dir, "done", "first.json"), JSON.stringify({ transcript: "[00:00] Hello", language: "en", audio_seconds: 90, elapsed_seconds: 45 }));
  const done = await readLocalTranscriptionJob("first", dir);
  assert.equal(done.state, "done");
  assert.equal(done.state === "done" && done.transcript, "[00:00] Hello");

  await clearLocalTranscriptionResult("first", dir);
  assert.equal((await readLocalTranscriptionJob("missing", dir)).state, "none");
  assert.deepEqual(await readdir(path.join(dir, "done")), []);
});

test("failed jobs report the worker's Russian error", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "spool-"));
  await mkdir(path.join(dir, "failed"), { recursive: true });
  await writeFile(path.join(dir, "failed", "x1.json"), JSON.stringify({ error: "В записи не нашлось речи." }));
  assert.deepEqual(await readLocalTranscriptionJob("x1", dir), { state: "failed", error: "В записи не нашлось речи." });
});
