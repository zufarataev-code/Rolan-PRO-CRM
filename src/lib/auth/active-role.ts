import { ROLE_CODES } from "@/lib/auth/constants";

/** Remembers the cabinet a person with several roles last opened. */
export const ACTIVE_ROLE_COOKIE = "rolanpro.active-role";

const ROLE_ORDER = [ROLE_CODES.OWNER, ROLE_CODES.MANAGER, ROLE_CODES.CONSULTANT, ROLE_CODES.INSTALLER] as const;

export function heldRoleCodes(roles: readonly string[]) {
  const known = ROLE_ORDER.filter((role) => roles.includes(role));
  const extra = roles.filter((role) => !ROLE_ORDER.includes(role as (typeof ROLE_ORDER)[number]));
  return [...known, ...extra];
}

/** Cookie wins, then the saved role, then the first held role. A role the person does not hold is ignored. */
export function resolveActiveRole(held: readonly string[], requested?: string | null, stored?: string | null) {
  const codes = heldRoleCodes(held);
  if (!codes.length) return null;
  if (requested && codes.includes(requested as (typeof codes)[number])) return requested;
  if (stored && codes.includes(stored as (typeof codes)[number])) return stored;
  return codes[0] ?? null;
}

export function destinationForActiveRole(role: string | null) {
  if (role === ROLE_CODES.OWNER || role === ROLE_CODES.MANAGER) return "/crm";
  if (role === ROLE_CODES.CONSULTANT || role === ROLE_CODES.INSTALLER) return "/legacy-crm";
  return "/login";
}

export function activeRoleCookie(role: string) {
  return {
    name: ACTIVE_ROLE_COOKIE,
    value: role,
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
  };
}
