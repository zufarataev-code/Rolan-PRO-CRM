import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { AUTO_REVIEW_MIN_SECONDS, autoReviewBlocked, autoReviewEnabled, autoReviewSince, pickAutoReviewCalls, exhaustedAutoReviewIds } from "@/features/zadarma/auto-review-core";

const call = (id: string, over: Partial<{ duration_seconds: number; is_recorded: boolean; analyzed_at: string | null }> = {}) => ({
  pbx_call_id: id, duration_seconds: 120, is_recorded: true, analyzed_at: null, ...over,
});

test("only recorded, real conversations without a review are taken, two at a time", () => {
  const picked = pickAutoReviewCalls([
    call("short", { duration_seconds: AUTO_REVIEW_MIN_SECONDS - 1 }),
    call("no_record", { is_recorded: false }),
    call("done", { analyzed_at: "2026-12-19T10:00:00Z" }),
    call("a"), call("b"), call("c"),
  ], new Map());
  assert.deepEqual(picked, ["a", "b"]);
});

test("a call that failed twice is left for the owner's button", () => {
  assert.deepEqual(pickAutoReviewCalls([call("a"), call("b")], new Map([["a", 2], ["b", 1]])), ["b"]);
});

test("the review runs unless switched off, only for the last three days, and pauses when keys are missing", () => {
  assert.equal(autoReviewEnabled({}), true);
  assert.equal(autoReviewEnabled({ ZADARMA_AUTO_REVIEW: "off" }), false);
  assert.equal(autoReviewSince(new Date("2026-12-19T12:00:00Z")).toISOString(), "2026-12-16T12:00:00.000Z");
  assert.equal(autoReviewBlocked("analysis_not_configured"), true);
  assert.equal(autoReviewBlocked("recording_unavailable"), false);
});

test("the server starts the review cycle and it uses the owner's review path, not a second one", () => {
  assert.match(readFileSync("instrumentation.ts", "utf8"), /startAutoCallReviewScheduler\(\);/);
  const cycle = readFileSync("src/features/zadarma/auto-review.ts", "utf8");
  assert.match(cycle, /await analyzeZadarmaCall\(id, \{ tags: normalizeAnalysisTags\(null\) \}\);/);
  assert.match(cycle, /transcription\.provider === "local"/);
  assert.match(cycle, /waitsForNight\(AUTO_REVIEW_MIN_SECONDS, now\)/);
  assert.match(cycle, /transcriberHasHeadroom\(\)/);
});

test("calls given up on are listed so the query can leave them out", () => {
  assert.deepEqual(exhaustedAutoReviewIds(new Map([["a", 2], ["b", 1], ["c", 3]])), ["a", "c"]);
});
