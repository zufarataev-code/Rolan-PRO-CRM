import assert from "node:assert/strict";
import test from "node:test";

import { detectLeadSource, resolveLeadSource, sourceChipLabel, sourceReport, sourceTagByCode } from "./source-tag";

test("click ids and utm pick Google Ads or Meta before the channel", () => {
  assert.equal(detectLeadSource({ gclid: "abc", channel: "website" }).code, "google_ads");
  assert.equal(detectLeadSource({ gbraid: "b", utmMedium: "cpc", utmSource: "google" }).code, "google_ads");
  assert.equal(detectLeadSource({ fbclid: "f", channel: "website" }).code, "meta");
  assert.equal(detectLeadSource({ utmSource: "instagram" }).detail, "IG");
  assert.equal(detectLeadSource({ utmSource: "facebook" }).detail, "FB");
});

test("a Google lead form is not the same chip as paid search", () => {
  assert.equal(detectLeadSource({ googleLeadForm: true, gclid: "x" }).code, "google_lead_form");
  assert.equal(detectLeadSource({ utmMedium: "lsa" }).code, "google_lead_form");
});

test("channel, referrer, referral and organic each have their own chip", () => {
  assert.equal(detectLeadSource({ channel: "callrail", callrailSource: "Google Organic" }).code, "call");
  assert.equal(detectLeadSource({ channel: "whatsapp" }).code, "whatsapp");
  assert.equal(detectLeadSource({ channel: "telegram" }).code, "telegram");
  assert.equal(detectLeadSource({ channel: "email" }).code, "email");
  assert.equal(detectLeadSource({ channel: "website" }).code, "website");
  assert.equal(detectLeadSource({ referrer: "https://www.yelp.com/biz/x" }).code, "yelp");
  assert.equal(detectLeadSource({ referralCode: "PARTNER1" }).code, "referral");
  assert.equal(detectLeadSource({ referrer: "https://www.google.com/maps/place/x" }).code, "organic");
  assert.equal(detectLeadSource({}).code, "unknown");
});

test("the AI stub runs only when the toggle is on and the rules found nothing", () => {
  const evidence = { channel: "website", message: "I saw you on Instagram" };
  assert.equal(detectLeadSource({ channel: "website" }).code, "website");
  assert.equal(resolveLeadSource({ message: "I saw you on Instagram" }, false).code, "unknown");
  const guessed = resolveLeadSource({ message: "I saw you on Instagram" }, true);
  assert.equal(guessed.code, "meta");
  assert.equal(guessed.method, "ai");
  assert.equal(sourceChipLabel(guessed), "Meta · IG · ИИ");
  assert.equal(resolveLeadSource(evidence, true).code, "website");
});

test("a manager can only pick a known source", () => {
  assert.equal(sourceTagByCode("yelp")?.method, "manual");
  assert.equal(sourceTagByCode("nope"), null);
});

test("the report counts leads and conversions inside 7, 30 and 90 days", () => {
  const now = Date.parse("2026-12-15T00:00:00Z");
  const report = sourceReport([
    { code: "website", createdAt: "2026-12-14T00:00:00Z", converted: true },
    { code: "call", createdAt: "2026-12-01T00:00:00Z", converted: false },
    { code: "yelp", createdAt: "2026-08-01T00:00:00Z", converted: true },
  ], now);
  assert.equal(report[7].find((row) => row.code === "website")?.conversions, 1);
  assert.equal(report[30].find((row) => row.code === "call")?.leads, 1);
  assert.equal(report[7].some((row) => row.code === "call"), false);
  assert.equal(report[90].some((row) => row.code === "yelp"), false);
});
