/** Workspace settings for manually creating a client. Only these fields may be toggled. */
export const CONTACT_RULE_FIELDS = ["email", "lastName"] as const;
export type ContactRuleField = (typeof CONTACT_RULE_FIELDS)[number];
export type ContactFieldRules = Record<ContactRuleField, boolean>;

export function contactFieldRules(value: unknown): ContactFieldRules {
  const saved = value && typeof value === "object" ? value as Record<string, unknown> : {};
  return { email: saved.email === true, lastName: saved.lastName === true };
}

type ContactRecord = { id?: string; email?: string | null; lastName?: string | null };

/** Existing records are not retroactively held to a newly enabled rule. */
export function newContactRuleError(before: ContactRecord[], after: ContactRecord[], settings: unknown) {
  const rules = contactFieldRules(settings);
  if (!rules.email && !rules.lastName) return null;
  const existing = new Set(before.map(card => card.id));
  for (const card of after) {
    if (!card.id || existing.has(card.id)) continue;
    if (rules.email && !String(card.email ?? "").trim()) return "Укажите email клиента.";
    if (rules.lastName && !String(card.lastName ?? "").trim()) return "Укажите фамилию клиента.";
  }
  return null;
}
