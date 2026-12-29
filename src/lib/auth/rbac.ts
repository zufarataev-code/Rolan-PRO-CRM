import { ROLE_CODES, type RoleCode } from "@/lib/auth/constants";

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
  // Owner, 2026-12-24: one calendar for everyone. A measurer opens only it under /crm.
  { prefix: "/crm/calendar", roles: [ROLE_CODES.OWNER, ROLE_CODES.MANAGER, ROLE_CODES.INSTALLER, ROLE_CODES.CONSULTANT] },
  {
    // Owner, 2026-12-28: one cabinet for the installer, in the same /crm as the office. The shell opens only his own
    // sections (installer-sections.ts), and the office's data stays closed to him by /api/v1/crm-ui below.
    prefix: "/crm",
    roles: [ROLE_CODES.OWNER, ROLE_CODES.MANAGER, ROLE_CODES.INSTALLER],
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
  return userRoles.includes(requiredRole);
}

export function hasAnyRole(userRoles: string[], requiredRoles: readonly RoleCode[]) {
  return requiredRoles.some((role) => userRoles.includes(role));
}

export function getRolesForPath(pathname: string) {
  const rule = ROUTE_ROLE_RULES.find((candidate) => pathname.startsWith(candidate.prefix));
  return rule?.roles ?? null;
}
