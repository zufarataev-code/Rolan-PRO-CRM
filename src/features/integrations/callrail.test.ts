import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { CallrailError, callrailPayloadTypes, normalizeCallrailCall, normalizeCallrailCallback, verifyCallrailSignature } from "./callrail-core";

const call = { id: 123, company_id: 456, direction: "inbound", start_time: "2026-11-01T10:00:00-08:00", duration: "63", answered: true, customer_phone_number: "(202) 555-0123", source_name: "Google Ads" };
test("CallRail rejection diagnostics expose only fixed field types, never caller values", () => {
  assert.deepEqual(callrailPayloadTypes({ ...call, answered: null, note: "private note", signature: "private key" }), {
    id: "number", call_id: "undefined", resource_id: "undefined", start_time: "string", duration: "string", answered: "null", direction: "string", call_type: "undefined", state: "undefined",
  });
  for (const input of [null, "private body", [call]]) assert.deepEqual(callrailPayloadTypes(input), {
    id: "undefined", call_id: "undefined", resource_id: "undefined", start_time: "undefined", duration: "undefined", answered: "undefined", direction: "undefined", call_type: "undefined", state: "undefined",
  });
});
test("CallRail verifies the exact raw body and rejects missing, malformed or altered signatures", () => {
  const raw = JSON.stringify(call), key = "offline-fixture-key";
  const signature = createHmac("sha1", key).update(raw).digest("base64");
  assert.equal(verifyCallrailSignature(raw, signature, key), true);
  for (const value of [null, "", "bad", signature.toLowerCase(), signature + "="]) assert.equal(verifyCallrailSignature(raw, value, key), false);
  assert.equal(verifyCallrailSignature(raw + " ", signature, key), false);
  assert.equal(verifyCallrailSignature(raw, signature, "other-key"), false);
});
test("only the configured company's inbound completed calls are enquiries", () => {
  assert.equal(normalizeCallrailCall({ ...call, direction: "outbound" }, "456"), null);
  assert.throws(() => normalizeCallrailCall(call, "other"), CallrailError);
  for (const change of [{ id: "" }, { duration: -1 }, { duration: null }, { duration: "" }, { answered: undefined }, { start_time: "tomorrow" }, { start_time: "2099-01-01T00:00:00Z" }]) {
    assert.throws(() => normalizeCallrailCall({ ...call, ...change }, "456"), CallrailError);
  }
  const result = normalizeCallrailCall({ ...call, lead_status: "good_lead", consent: "GRANTED" }, "456")!;
  assert.equal(result.phone, "+12025550123");
  assert.equal(result.attribution.consent?.adUserData, "UNKNOWN");
  assert.equal(normalizeCallrailCall({ ...call, customer_phone_number: "anonymous" }, "456")?.phone, null);
});
test("missed and provider-spam calls remain enquiries for manager review without granting consent", () => {
  for (const spam of [true, "true", false]) {
    const result = normalizeCallrailCall({ ...call, answered: false, duration: 0, spam }, "456")!;
    assert.ok(result);
    assert.equal(result.answered, false);
    assert.equal(result.duration, 0);
    assert.equal(result.spam, spam !== false);
    assert.equal(result.attribution.consent?.adUserData, "UNKNOWN");
  }
});
test("completed missed calls preserve CallRail's unknown answered status", () => {
  const input = { ...call, state: "completed", answered: null, duration: 64 };
  const result = normalizeCallrailCall(input, "456")!;
  assert.equal(result.answered, null);
  assert.equal(result.call_type, "unknown");
  assert.equal(result.duration, 64);
  assert.equal(result.attribution.consent?.adUserData, "UNKNOWN");
  assert.equal(normalizeCallrailCall({ ...input, call_type: "missed" }, "456")?.call_type, "missed");
  for (const change of [{ duration: null }, { duration: undefined }, { answered: undefined }, { answered: "false" }]) {
    assert.throws(() => normalizeCallrailCall({ ...input, ...change }, "456"), CallrailError);
  }
});
test("CallRail webhook identifiers retain stable receipts without requiring an API id field", () => {
  for (const field of ["call_id", "resource_id"]) {
    const result = normalizeCallrailCall({ ...call, id: undefined, [field]: "CAL-offline-fixture" }, "456")!;
    assert.equal(result.call_id, "CAL-offline-fixture");
    assert.equal(result.call_key, "456:CAL-offline-fixture");
    assert.equal(normalizeCallrailCall({ ...call, [field]: "CAL-other" }, "456")?.call_key, "456:123");
    assert.throws(() => normalizeCallrailCall({ ...call, id: undefined, [field]: "invalid/id" }, "456"), CallrailError);
  }
  assert.equal(normalizeCallrailCall({ ...call, id: undefined, call_id: "CAL-primary", resource_id: "CAL-secondary" }, "456")?.call_id, "CAL-primary");
  assert.throws(() => normalizeCallrailCall({ ...call, id: "invalid/id", call_id: "CAL-valid" }, "456"), CallrailError);
});
test("campaign attribution is joined to the actual click, never an unrelated first touch", () => {
  const first = { landing: "https://rolan-pro.com/?gclid=first&campaign_id=11&utm_source=google", event_date: "2026-10-20T10:00:00Z" };
  const last = { landing: "https://rolan-pro.com/?gclid=last&campaign_id=22&utm_source=google", event_date: "2026-10-30T10:00:00Z" };
  const result = normalizeCallrailCall({ ...call, gclid: "last", milestones: { first_touch: first, last_touch: last } }, "456")!;
  assert.equal(result.attribution.googleAdsCampaignId, "22");
  assert.equal(result.attribution.gclid, "last");
  assert.equal(result.attribution.capturedAt?.toISOString(), new Date(last.event_date).toISOString());
  const unmatched = normalizeCallrailCall({ ...call, gclid: "other", milestones: { first_touch: first } }, "456")!;
  assert.equal(unmatched.attribution.gclid, "other");
  assert.equal(unmatched.attribution.googleAdsCampaignId, undefined);
  assert.equal(unmatched.attribution.landingPage, undefined);
  const topLevel = normalizeCallrailCall({ ...call, gclid: "last", landing_page_url: last.landing }, "456")!;
  assert.equal(topLevel.attribution.googleAdsCampaignId, "22");
  assert.equal(topLevel.attribution.sessionAttributes?.source_channel, "PHONE");
});
test("inbound metadata reports only provider-sent direction, first-call, voicemail and tracker values", () => {
  const sent = normalizeCallrailCall({ ...call, first_call: true, voicemail: false, tracker_id: "TRK-1" }, "456")!;
  assert.deepEqual([sent.direction, sent.first_call, sent.voicemail, sent.tracker_id], ["inbound", true, false, "TRK-1"]);
  const absent = normalizeCallrailCall(call, "456")!;
  assert.deepEqual([absent.direction, absent.first_call, absent.voicemail, absent.tracker_id], ["inbound", null, null, ""]);
  const malformed = normalizeCallrailCall({ ...call, first_call: "true", voicemail: 1, tracker_id: "bad/id" }, "456")!;
  assert.deepEqual([malformed.first_call, malformed.voicemail, malformed.tracker_id], [null, null, ""]);
  assert.equal(normalizeCallrailCall({ ...call, tracker_id: 789 }, "456")?.tracker_id, "789");
});

