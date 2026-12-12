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

test("the full key from the optional quote-form draft round-trips exactly in a test-only mapping", () => {
  const formId = "1422311590973899";
  const key = "text_me_about_my_request._i_agree_to_receive_automated_service_texts_from_rolan_pro_at_the_number_i_provided_about_my_quote,_appointments,_and_project_updates._message_frequency_varies._message_and_data_rates_may_apply._reply_stop_to_opt_out_or_help_for_help._consent_is_not_required_to_submit_a_quote_request_or_make_a_purchase.";
  assert.equal(key.length, 329);
  assert.equal(metaServiceCheckbox(APPROVED_META_SERVICE_SMS_FORMS, formId), null);
  // This synthetic affirmative value is not evidence of the live lead's representation.
  const policy = { key, version: META_SERVICE_SMS_VERSION, checked: "1" } as const;
  const checkbox = metaServiceCheckbox({ [formId]: policy }, formId);
  const at = new Date("2026-12-11T19:00:00Z");
  const run = (responseKey: string) => metaServiceSmsEvidence(checkbox,
    [{ checkbox_key: responseKey, is_checked: "1" }], "+12025550107", at);
  const grant = run(key);
  assert.equal(grant.granted, true);
  assert.equal(grant.checkbox_key, key);
  assert.equal(run(key.slice(0, 255)).granted, false);
  assert.equal(metaServiceCheckbox({ [formId]: { ...policy, key: "a".repeat(512) } }, formId)?.key.length, 512);
  const tooLong = "a".repeat(513);
  assert.equal(metaServiceCheckbox({ [formId]: { ...policy, key: tooLong } }, formId), null);
  assert.equal(metaServiceSmsEvidence(checkbox, [
    { checkbox_key: key, is_checked: "1" }, { checkbox_key: tooLong, is_checked: "0" },
  ], "+12025550107", at).granted, false);
});


test("a different blank checkbox does not veto an explicit grant; ambiguous approved responses never grant", () => {
  const checkbox = { key: "service_sms", checked: "1" } as const;
  const granted = (...rows: unknown[]) => metaServiceSmsEvidence(checkbox, rows, "+12025550107", new Date(0)).granted;
  const checked = { checkbox_key: checkbox.key, is_checked: "1" };
  const unrelated = { checkbox_key: "different_checkbox", is_checked: "" };
  assert.equal(granted(checked, unrelated), true);
  assert.equal(granted(unrelated, checked), true);
  for (const value of ["", "0", false, undefined, {}, null]) {
    const answer = { checkbox_key: checkbox.key, is_checked: value };
    assert.equal(granted(answer, unrelated), false);
    assert.equal(granted(checked, answer, unrelated), false);
    assert.equal(granted(answer, checked), false);
  }
  assert.equal(granted(checked, { ...checked }), false);
  assert.equal(granted(unrelated), false);
});
