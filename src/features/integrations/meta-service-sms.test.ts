import assert from "node:assert/strict";
import test from "node:test";
import { metaServiceCheckbox, metaServiceSmsEvidence, META_SERVICE_SMS_TEXT, META_SERVICE_SMS_VERSION } from "./meta-service-sms";

test("only a configured form and its unique, explicitly checked native disclaimer grant service SMS", t => {
  const key = "quote_service_sms", version = META_SERVICE_SMS_VERSION, phone = "+12025550107";
  const at = new Date("2026-12-10T19:00:00Z");
  const previous = process.env.META_LEAD_ADS_SERVICE_SMS_FORMS;
  t.after(() => { if (previous === undefined) delete process.env.META_LEAD_ADS_SERVICE_SMS_FORMS; else process.env.META_LEAD_ADS_SERVICE_SMS_FORMS = previous; });
  const response = { checkbox_key: key, is_checked: "1" };
  for (const config of ["", "garbled", "null", "[]", JSON.stringify({ "200": { key, version, checked: "yes" } })]) {
    process.env.META_LEAD_ADS_SERVICE_SMS_FORMS = config;
    assert.equal(metaServiceCheckbox("200"), null);
  }
  process.env.META_LEAD_ADS_SERVICE_SMS_FORMS = JSON.stringify({ "200": { key, version, checked: "1" } });
  const checkbox = metaServiceCheckbox("200");
  assert.deepEqual(metaServiceSmsEvidence(checkbox, [response], phone, at), {
    granted: true, checkbox_key: key, version, submitted_at: at.toISOString(), phone, text: META_SERVICE_SMS_TEXT,
  });
  for (const data of [undefined, null, {}, [], [null], [response, response], [response, { other: true }],
    [{ checkbox_key: "marketing", is_checked: "1" }], ...[0, 1, "0", "yes", false, true, "true", "false", null, {}].map(value => [{ checkbox_key: key, is_checked: value }])]) {
    assert.equal(metaServiceSmsEvidence(checkbox, data, phone, at).granted, false);
  }
  assert.equal(metaServiceSmsEvidence(metaServiceCheckbox("201"), [response], phone, at).granted, false);
  assert.equal(metaServiceSmsEvidence(checkbox, [response], null, at).granted, false);
});
