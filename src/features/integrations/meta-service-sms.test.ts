import assert from "node:assert/strict";
import test from "node:test";
import { APPROVED_META_SERVICE_SMS_FORMS, metaServiceCheckbox, metaServiceSmsEvidence, META_SERVICE_SMS_TEXT, META_SERVICE_SMS_VERSION } from "./meta-service-sms";

test("only a configured form and its unique, explicitly checked native disclaimer grant service SMS", () => {
  const key = "quote_service_sms", version = META_SERVICE_SMS_VERSION, phone = "+12025550107";
  const at = new Date("2026-12-10T19:00:00Z");
  const response = { checkbox_key: key, is_checked: "1" };
  const forms = { "200": { key, version, checked: "1" } } as const;
  assert.equal(metaServiceCheckbox(APPROVED_META_SERVICE_SMS_FORMS, "2548967978927243"), null);
  const checkbox = metaServiceCheckbox(forms, "200");
  assert.deepEqual(metaServiceSmsEvidence(checkbox, [response], phone, at), {
    granted: true, checkbox_key: key, version, submitted_at: at.toISOString(), phone, text: META_SERVICE_SMS_TEXT,
  });
  for (const data of [undefined, null, {}, [], [null], [response, response], [response, { other: true }],
    [{ checkbox_key: "marketing", is_checked: "1" }], ...[0, 1, "0", "yes", false, true, "true", "false", null, {}].map(value => [{ checkbox_key: key, is_checked: value }])]) {
    assert.equal(metaServiceSmsEvidence(checkbox, data, phone, at).granted, false);
  }
  assert.equal(metaServiceSmsEvidence(metaServiceCheckbox(forms, "201"), [response], phone, at).granted, false);
  assert.equal(metaServiceSmsEvidence(checkbox, [response], null, at).granted, false);
});
