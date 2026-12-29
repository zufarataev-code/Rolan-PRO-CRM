import assert from "node:assert/strict";
import test from "node:test";

import {
  ZADARMA_BACKFILL_DAYS,
  backfillWindows,
  catchUpWindow,
  formatZadarmaDate,
  mergeZadarmaPbxStats,
  parseZadarmaDate,
  recentSyncWindow,
  syncedCallUpdate,
  zadarmaOffsetMinutes,
} from "./history-sync-core";

test("reads the account's time zone from Zadarma's clock", () => {
  // 2026-12-28 16:43:00 UTC is 08:43 in Los Angeles.
  const unix = Date.UTC(2026, 11, 28, 16, 43, 0) / 1000;
  assert.equal(zadarmaOffsetMinutes({ unixtime: unix, datetime: "2026-12-28 08:43:00" }), -480);
  assert.equal(zadarmaOffsetMinutes({ unixtime: String(unix), datetime: "2026-12-28 19:43:02" }), 180);
  assert.equal(zadarmaOffsetMinutes({ datetime: "nonsense" }), 0);
});

test("writes and reads statistics dates in the account's time zone", () => {
  const moment = new Date(Date.UTC(2026, 11, 28, 16, 43, 5));
  assert.equal(formatZadarmaDate(moment, -480), "2026-12-28 08:43:05");
  assert.equal(parseZadarmaDate("2026-12-28 08:43:05", -480)?.toISOString(), moment.toISOString());
  assert.equal(parseZadarmaDate("", -480), null);
});

test("reads the last day every cycle and three months back a month at a time", () => {
  const now = new Date(Date.UTC(2026, 11, 28, 17, 0, 0));
  const recent = recentSyncWindow(now);
  const older = backfillWindows(now);
  assert.equal(older[0].to.getTime(), recent.from.getTime());
  assert.equal(older.length, 3);
  for (let i = 1; i < older.length; i += 1) assert.equal(older[i].to.getTime(), older[i - 1].from.getTime());
  assert.equal(older.at(-1)!.from.getTime(), now.getTime() - ZADARMA_BACKFILL_DAYS * 24 * 60 * 60 * 1000);
});

test("a sync gap longer than the recent window is caught up instead of dropped", () => {
  const now = new Date(Date.UTC(2026, 11, 28, 17, 0, 0));
  assert.equal(catchUpWindow(now, new Date(now.getTime() - 2 * 60 * 60 * 1000).toISOString()), null);
  const gap = catchUpWindow(now, new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000).toISOString());
  assert.ok(gap);
  assert.equal(gap!.to.getTime(), recentSyncWindow(now).from.getTime());
  assert.equal(gap!.from.toISOString(), new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000).toISOString());
});

test("one incoming call that rang two employees becomes one call of the one who answered", () => {
  const calls = mergeZadarmaPbxStats([
    { call_id: "1766939000.1", sip: 101, callstart: "2026-12-28 08:43:00", clid: "13233214269", destination: 101, disposition: "no answer", seconds: 0, is_recorded: false, pbx_call_id: "in_abc" },
    { call_id: "1766939000.2", sip: 100, callstart: "2026-12-28 08:43:01", clid: "13233214269", destination: 100, disposition: "answered", seconds: 43, is_recorded: true, pbx_call_id: "in_abc" },
  ], -480);
  assert.equal(calls.length, 1);
  const [call] = calls;
  assert.equal(call.pbx_call_id, "in_abc");
  assert.equal(call.direction, "incoming");
  assert.equal(call.phone_number, "+13233214269");
  assert.equal(call.internal_number, "100");
  assert.equal(call.disposition, "answered");
  assert.equal(call.duration_seconds, 43);
  assert.equal(call.is_recorded, true);
  assert.equal(call.recording_id, "1766939000.2");
  assert.equal(call.started_at.toISOString(), "2026-12-28T16:43:00.000Z");
  assert.equal(call.ended_at.toISOString(), "2026-12-28T16:43:43.000Z");
  assert.equal(call.legs, 2);
});

test("a missed incoming call names no employee, an outgoing call names the caller", () => {
  const calls = mergeZadarmaPbxStats([
    { sip: 100, callstart: "2026-12-28 09:00:00", clid: "+1 (818) 929-4889", destination: 100, disposition: "no answer", seconds: 0, is_recorded: "0", pbx_call_id: "in_missed" },
    { sip: 100, callstart: "2026-12-28 10:00:00", clid: 100, destination: "18184374946", disposition: "answered", seconds: 125, is_recorded: "1", pbx_call_id: "out_x1" },
    { sip: 100, callstart: "2026-12-28 11:00:00", clid: 100, destination: 101, disposition: "answered", seconds: 20, pbx_call_id: "out_internal" },
    { sip: 100, callstart: "2026-12-28 11:00:00", clid: "13230000000", disposition: "answered", seconds: 20, pbx_call_id: "bad id with spaces" },
  ], -480);
  assert.deepEqual(calls.map((call) => call.pbx_call_id), ["in_missed", "out_x1"]);
  assert.equal(calls[0].internal_number, null);
  assert.equal(calls[0].phone_number, "+18189294889");
  assert.equal(calls[0].duration_seconds, 0);
  assert.equal(calls[0].is_recorded, false);
  assert.equal(calls[1].direction, "outgoing");
  assert.equal(calls[1].phone_number, "+18184374946");
  assert.equal(calls[1].internal_number, "100");
  assert.equal(calls[1].is_recorded, true);
});

test("a call saved from a notification only gets what it was missing", () => {
  const [call] = mergeZadarmaPbxStats([
    { call_id: "9.1", sip: 100, callstart: "2026-12-28 08:43:00", clid: "13233214269", destination: 100, disposition: "answered", seconds: 43, is_recorded: true, pbx_call_id: "in_abc" },
  ], -480);
  assert.deepEqual(
    syncedCallUpdate({ internal_number: "100", disposition: "answered", duration_seconds: 43, is_recorded: true, recording_id: "9.1", ended_at: new Date() }, call),
    {},
  );
  const filled = syncedCallUpdate({ internal_number: null, disposition: null, duration_seconds: 0, is_recorded: false, recording_id: null, ended_at: null }, call);
  assert.deepEqual(Object.keys(filled).sort(), ["disposition", "duration_seconds", "ended_at", "internal_number", "is_recorded", "recording_id"]);
});
