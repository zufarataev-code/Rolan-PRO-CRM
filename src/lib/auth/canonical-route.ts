export const CRM_ROLE_ROUTES = {
  consultant: "/crm",
  installer: "/crm",
  installerJobs: "/crm/section/jobs",
  owner: "/crm",
  manager: "/crm",
} as const;

export function notificationPathForRoles(roles: string[]) {
  if (roles.includes("INSTALLER") || roles.includes("CONSULTANT")) return "/crm/section/notifications";
  return "/notifications";
}

/**
 * Старые и экспериментальные role-specific адреса остаются только
 * совместимыми входами: владелец и менеджер попадают в новый интерфейс /crm,
 * полевые роли — в тот же интерфейс /crm.
 */
export function canonicalRolePath(pathname: string) {
  if (pathname === "/owner" || pathname.startsWith("/owner/")) {
    return CRM_ROLE_ROUTES.owner;
  }

  if (pathname === "/manager" || pathname.startsWith("/manager/")) {
    return CRM_ROLE_ROUTES.manager;
  }

  if (pathname === "/survey" || pathname.startsWith("/survey/")) {
    return CRM_ROLE_ROUTES.consultant;
  }

  if (pathname === "/installer" || pathname === "/installer/today") {
    return CRM_ROLE_ROUTES.installer;
  }

  if (pathname === "/installer/jobs" || pathname.startsWith("/installer/jobs/")) {
    return CRM_ROLE_ROUTES.installerJobs;
  }

  if (pathname.startsWith("/legacy-crm/survey") || pathname.startsWith("/legacy-crm/installer")) {
    return "/crm";
  }

  return pathname;
}
