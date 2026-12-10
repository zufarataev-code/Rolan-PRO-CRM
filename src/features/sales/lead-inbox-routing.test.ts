import assert from "node:assert/strict";
import test from "node:test";
import { callbackPreferenceFromNotes, latestCallbackPreference, leadInboxChannel, normalizeCallbackPreference } from "./lead-inbox-routing";

test("explicit Meta form remains Meta; unknown source is not silently treated as hot", () => {
  assert.equal(leadInboxChannel("meta_lead_ads", [{ gclid: "old-touch" }]), "meta");
  assert.equal(leadInboxChannel("facebook_messenger", []), "meta");
  assert.equal(leadInboxChannel("website", [{ utm_source: "google", utm_medium: "organic" }]), "other");
  assert.equal(leadInboxChannel(null, []), "other");
});

test("paid attribution classifies the site leads without borrowing external labels", () => {
  assert.equal(leadInboxChannel("website", [{ google_ads_campaign_id: "1" }]), "google_ads");
  assert.equal(leadInboxChannel("website", [{ utm_source: "GOOGLE", utm_medium: "ppc" }]), "google_ads");
  assert.equal(leadInboxChannel("website_landing", [{ utm_source: "instagram", utm_medium: "paid_social" }]), "meta");
});

test("callback shows the latest explicit request without guessing time or consuming revision timestamps", () => {
  const notes = "Service: Solar\nPreferred callback time: Tomorrow after 3 PT\nPhone: demo";
  assert.equal(callbackPreferenceFromNotes(notes), "Tomorrow after 3 PT");
  assert.equal(callbackPreferenceFromNotes("Please tell me how much; I am free in the afternoon"), "");
  assert.equal(latestCallbackPreference(notes, [
    { revision: 5, kind: "quote_updated", request_message: "Call sometime" },
    { revision: 3, kind: "callback_requested", request_message: "Friday morning" },
    { revision: 4, kind: "callback_requested", request_message: "Friday\nafter 4" },
  ]), "Friday after 4");
  assert.equal(normalizeCallbackPreference("x".repeat(250)).length, 240);
});
