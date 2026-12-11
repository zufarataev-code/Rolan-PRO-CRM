// Add the existing staff portrait (or a real user's initials) without changing working page logic.
const oldProfile = '<div class="topbar-user-pill" title="${academyEsc(u.name)}">${academyEsc(u.name)} · ${T(u.role)}</div>';
const newProfile = '<div class="topbar-user-pill" title="${academyEsc(u.name)} · ${T(u.role)}"><span class="crm-topbar-avatar" aria-hidden="true">${academyEsc(String(u.name || "?").trim().split(/\\s+/u).slice(0, 2).map(part => Array.from(part)[0]).join("").toUpperCase() || "?")}${typeof u.photo === "string" && u.photo.length <= 160000 && /^data:image\\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(u.photo) ? `<img class="crm-topbar-portrait" src="${academyEsc(u.photo)}" alt="" onerror="this.remove()">` : ""}</span><span class="crm-topbar-user-name">${academyEsc(u.name)}</span></div>';

export function directWorkspacePresentation(html: string): string {
  return html.replace(oldProfile, () => newProfile);
}
