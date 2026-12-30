export const ROLE_CODES = {
  OWNER: "OWNER",
  AI_SERVICE: "AI_SERVICE",
  MANAGER: "MANAGER",
  CONSULTANT: "CONSULTANT",
  INSTALLER: "INSTALLER",
} as const;

export type RoleCode = (typeof ROLE_CODES)[keyof typeof ROLE_CODES];

export const ROLE_NAMES = {
  [ROLE_CODES.OWNER]: {
    ru: "Владелец",
    en: "Owner",
  },
  [ROLE_CODES.AI_SERVICE]: {
    ru: "AI-сервис",
    en: "AI Service",
  },
  [ROLE_CODES.MANAGER]: {
    ru: "Менеджер",
    en: "Manager",
  },
  [ROLE_CODES.CONSULTANT]: {
    ru: "Консультант / Замерщик",
    en: "Consultant / Surveyor",
  },
  [ROLE_CODES.INSTALLER]: {
    ru: "Специалист по установке",
    en: "Installer",
  },
} as const;

export const DEFAULT_SESSION_HOURS = 168;

/**
 * Role codes on a login are not always the canonical ones. A staff row may say
 * `manager`, `Manager`, `sales`, `office` or `Менеджер`. The calendar and the
 * office screens treat those as the manager role. Unknown codes stay as they are.
 */
export function normalizeRoleCode(code: string): string {
  const raw = String(code || "").trim();
  const key = raw.toUpperCase();
  if (key === "OWNER" || raw === "owner" || raw === "Владелец" || key === "ВЛАДЕЛЕЦ") return ROLE_CODES.OWNER;
  if (
    key === "MANAGER" ||
    key === "SALES" ||
    key === "OFFICE" ||
    raw === "Менеджер" ||
    key === "МЕНЕДЖЕР"
  ) return ROLE_CODES.MANAGER;
  if (key === "CONSULTANT" || key === "MEASURER" || raw === "Замерщик" || key === "ЗАМЕРЩИК") return ROLE_CODES.CONSULTANT;
  if (key === "INSTALLER" || raw === "Монтажник" || key === "МОНТАЖНИК") return ROLE_CODES.INSTALLER;
  if (key === "AI_SERVICE") return ROLE_CODES.AI_SERVICE;
  return raw;
}

export function normalizeRoleCodes(codes: readonly string[]): string[] {
  return [...new Set(codes.map((code) => normalizeRoleCode(code)).filter(Boolean))];
}

/**
 * Who the shared calendar is for.
 * Owner and manager see every visit. A login that is only an installer, only a
 * measurer, or only those two field roles sees its own visits. Any other staff
 * login, including a role the CRM does not recognise, gets the office calendar.
 */
export function calendarViewerKind(roles: readonly string[]): "owner" | "manager" | "installer" | "measurer" {
  const normalized = normalizeRoleCodes(roles);
  if (normalized.includes(ROLE_CODES.OWNER)) return "owner";
  if (normalized.includes(ROLE_CODES.MANAGER)) return "manager";
  const fieldOnly = normalized.length > 0 && normalized.every((role) => role === ROLE_CODES.INSTALLER || role === ROLE_CODES.CONSULTANT);
  if (fieldOnly && normalized.includes(ROLE_CODES.INSTALLER) && !normalized.includes(ROLE_CODES.CONSULTANT)) return "installer";
  if (fieldOnly && normalized.includes(ROLE_CODES.CONSULTANT)) return "measurer";
  return "manager";
}
