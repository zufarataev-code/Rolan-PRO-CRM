export const META_SERVICE_SMS_VERSION = "meta-service-sms-v1";
export const META_SERVICE_SMS_TEXT = "Text me about my request. I agree to receive automated service texts from Rolan PRO at the number I provided about my quote, appointments, and project updates. Message frequency varies. Message and data rates may apply. Reply STOP to opt out or HELP for help. Consent is not required to submit a quote request or make a purchase.";

type Checkbox = { key: string; checked: "1" | "true" | true };

// Meta can use the full disclaimer text as its key. Keep it intact for matching and audit.
function validCheckboxKey(key: unknown): key is string {
  return typeof key === "string" && key.length <= 512 && key.trim().length > 0;
}

// An intake-approved form is not automatically a service SMS form. Add an entry only after
// verifying the published wording and exact affirmative representation returned by Graph.
export type MetaServiceSmsForms = Readonly<Record<string, Checkbox & { version: typeof META_SERVICE_SMS_VERSION }>>;
export const APPROVED_META_SERVICE_SMS_FORMS: MetaServiceSmsForms = Object.freeze({});

export function metaServiceCheckbox(forms: MetaServiceSmsForms, formId: string): Checkbox | null {
  if (!Object.hasOwn(forms, formId)) return null;
  const entry = forms[formId];
  if (entry.version !== META_SERVICE_SMS_VERSION || !validCheckboxKey(entry.key)) return null;
  return entry;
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
    if (!row || typeof row !== "object" || Array.isArray(row) || !validCheckboxKey(row.checkbox_key) ||
        keys.has(row.checkbox_key) || !["", "0", "1", "true", "false", true, false].includes(row.is_checked)) return evidence;
    keys.add(row.checkbox_key);
  }
  if (!responses.some(row => row.checkbox_key === checkbox.key && row.is_checked === checkbox.checked)) return evidence;
  return { ...evidence, granted: true, phone, text: META_SERVICE_SMS_TEXT };
}