const callback = { ...call, direction: "outbound", call_type: "outbound", voicemail: false, customer_name: "Private Person", tracking_phone_number: "+12025550999", caller_phone_number: "+12025550888", gclid: "private-click", source_name: "Google Ads", campaign: "private campaign", recording: "https://example.invalid/r.mp3", note: "private note" };
test("outbound post-call callbacks return exactly the minimal metadata and no PII or marketing data", () => {
  const result = normalizeCallrailCallback(callback, "456")!;
  assert.deepEqual(result, { call_key: "456:123", call_id: "123", company_id: "456", started_at: "2026-11-01T18:00:00.000Z", duration: 63, answered: true, phone: "+12025550123", voicemail: false, spam: false, direction: "outbound" });
  assert.doesNotMatch(JSON.stringify(result), /Private|private|2025550999|2025550888|example\.invalid|Google Ads/);
  assert.equal(normalizeCallrailCallback({ ...callback, answered: null, spam: "true", voicemail: true }, "456")?.answered, null);
  assert.equal(normalizeCallrailCallback({ ...callback, spam: "true", voicemail: true }, "456")?.spam, true);
  assert.equal(normalizeCallrailCallback({ ...callback, voicemail: true }, "456")?.voicemail, true);
});
test("only exact outbound direction and call type are callbacks; inbound handling never accepts them", () => {
  for (const change of [{ direction: "inbound" }, { direction: "Outbound" }, { direction: undefined }, { call_type: "inbound" }, { call_type: "missed" }, { call_type: "Outbound" }, { call_type: undefined }, { call_type: null }]) {
    assert.equal(normalizeCallrailCallback({ ...callback, ...change }, "456"), null);
  }
  assert.equal(normalizeCallrailCallback(call, "456"), null);
  assert.equal(normalizeCallrailCall(callback, "456"), null);
  for (const input of [null, "private body", [callback]]) assert.throws(() => normalizeCallrailCallback(input, "456"), CallrailError);
});
test("callback company is validated before direction and the signed completion fields stay strict", () => {
  for (const change of [{}, { direction: "inbound" }, { call_type: undefined }, { company_id: undefined }]) {
    assert.throws(() => normalizeCallrailCallback({ ...callback, ...change }, "other"), CallrailError);
  }
  assert.throws(() => normalizeCallrailCallback(callback, ""), CallrailError);
  for (const change of [{ id: "" }, { id: "invalid/id" }, { duration: -1 }, { duration: null }, { duration: "" }, { duration: 1.5 }, { answered: undefined }, { answered: "false" }, { start_time: undefined }, { start_time: "tomorrow" }, { start_time: "2099-01-01T00:00:00Z" }]) {
    assert.throws(() => normalizeCallrailCallback({ ...callback, ...change }, "456"), CallrailError);
  }
  assert.equal(normalizeCallrailCallback({ ...callback, id: undefined, call_id: "CAL-offline-fixture" }, "456")?.call_key, "456:CAL-offline-fixture");
});
test("unfinished callback states are rejected while completed or unreported states pass", () => {
  for (const state of ["in_progress", "ringing", "", null, "Completed"]) assert.throws(() => normalizeCallrailCallback({ ...callback, state }, "456"), CallrailError);
  assert.ok(normalizeCallrailCallback({ ...callback, state: "completed" }, "456"));
  assert.ok(normalizeCallrailCallback(callback, "456"));
});
test("callback phone comes only from customer_phone_number and is null when withheld or malformed", () => {
  for (const customer_phone_number of ["anonymous", "Unknown <script>", "", undefined, null, 2025550123]) {
    assert.equal(normalizeCallrailCallback({ ...callback, customer_phone_number }, "456")?.phone, null);
  }
  assert.equal(normalizeCallrailCallback({ ...callback, customer_phone_number: "+1 (202) 555-0123" }, "456")?.phone, "+12025550123");
});
test("callback voicemail is a real boolean or null, never inferred", () => {
  for (const [voicemail, expected] of [[true, true], [false, false], ["true", null], [1, null], [undefined, null], [null, null]] as const) {
    assert.equal(normalizeCallrailCallback({ ...callback, voicemail, duration: 0, answered: false }, "456")?.voicemail, expected);
  }
});

