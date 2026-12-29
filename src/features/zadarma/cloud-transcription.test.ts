import assert from "node:assert/strict";
import test from "node:test";

import {
  OPENAI_AUDIO_LIMIT_BYTES,
  ownerTranscriptionChoice,
  resetCloudTranscriptionForTests,
  resolveCallTranscriptionProvider,
  splitAudioForOpenAI,
  transcribeRecordingUrl,
} from "./cloud-transcription";

test("cloud is the default when the OpenAI key is present, and the owner can keep local", () => {
  assert.equal(resolveCallTranscriptionProvider({}, "sk-test"), "cloud");
  assert.equal(resolveCallTranscriptionProvider({}, ""), "local");
  assert.equal(resolveCallTranscriptionProvider({ settings: { callTranscription: { provider: "local" } } }, "sk-test"), "local");
  assert.equal(resolveCallTranscriptionProvider({ settings: { callTranscription: { provider: "cloud" } } }, ""), "local");
  assert.deepEqual(ownerTranscriptionChoice({ settings: { callTranscription: { language: "ru" } } }), { provider: null, language: "ru" });
});

test("audio over the OpenAI limit is split and a short file stays one piece", () => {
  const small = Buffer.alloc(1000, 1);
  assert.equal(splitAudioForOpenAI(small).length, 1);
  const big = Buffer.alloc(OPENAI_AUDIO_LIMIT_BYTES + 10, 2);
  const chunks = splitAudioForOpenAI(big);
  assert.equal(chunks.length, 2);
  assert.equal(chunks[0].byteLength, OPENAI_AUDIO_LIMIT_BYTES);
  assert.equal(chunks[1].byteLength, 10);
});

test("a second request for the same call waits for the first transcript", async (t) => {
  resetCloudTranscriptionForTests();
  const previous = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "sk-test";
  t.after(() => {
    if (previous === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previous;
    resetCloudTranscriptionForTests();
  });
  let downloads = 0;
  let uploads = 0;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (String(url).includes("openai.com")) {
      uploads += 1;
      return new Response("hello", { status: 200 });
    }
    downloads += 1;
    return new Response(Buffer.alloc(2000, 3), { status: 200, headers: { "content-type": "audio/mpeg" } });
  });
  const [first, second] = await Promise.all([
    transcribeRecordingUrl("call-1", "https://example.test/a.mp3"),
    transcribeRecordingUrl("call-1", "https://example.test/a.mp3"),
  ]);
  assert.equal(first, "hello");
  assert.equal(second, "hello");
  assert.equal(downloads, 1);
  assert.equal(uploads, 1);
});

test("cloud transcription retries a temporary OpenAI failure and never logs the key", async (t) => {
  resetCloudTranscriptionForTests();
  const previous = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "sk-secret-value";
  t.after(() => {
    if (previous === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previous;
    resetCloudTranscriptionForTests();
  });
  let uploads = 0;
  const logged: string[] = [];
  t.mock.method(console, "warn", (...args: unknown[]) => { logged.push(args.map(String).join(" ")); });
  t.mock.method(console, "error", (...args: unknown[]) => { logged.push(args.map(String).join(" ")); });
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (String(url).includes("openai.com")) {
      uploads += 1;
      if (uploads === 1) return new Response("no", { status: 429 });
      return new Response("retry-ok", { status: 200 });
    }
    return new Response(Buffer.alloc(2000, 4), { status: 200, headers: { "content-type": "audio/mpeg" } });
  });
  assert.equal(await transcribeRecordingUrl("call-2", "https://example.test/b.mp3", "en"), "retry-ok");
  assert.equal(uploads, 2);
  assert.equal(logged.some((line) => line.includes("sk-secret-value") || line.includes("retry-ok")), false);
});
