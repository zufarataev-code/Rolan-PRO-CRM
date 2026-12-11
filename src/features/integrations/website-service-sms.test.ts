import assert from "node:assert/strict";
import test from "node:test";
import { parseWebsiteServiceSms, serviceSmsAdExclusion, WEBSITE_SERVICE_SMS_TEXT } from "./website-service-sms";
import { sha256Hex } from "@/features/google-ads/normalization";

const phone = "+18055550100";
const now = Date.parse("2026-12-10T18:00:00.000Z");
const proof = { version: "service-sms-v1", phone, source_path: "/quote/", text: WEBSITE_SERVICE_SMS_TEXT, accepted_at: "2026-12-01T12:00:00.000Z" };

test("a verified server receipt accepts delayed delivery, preserves exact text and binds normalized contact", () => {
  assert.deepEqual(serviceSmsAdExclusion(phone), { google_phone_hash: sha256Hex(phone), meta_phone_hash: sha256Hex(phone.slice(1)) });
  for (const source_path of ["/", "/contact-us/", "/commercial/security/"]) {
    const receipt = parseWebsiteServiceSms({ ...proof, source_path, accepted_at: "2026-12-01T12:00:00+00:00" }, "(805) 555-0100", now);
    assert.deepEqual(receipt, { ...proof, source_path, accepted_at: new Date(proof.accepted_at) });
  }
});

test("no opt-in, informal assertions and malformed or future receipts confer no authority", () => {
  for (const invalid of [undefined, null, false, true, {}, "yes", ...[
    { phone: "8055550100" }, { phone: "+18055550101" }, { version: "service-sms-v2" }, { text: "SMS consent: yes" },
    { accepted_at: "2026-12-10T18:00:00.001Z" }, { accepted_at: "2026-02-31T12:00:00Z" }, { accepted_at: "2026-12-01" },
    { source_path: "https://example.org/" }, { source_path: "//elsewhere/" }, { source_path: "/quote/?token=x" }, { source_path: "/quote/#form" },
  ].map(change => ({ ...proof, ...change }))]) assert.equal(parseWebsiteServiceSms(invalid, phone, now), null);
});
