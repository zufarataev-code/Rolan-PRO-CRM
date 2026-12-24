/** Where a project card returns when it is closed. Only an address inside /crm is kept. */

const CRM_PATH = /^\/crm(?:\/[A-Za-z0-9_%.-]+)*\/?$/;

export function safeCrmReturnTo(value: string | null | undefined): string | null {
  if (!value) return null;
  let raw = value.trim();
  try {
    raw = decodeURIComponent(raw);
  } catch {
    return null;
  }
  if (!raw.startsWith("/crm") || raw.startsWith("//") || raw.includes("://") || raw.includes("..") || raw.includes("\\")) return null;
  const [path, query = ""] = raw.split("?");
  if (!CRM_PATH.test(path)) return null;
  if (query && !/^[A-Za-z0-9_.=&%-]*$/.test(query)) return null;
  // A project card is not a return screen: closing one card must not open another.
  if (/^\/crm\/projects\/[^/]+/.test(path)) return null;
  return query ? `${path}?${query}` : path;
}

export function crmProjectOpenHref(projectId: string, from: string, services = false) {
  const base = `/crm/projects/${encodeURIComponent(projectId)}${services ? "/services" : ""}`;
  const back = safeCrmReturnTo(from);
  return back ? `${base}?returnTo=${encodeURIComponent(back)}` : base;
}

export function crmReturnFromLocation(pathname: string, search = "") {
  const query = search.startsWith("?") ? search.slice(1) : search;
  return safeCrmReturnTo(query ? `${pathname}?${query}` : pathname) ?? "/crm/projects";
}
