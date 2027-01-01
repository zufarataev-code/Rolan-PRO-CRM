import { ROLE_CODES, normalizeRoleCode, type RoleCode } from "@/lib/auth/constants";

export const ROUTE_ROLE_RULES: Array<{
  prefix: string;
  roles: RoleCode[];
}> = [
  { prefix: "/owner", roles: [ROLE_CODES.OWNER] },
  { prefix: "/manager", roles: [ROLE_CODES.OWNER, ROLE_CODES.MANAGER] },
  {
    prefix: "/survey",
    roles: [ROLE_CODES.OWNER, ROLE_CODES.MANAGER, ROLE_CODES.CONSULTANT],
  },
  // Field measurement screen (React + shadcn/ui): the surveyor and the office.
  { prefix: "/field", roles: [ROLE_CODES.OWNER, ROLE_CODES.MANAGER, ROLE_CODES.CONSULTANT] },
  { prefix: "/api/v1/field", roles: [ROLE_CODES.OWNER, ROLE_CODES.MANAGER, ROLE_CODES.CONSULTANT] },
  { prefix: "/installer", roles: [ROLE_CODES.INSTALLER] },
  { prefix: "/installer-app", roles: [ROLE_CODES.INSTALLER] },
  // Owner, 2026-12-24: one calendar for everyone. Installers and measurers open the same /crm/calendar;
  // other /crm screens stay with the office.
  { prefix: "/crm/calendar", roles: [ROLE_CODES.OWNER, ROLE_CODES.MANAGER, ROLE_CODES.INSTALLER, ROLE_CODES.CONSULTANT] },
  {
    prefix: "/crm",
    roles: [ROLE_CODES.OWNER, ROLE_CODES.MANAGER, ROLE_CODES.INSTALLER, ROLE_CODES.CONSULTANT],
  },
  { prefix: "/api/v1/crm-ui/calendar", roles: [ROLE_CODES.OWNER, ROLE_CODES.MANAGER, ROLE_CODES.INSTALLER, ROLE_CODES.CONSULTANT] },
  // Read models of the new interface under /crm (one admin template for every screen).
  { prefix: "/api/v1/crm-ui", roles: [ROLE_CODES.OWNER, ROLE_CODES.MANAGER] },
  {
    prefix: "/legacy-crm",
    roles: [ROLE_CODES.OWNER, ROLE_CODES.MANAGER, ROLE_CODES.CONSULTANT, ROLE_CODES.INSTALLER],
  },
  {
    prefix: "/api/v1/legacy-crm",
    roles: [ROLE_CODES.OWNER, ROLE_CODES.MANAGER, ROLE_CODES.CONSULTANT, ROLE_CODES.INSTALLER],
  },
  // Гена for the installer: his own work only, the office's AI stays closed to him.
  { prefix: "/api/v1/ai/installer", roles: [ROLE_CODES.INSTALLER] },
  {
    prefix: "/api/v1/ai",
    roles: [ROLE_CODES.OWNER, ROLE_CODES.MANAGER],
  },
  {
    prefix: "/projects",
    roles: [ROLE_CODES.OWNER, ROLE_CODES.MANAGER],
  },
  {
    prefix: "/clients",
    roles: [ROLE_CODES.OWNER, ROLE_CODES.MANAGER],
  },
  {
    prefix: "/dispatch",
    roles: [ROLE_CODES.OWNER, ROLE_CODES.MANAGER],
  },
  {
    prefix: "/scheduling",
    roles: [ROLE_CODES.OWNER, ROLE_CODES.MANAGER],
  },
  {
    prefix: "/schedule",
    roles: [ROLE_CODES.OWNER, ROLE_CODES.MANAGER],
  },
  {
    prefix: "/finance",
    roles: [ROLE_CODES.OWNER, ROLE_CODES.MANAGER],
  },
  {
    prefix: "/payroll",
    roles: [ROLE_CODES.OWNER, ROLE_CODES.MANAGER],
  },
  {
    prefix: "/inventory",
    roles: [ROLE_CODES.OWNER, ROLE_CODES.MANAGER],
  },
  {
    prefix: "/documents",
    roles: [ROLE_CODES.OWNER, ROLE_CODES.MANAGER],
  },
  {
    prefix: "/notifications",
    roles: [ROLE_CODES.OWNER, ROLE_CODES.MANAGER, ROLE_CODES.CONSULTANT, ROLE_CODES.INSTALLER],
  },
  {
    prefix: "/api/v1/settings/pricing",
    roles: [ROLE_CODES.OWNER, ROLE_CODES.MANAGER],
  },
  {
    // Managers check card status and make payment links; the route itself
    // keeps saving the key to the owner.
    prefix: "/api/v1/settings/stripe",
    roles: [ROLE_CODES.OWNER, ROLE_CODES.MANAGER],
  },
  {
    prefix: "/api/v1/settings",
    roles: [ROLE_CODES.OWNER],
  },
];

export function hasRole(userRoles: string[], requiredRole: RoleCode) {
  return userRoles.some((role) => normalizeRoleCode(role) === requiredRole);
}

export function hasAnyRole(userRoles: string[], requiredRoles: readonly RoleCode[]) {
  return requiredRoles.some((role) => hasRole(userRoles, role));
}

export function getRolesForPath(pathname: string) {
  // The shared calendar opens for every signed-in employee. Field roles still
  // see only their own visits; the page and the API decide that, not this gate.
  if (pathname.startsWith("/crm/calendar") || pathname.startsWith("/api/v1/crm-ui/calendar")) return null;
  const rule = ROUTE_ROLE_RULES.find((candidate) => pathname.startsWith(candidate.prefix));
  return rule?.roles ?? null;
}
