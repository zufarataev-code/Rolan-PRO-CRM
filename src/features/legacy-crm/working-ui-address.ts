/** Known links from the superseded CRM shell, for the direct working renderer. */
const views: Record<string,string> = {
  projects:"orders", leads:"leads", clients:"clients", calendar:"calendar", inventory:"inventory", tasks:"tasks",
};
const special: Record<string,string> = {
  servicePricing:"service-pricing", installerOps:"installer-operations", newProject:"new-project", inbox:"inbox", notifications:"notifications",
};
const sections = new Set(["orders","leads","clients","calendar","inventory","tasks","coldcalls","proposals","quickEntry",
  "ratesCosts","paymentsdue","accounting","payroll","reports","team","academy","referrals","reviews","settings"]);
const restricted = new Set(["ratesCosts","paymentsdue","accounting","team","settings"]);

export function workingUiAddress(path: string, isOwner: boolean): string | null {
  if (path === "/crm") return "/legacy-crm";
  if (path === "/crm/agent") return "/legacy-crm#/ai";
  const id = /^\/crm\/projects\/([a-zA-Z0-9_-]{1,160})$/.exec(path)?.[1];
  if (id) return `/legacy-crm#/order/${id}`;
  const route = /^\/crm\/([a-z]+)$/.exec(path)?.[1];
  if (route && Object.hasOwn(views,route)) return `/legacy-crm#/section/${views[route]}`;
  const section = /^\/crm\/section\/([a-zA-Z]+)$/.exec(path)?.[1];
  if (!section || (!isOwner && restricted.has(section))) return null;
  if (Object.hasOwn(special,section)) return `/legacy-crm#/${special[section]}`;
  if (sections.has(section)) return `/legacy-crm#/section/${section}`;
  return null;
}

/** Escape hatch for reverting routing without a data migration. */
export function directCrmWorkspaceEnabled() {
  return process.env.ROLANPRO_CLASSIC_CRM_SHELL !== "1";
}
