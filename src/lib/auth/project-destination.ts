/** Only project IDs are accepted from the sign-in URL. External destinations are impossible. */
export function projectDestination(projectId: unknown, path: "/legacy-crm" | "/login" | "/change-password" = "/legacy-crm") {
  return typeof projectId === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(projectId)
    ? `${path}?project=${projectId}`
    : null;
}
