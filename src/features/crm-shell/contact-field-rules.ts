/** Workspace settings for required client fields and owner business rules. */

export const CONTACT_RULE_FIELDS = ["email", "lastName"] as const;
export type ContactRuleField = (typeof CONTACT_RULE_FIELDS)[number];
export type ContactFieldRules = Record<ContactRuleField, boolean>;

export const REQUIRED_FIELD_KEYS = ["firstName", "lastName", "phone", "email", "address"] as const;
export type RequiredFieldKey = (typeof REQUIRED_FIELD_KEYS)[number];
export const REQUIRED_FIELD_STAGES = ["clientCreate", "projectCreate", "proposalSend"] as const;
export type RequiredFieldStage = (typeof REQUIRED_FIELD_STAGES)[number];
export type StageFieldRules = Record<RequiredFieldKey, boolean>;
export type RequiredFieldRules = Record<RequiredFieldStage, StageFieldRules>;

export type BusinessRules = {
  marginThresholdPercent: number;
  taxPercent: number;
  depositPercent: number;
  installBufferDays: number;
  smartFilmBufferDays: number;
  frenchComplexity: number;
  automations: {
    materialReadiness: boolean;
    marginFlag: boolean;
    payrollPieceRate: boolean;
    bundleServices: boolean;
    fixedCosts: boolean;
    writeoffReversal: boolean;
    ownerPayrollInOutlook: boolean;
  };
};

export type RulesAuditEntry = {
  at: string;
  by: string;
  key: string;
  from: string;
  to: string;
};

const FIELD_LABEL: Record<RequiredFieldKey, string> = {
  firstName: "имя",
  lastName: "фамилию",
  phone: "телефон",
  email: "email",
  address: "адрес объекта",
};

/** Defaults match what the CRM requires today. */
export const DEFAULT_REQUIRED_FIELDS: RequiredFieldRules = {
  clientCreate: { firstName: true, lastName: false, phone: false, email: false, address: false },
  projectCreate: { firstName: true, lastName: false, phone: true, email: false, address: true },
  proposalSend: { firstName: false, lastName: false, phone: false, email: false, address: false },
};

export const DEFAULT_BUSINESS_RULES: BusinessRules = {
  marginThresholdPercent: 20,
  taxPercent: 25,
  depositPercent: 50,
  installBufferDays: 2,
  smartFilmBufferDays: 5,
  frenchComplexity: 1.2,
  automations: {
    materialReadiness: false,
    marginFlag: false,
    payrollPieceRate: false,
    bundleServices: false,
    fixedCosts: false,
    writeoffReversal: false,
    ownerPayrollInOutlook: false,
  },
};

export function contactFieldRules(value: unknown): ContactFieldRules {
  const saved = value && typeof value === "object" ? value as Record<string, unknown> : {};
  return { email: saved.email === true, lastName: saved.lastName === true };
}

function stageRules(value: unknown, fallback: StageFieldRules, legacy: ContactFieldRules): StageFieldRules {
  const saved = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const next = { ...fallback };
  for (const key of REQUIRED_FIELD_KEYS) {
    if (saved[key] === true) next[key] = true;
    if (saved[key] === false) next[key] = false;
  }
  if (legacy.email) next.email = true;
  if (legacy.lastName) next.lastName = true;
  return next;
}

export function requiredFieldRules(settings: unknown): RequiredFieldRules {
  const root = settings && typeof settings === "object" ? settings as Record<string, unknown> : {};
  const legacy = contactFieldRules(root.contactFieldRules);
  const saved = root.requiredFieldRules && typeof root.requiredFieldRules === "object"
    ? root.requiredFieldRules as Record<string, unknown>
    : {};
  return {
    clientCreate: stageRules(saved.clientCreate, DEFAULT_REQUIRED_FIELDS.clientCreate, legacy),
    projectCreate: stageRules(saved.projectCreate, DEFAULT_REQUIRED_FIELDS.projectCreate, legacy),
    proposalSend: stageRules(saved.proposalSend, DEFAULT_REQUIRED_FIELDS.proposalSend, { email: false, lastName: false }),
  };
}

function clampNumber(value: unknown, fallback: number, min: number, max: number) {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

export function businessRules(value: unknown): BusinessRules {
  const saved = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const automations = saved.automations && typeof saved.automations === "object"
    ? saved.automations as Record<string, unknown>
    : {};
  return {
    marginThresholdPercent: clampNumber(saved.marginThresholdPercent, 20, 0, 100),
    taxPercent: clampNumber(saved.taxPercent, 25, 0, 100),
    depositPercent: clampNumber(saved.depositPercent, 50, 0, 100),
    installBufferDays: clampNumber(saved.installBufferDays, 2, 0, 30),
    smartFilmBufferDays: clampNumber(saved.smartFilmBufferDays, 5, 0, 30),
    frenchComplexity: clampNumber(saved.frenchComplexity, 1.2, 1, 3),
    automations: {
      materialReadiness: automations.materialReadiness === true,
      marginFlag: automations.marginFlag === true,
      payrollPieceRate: automations.payrollPieceRate === true,
      bundleServices: automations.bundleServices === true,
      fixedCosts: automations.fixedCosts === true,
      writeoffReversal: automations.writeoffReversal === true,
      ownerPayrollInOutlook: automations.ownerPayrollInOutlook === true,
    },
  };
}

export function rulesAudit(value: unknown): RulesAuditEntry[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const at = String(row.at ?? "");
    const key = String(row.key ?? "");
    if (!at || !key) return [];
    return [{ at, by: String(row.by ?? ""), key, from: String(row.from ?? ""), to: String(row.to ?? "") }];
  }).slice(-100);
}

export function missingRequiredFields(
  stage: StageFieldRules,
  values: Partial<Record<RequiredFieldKey, string>>,
): string[] {
  return REQUIRED_FIELD_KEYS.filter((key) => stage[key] && !String(values[key] ?? "").trim())
    .map((key) => FIELD_LABEL[key]);
}

export function appendRulesAudit(
  previous: unknown,
  next: unknown,
  by: string,
  at = new Date().toISOString(),
): RulesAuditEntry[] {
  const before = JSON.stringify(previous ?? null);
  const after = JSON.stringify(next ?? null);
  const log = rulesAudit((previous && typeof previous === "object" ? (previous as { rulesAudit?: unknown }).rulesAudit : undefined));
  if (before === after) return rulesAudit((next && typeof next === "object" ? (next as { rulesAudit?: unknown }).rulesAudit : log));
  return [...log, { at, by, key: "settings", from: before.slice(0, 400), to: after.slice(0, 400) }].slice(-100);
}
