export const META_SERVICE_SMS_VERSION = "meta-service-sms-v1";
export const META_SERVICE_SMS_TEXT = "Text me about my request. I agree to receive automated service texts from Rolan PRO at the number I provided about my quote, appointments, and project updates. Message frequency varies. Message and data rates may apply. Reply STOP to opt out or HELP for help. Consent is not required to submit a quote request or make a purchase.";

type Checkbox = { key: string; checked: "1" | "true" | true };

export function metaServiceCheckbox(formId: string): Checkbox | null {
  try {
    const forms = JSON.parse(process.env.META_LEAD_ADS_SERVICE_SMS_FORMS || "{}");
    if (!forms || typeof forms !== "object" || Array.isArray(forms) || !Object.hasOwn(forms, formId)) return null;
    const entry = forms[formId];
    if (entry?.version !== META_SERVICE_SMS_VERSION || typeof entry.key !== "string" ||
        !entry.key.trim() || entry.key.length > 255 || !["1", "true", true].includes(entry.checked)) return null;
    return { key: entry.key, checked: entry.checked };
  } catch {
    return null;
  }
}

export function metaServiceSmsEvidence(
  checkbox: Checkbox | null, responses: unknown, phone: string | null, submittedAt: Date,
) {
  const evidence = {
    granted: false, checkbox_key: checkbox?.key ?? null, version: checkbox ? META_SERVICE_SMS_VERSION : null,
    submitted_at: submittedAt.toISOString(),
  };
  if (!checkbox || !phone || !Array.isArray(responses)) return evidence;
  // Reject duplicate or malformed entries instead of taking the first truthy value.
  const keys = new Set<string>();
  for (const row of responses) {
    if (!row || typeof row !== "object" || Array.isArray(row) || typeof row.checkbox_key !== "string" ||
        !row.checkbox_key || keys.has(row.checkbox_key) || !["0", "1", "true", "false", true, false].includes(row.is_checked)) return evidence;
    keys.add(row.checkbox_key);
  }
  if (!responses.some(row => row.checkbox_key === checkbox.key && row.is_checked === checkbox.checked)) return evidence;
  return { ...evidence, granted: true, phone, text: META_SERVICE_SMS_TEXT };
}
