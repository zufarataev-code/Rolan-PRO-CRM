/** Workspace settings for manually creating a client. Only these fields may be toggled. */
export const CONTACT_RULE_FIELDS = ["email", "lastName"] as const;
export type ContactRuleField = (typeof CONTACT_RULE_FIELDS)[number];
export type ContactFieldRules = Record<ContactRuleField, boolean>;

export function contactFieldRules(value: unknown): ContactFieldRules {
  const saved = value && typeof value === "object" ? value as Record<string, unknown> : {};
  return { email: saved.email === true, lastName: saved.lastName === true };
}
