import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";

import {
  createZadarmaApiSignature,
  normalizeZadarmaPhone,
  callMayHaveRecording,
  pickZadarmaRecordingLink,
  validateZadarmaWebhook,
  zadarmaRecordingMark,
} from "./service";

test("normalizes US and international Zadarma phone numbers", () => {
  assert.equal(normalizeZadarmaPhone("(818) 555-1234"), "+18185551234");
  assert.equal(normalizeZadarmaPhone("+44 20 1234 5678"), "+442012345678");
});

test("creates a stable API signature regardless of parameter order", () => {
  const first = createZadarmaApiSignature("/v1/request/callback/", { from: "100", to: "+18185551234", sip: "100" }, "secret");
  const second = createZadarmaApiSignature("/v1/request/callback/", { sip: "100", to: "+18185551234", from: "100" }, "secret");
  assert.equal(first, second);
  assert.equal(first, "YmJhYTBlMGNmMmQxMDU3N2I3Zjc1M2I4MTcyYWNlMmJjMWE4NzExMQ==");
  assert.equal(createZadarmaApiSignature("/v1/pbx/internal/", {}, "secret"), "YjhmMDdiMWEwZWRmNDEzNGExOGQ1OWYzNjNhMzM1ZjU2ZjZlZDg4Nw==");
  assert.equal(createZadarmaApiSignature("/v1/statistics/pbx/", { q: "A B~!*'()" }, "secret"), "NjcxZDkyNjMxNzVkMzQyM2YxZDYyOTRhOTRlMzgzODk1YTUzMDNjYw==");
});

test("validates signed incoming and outgoing webhooks", () => {
  const previous = process.env.ZADARMA_API_SECRET;
  process.env.ZADARMA_API_SECRET = "webhook-secret";
  try {
    const incoming = { event: "NOTIFY_END", caller_id: "18185551234", called_did: "18005550101", call_start: "123" };
    const outgoing = { event: "NOTIFY_OUT_END", internal: "100", destination: "18185551234", call_start: "456" };
    const rawDigest = createHmac("sha1", "webhook-secret").update("10018185551234456").digest("base64");
    assert.equal(validateZadarmaWebhook(incoming, "YzExZDdmYzAwZWQwMDUxNDY2N2ZlOTkyZWVhZjhiODZkZGM4MGQyMg=="), true);
    assert.equal(validateZadarmaWebhook(outgoing, "NjBlMTdhMDA3MTdhNjE2MGNiZTNhMjUyMWY4OTc5ZjU3NTRjMDdhOQ=="), true);
    const recorded = { event: "NOTIFY_RECORD", pbx_call_id: "pbx-123", call_id_with_rec: "rec-456" };
    assert.equal(validateZadarmaWebhook(recorded, "Y2Q2ZDM5ZWNiNTk3YjAwMTQ4ZDlkMTI0ODFjNGY0OWQ2MDhjMmM2NQ=="), true);
    assert.equal(validateZadarmaWebhook(outgoing, rawDigest), false);
    assert.equal(validateZadarmaWebhook({ ...outgoing, destination: "15555555555" }, "NjBlMTdhMDA3MTdhNjE2MGNiZTNhMjUyMWY4OTc5ZjU3NTRjMDdhOQ=="), false);
    assert.equal(validateZadarmaWebhook(incoming, "wrong"), false);
  } finally {
    if (previous === undefined) delete process.env.ZADARMA_API_SECRET;
    else process.env.ZADARMA_API_SECRET = previous;
  }
});

test("keeps the recording id from the end of the call and from the ready notice", () => {
  assert.deepEqual(zadarmaRecordingMark({ event: "NOTIFY_OUT_END", is_recorded: "1", call_id_with_rec: "rec-9" }), { recordingId: "rec-9", recorded: true });
  assert.deepEqual(zadarmaRecordingMark({ event: "NOTIFY_RECORD", call_id_with_rec: "rec-9" }), { recordingId: "rec-9", recorded: true });
  assert.deepEqual(zadarmaRecordingMark({ event: "NOTIFY_END", is_recorded: "0" }), { recordingId: null, recorded: false });
  assert.equal(callMayHaveRecording({ is_recorded: false, disposition: "answered", duration_seconds: 40 }), true);
  assert.equal(callMayHaveRecording({ is_recorded: false, disposition: "no answer", duration_seconds: 0 }), false);
});

test("picks a recording link from Zadarma's single or list response", () => {
  assert.equal(pickZadarmaRecordingLink({ link: "https://api.zadarma.com/rec/1.mp3" })?.url, "https://api.zadarma.com/rec/1.mp3");
  assert.equal(pickZadarmaRecordingLink({ links: ["https://api.zadarma.com/rec/2.mp3"], lifetime_till: "2026-12-07 10:00:00" })?.url, "https://api.zadarma.com/rec/2.mp3");
  assert.equal(pickZadarmaRecordingLink({ link: "http://insecure.example/rec.mp3" }), null);
  assert.equal(pickZadarmaRecordingLink({ status: "success" }), null);
});
