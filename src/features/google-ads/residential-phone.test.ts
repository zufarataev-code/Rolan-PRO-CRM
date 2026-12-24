import assert from "node:assert/strict";
import test from "node:test";
import { CALLRAIL_ACTION } from "../integrations/callrail-core";
import { evaluatePhone, phoneProof, RESIDENTIAL as R, type PhoneInquiry } from "./residential-phone";

const start = new Date("2026-12-16T12:00:00Z");
const now = new Date(+start + 2 * 86400_000);
const click = "offline-evidence";
const landing = "https://rolan-pro.com/homes/?google_ads_customer_id=" + R.account + "&campaign_id=" + R.campaign;
const proof = phoneProof("synthetic", "fixture:call", "+12025550109");
const point = { acquisition_touchpoint_id: "cp", google_ads_customer_id: R.account, google_ads_campaign_id: R.campaign,
  session_attributes: { source_channel: "PHONE", provider: "callrail", call_id: "call" },
  captured_at: new Date(+start - 60000), landing_page: landing + "&gclid=" + click, gclid: click, gbraid: null, wbraid: null };
const lead: PhoneInquiry = {
  lead_id: "original", external_source: "callrail", external_submission_id: "fixture:call",
  contact_tag: "REACHED", pipeline_status: { status_code: "QUALIFIED" },
  acquisition_touchpoints: [point], consent_snapshots: [{ ad_user_data: "UNKNOWN" }],
};
const original = { action_key: CALLRAIL_ACTION, actor_user_id: null, created_at: start,
  metadata: { call_id: "call", company_id: "fixture", call_key: "fixture:call", tracker_id: R.pool,
    first_call: true, direction: "inbound", spam: false, ambiguous_contact: false, residential_proof: proof,
    started_at: start.toISOString(), duration: 100, call_type: "answered", answered: true } };
const reached = { action_key: "lead.contact_tag_changed", actor_user_id: "rep", created_at: new Date(+start + 3600_000),
  metadata: { contact_tag: "REACHED" } };
const history = [original, reached];

test("one original transaction for an answered inquiry or a sales-confirmed recovery", () => {
  for (const missed of [true, false]) {
    const receipt = { ...original, metadata: { ...original.metadata, answered: !missed, call_type: missed ? "missed" : "answered" } };
    const result = evaluatePhone(lead, [receipt, reached], proof, now);
    assert.deepEqual(result, { ok: true, kind: missed ? "recovered" : "answered", occurredAt: reached.created_at,
      pointId: "cp", transactionId: "crm-phone-original", click: { gclid: click } });
    assert.equal(evaluatePhone(lead, [receipt], proof, now).ok, false);
  }
  assert.equal(evaluatePhone(lead, [original, { ...reached, action_key: "lead.stage_changed" }], proof, now).ok, true);
});

test("hold first-call, pool, identity, timing and correction conflicts", () => {
  for (const edit of [{ first_call: null }, { first_call: false }, { tracker_id: "ad" }, { spam: true },
    { ambiguous_contact: true }, { call_key: "another" }, { direction: "outbound" }, { duration: -5 },
    { residential_proof: null }, { answered: null }]) {
    assert.equal(evaluatePhone(lead, [{ ...original, metadata: { ...original.metadata, ...edit } }, reached], proof, now).ok, false);
  }
  for (const edit of [{ external_source: "website" }, { contact_tag: "WRONG_PHONE" }, { contact_tag: null },
    { pipeline_status: { status_code: "DISQUALIFIED" } }, { pipeline_status: { status_code: "SPAM" } },
    { consent_snapshots: [{ ad_user_data: "DENIED" }] }, { consent_snapshots: [] }, { acquisition_touchpoints: [point, point] }]) {
    assert.equal(evaluatePhone({ ...lead, ...edit }, history, proof, now).ok, false);
  }
  for (const signature of [null, phoneProof("synthetic", "fixture:call", "+12025550110")]) {
    assert.equal(evaluatePhone(lead, history, signature, now).ok, false);
  }
  for (const edit of [{ actor_user_id: null }, { created_at: start }, { created_at: new Date(+start + 31 * 86400_000) }]) {
    assert.equal(evaluatePhone(lead, [original, { ...reached, ...edit }], proof, new Date(+start + 32 * 86400_000)).ok, false);
  }
  const reset = { ...reached, created_at: now, metadata: { contact_tag: null } };
  assert.equal(evaluatePhone(lead, [reset, ...history], proof, now).ok, false);
  assert.equal(evaluatePhone(lead, [...history, original], proof, now).ok, false);
  const repeat = { ...original, metadata: { ...original.metadata, call_key: "fixture:repeat", first_call: false } };
  assert.equal(evaluatePhone(lead, [...history, repeat], proof, now).ok, true);
  repeat.metadata.tracker_id = "dedicated-ad" as typeof R.pool;
  assert.equal(evaluatePhone(lead, [...history, repeat], proof, now).ok, false);
});

test("same click and ad account only, independent of UTM, with one ID on dual-ID visits", () => {
  for (const edit of [{ google_ads_customer_id: null }, { google_ads_campaign_id: "other" },
    { gclid: null }, { gclid: "other-click" }, { landing_page: point.landing_page + "&campaign_id=other" },
    { landing_page: point.landing_page.replace("rolan-pro.com", "rolan-pro.com.example.org") },
    { landing_page: landing + "&gclid={gclid}", gclid: "{gclid}" }, { session_attributes: {} },
    { captured_at: now }, { captured_at: new Date(+now - 91 * 86400_000) }]) {
    assert.equal(evaluatePhone({ ...lead, acquisition_touchpoints: [{ ...point, ...edit }] }, history, proof, now).ok, false);
  }
  for (const name of ["gbraid", "wbraid"]) {
    const braid = { ...point, gclid: null, [name]: "offline-braid", landing_page: landing + "&" + name + "=offline-braid" };
    const single = evaluatePhone({ ...lead, acquisition_touchpoints: [braid] }, history, proof, now);
    assert.deepEqual(single.ok && single.click, { [name]: "offline-braid" });
    const dual = { ...braid, gclid: click, landing_page: braid.landing_page + "&gclid=" + click };
    const result = evaluatePhone({ ...lead, acquisition_touchpoints: [dual] }, history, proof, now);
    assert.deepEqual(result.ok && result.click, { gclid: click });
  }
});
