// Add the existing staff portrait to the top bar without changing the working page code.
const oldProfile = "<div class=\"topbar-user-pill\" title=\"${academyEsc(u.name)}\">${academyEsc(u.name)} · ${T(u.role)}</div>";
const newProfile = "<div class=\"topbar-user-pill\" title=\"${academyEsc(u.name)}\">${u.photo ? `<img class=\"crm-topbar-portrait\" src=\"${academyEsc(u.photo)}\" alt=\"\" hidden>` : ''}${academyEsc(u.name)} · ${T(u.role)}</div>";

export function directWorkspacePresentation(html: string): string {
  return html.replace(oldProfile, () => newProfile);
}
