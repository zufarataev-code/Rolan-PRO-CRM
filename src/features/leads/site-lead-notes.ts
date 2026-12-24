export const smsConsentDisclosure =
  "Optional SMS updates: I agree to receive customer-care and transactional SMS messages from RolanPRO about my quote, consultation, measurement appointment, installation schedule, project updates, payment balance, and support. Message frequency varies. Message and data rates may apply. Reply STOP to opt out or HELP for help. Consent is not a condition of purchase. I can submit this service request without checking this box.";

/** The line under the button of the embedded site form (`/lead-form`): contact by call and text, no checkbox. */
export const siteFormContactDisclosure =
  "By submitting this form, I agree that RolanPRO may call and text me at the number provided about my request. Message frequency varies. Message and data rates may apply. Reply STOP to opt out. Consent is not a condition of purchase.";

type SiteLeadNotesInput = {
  consentSource: "sms_consent_page" | "website_landing" | "website_form";
  /** «tomorrow at 10:00 AM» — the time the visitor chose for the call. */
  callTime?: string;
  smsConsent: boolean;
  serviceType?: string;
  propertyType?: string;
  city?: string;
  message?: string;
};

export function buildSiteLeadNotes(input: SiteLeadNotesInput, capturedAt = new Date()) {
  const sourceLabel =
    input.consentSource === "sms_consent_page"
      ? input.smsConsent
        ? "Website service request with SMS opt-in"
        : "Website service request without SMS opt-in"
      : input.consentSource === "website_form"
        ? "Website quote request (site form)"
        : "Website landing inquiry";

  return [
    sourceLabel,
    input.serviceType ? `Service: ${input.serviceType}` : null,
    input.propertyType ? `Property: ${input.propertyType}` : null,
    input.city ? `City / Area: ${input.city}` : null,
    input.message ? `Message: ${input.message}` : null,
    input.callTime ? `Preferred call time: ${input.callTime} (Los Angeles time)` : null,
    `SMS consent: ${input.smsConsent ? "yes" : "no"}`,
    input.smsConsent ? `SMS consent captured at: ${capturedAt.toISOString()}` : null,
    input.smsConsent ? `SMS disclosure shown: ${input.consentSource === "website_form" ? siteFormContactDisclosure : smsConsentDisclosure}` : null,
  ]
    .filter(Boolean)
    .join("\n");
}