test("call history remains visible and escaped on a handled project, only for office roles", () => {
  const source = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  const start = source.indexOf("function websiteLeadUpdatesHtml(");
  const body = source.slice(start, source.indexOf("\n}", start) + 2);
  for (const role of ["owner", "manager", "installer"]) {
    const context: any = vm.createContext({ currentUser: () => ({ role }), canonicalLeads: [{ lead_id: "lead", callrail_calls: [{ message: "Google Ads <img onerror=x>" }] }], academyEsc: (v: string) => v.replace(/</g, "&lt;").replace(/>/g, "&gt;") });
    vm.runInContext(body, context);
    const html = context.websiteLeadUpdatesHtml("lead");
    if (role === "installer") assert.equal(html, "");
    else { assert.match(html, /data-callrail-calls/); assert.match(html, /&lt;img/); assert.doesNotMatch(html, /<img/); }
  }
});

test("recent calls remain in the office inbox after an enquiry is handled or dismissed", () => {
  const source = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  const start = source.indexOf("function callrailRecentCallsHtml(");
  const body = source.slice(start, source.indexOf("\n}", start) + 2);
  const context: any = vm.createContext({ currentUser: () => ({ role: "manager" }), canonicalLeads: [{ name: "Handled <caller>", phone: null, pipeline_status: { status_code: "CONTACTED" }, callrail_calls: [{ occurred_at: "2026-11-01", message: "missed · Google Ads" }] }], academyEsc: (v: string) => v.replace(/</g, "&lt;").replace(/>/g, "&gt;") });
  vm.runInContext(body, context);
  assert.match(context.callrailRecentCallsHtml(), /data-callrail-recent/);
  assert.match(context.callrailRecentCallsHtml(), /missed · Google Ads/);
  assert.match(context.callrailRecentCallsHtml(), /&lt;caller&gt;/);
});

test("CallRail E2E cleanup cannot write when its database guard or snapshots failed", async () => {
  const { transpileModule, ScriptTarget } = await import("typescript");
  const source = readFileSync("e2e/callrail.e2e.ts", "utf8");
  const start = source.indexOf("after(async () => {");
  const hook = source.slice(start, source.indexOf("\ntest(", start));
  let cleanup: () => Promise<void> = async () => { throw new Error("cleanup hook not registered"); };
  let disconnected = 0;
  const writes: string[] = [];
  const db = new Proxy({ $disconnect: async () => { disconnected++; } }, {
    get(target, entity: string) {
      if (entity === "$disconnect") return target.$disconnect;
      return { deleteMany: async () => { writes.push(entity); throw new Error("unguarded write"); } };
    },
  });
  vm.runInNewContext(transpileModule(hook, { compilerOptions: { target: ScriptTarget.ES2022 } }).outputText,
    { snapshotReady: false, after: (fn: typeof cleanup) => { cleanup = fn; }, db, runtimeDb: db });
  await cleanup();
  assert.deepEqual(writes, []);
  assert.equal(disconnected, 2);
});
