import assert from "node:assert/strict";
import test from "node:test";
import { afterMiss, CALLBACK_WINDOW_MS, missedInquiry } from "./callrail-recovery";
import { callbackMatchKey } from "./callrail-callback";

const inbound = { call_key: "456:call", answered: false, started_at: "2026-12-01T10:00:00Z", duration: 20,
  spam: false, ambiguous_contact: false, call_type: "missed" };

test("only missed inbound calls can anchor recovery, including legacy receipt shapes", () => {
  for (const call_type of ["missed", "abandoned", "voicemail", "unanswered"]) {
    assert.ok(missedInquiry({ ...inbound, call_type, answered: null }));
  }
  for (const edit of [{ spam: true }, { ambiguous_contact: true }, { direction: "outbound" },
    { duration: -1 }, { started_at: "unknown" }, { answered: true, call_type: "answered" },
    { answered: null, call_type: "unknown" }]) assert.equal(missedInquiry({ ...inbound, ...edit }), null);
  assert.ok(missedInquiry({ ...inbound, answered: true, call_type: "answered", voicemail: true }));
});

test("callbacks must follow the inbound end and fall within 30 days", () => {
  const miss = missedInquiry(inbound)!;
  const end = Date.parse("2026-12-01T10:00:20Z");
  assert.equal(afterMiss(miss, end - 1), false);
  assert.equal(afterMiss(miss, end), true);
  assert.equal(afterMiss(miss, end + CALLBACK_WINDOW_MS), true);
  assert.equal(afterMiss(miss, end + CALLBACK_WINDOW_MS + 1), false);
});

test("pending callback match keys isolate the company and do not retain the raw number", () => {
  const phone = "+12025550123";
  const match = callbackMatchKey("123", phone, "offline-secret");
  assert.ok(!match.includes(phone));
  assert.notEqual(match, callbackMatchKey("456", phone, "offline-secret"));
  assert.notEqual(match, callbackMatchKey("123", phone, "different-secret"));
});
