/**
 * One entrance for the office (owner, 2026-12-02).
 *
 * Owner: «мы не так давно реализовывали всё, и дизайн в том числе, а сейчас
 * куда делось всё … у нас две сущности или что». He had opened the working CRM
 * by its own address (/legacy-crm) and saw the previous look, while the look
 * from the brand book lives in the new frame (/crm). The data is the same;
 * two addresses made it look like two systems.
 *
 * So an owner or a manager who opens /legacy-crm as a page of its own lands
 * in /crm, on the same screen: a project stays that project, a section stays
 * that section. Nothing else changes:
 *   - inside the new frame the working CRM is an iframe and is never moved;
 *   - measurers and installers keep /legacy-crm as their workspace;
 *   - the old layout is available only to the disposable browser fixtures;
 *   - an address the new frame does not know is left where it is.
 */

/** Sections the new frame has redrawn: their own page, not /crm/section/<key>. */
const REDRAWN: Record<string, string> = { orders: "/crm/projects", leads: "/crm/leads", calendar: "/crm/calendar", clients: "/crm/clients", tasks: "/crm/tasks", inventory: "/crm/inventory" };

/** Addresses the working CRM opens without #/section/. */
const OWN: Record<string, string> = {
  "#/service-pricing": "/crm/section/servicePricing",
  "#/installer-operations": "/crm/section/installerOps",
  "#/new-project": "/crm/section/newProject",
  "#/notifications": "/crm/section/notifications",
  "#/inbox": "/crm/section/inbox",
  "#/overview": "/crm",
  "#/ai": "/crm/agent",
};

/** The /crm address for a working-CRM address; null when the new frame has no such screen. */
export function singleEntryTarget(hash: string, sections: readonly string[]): string | null {
  const value = String(hash || "");
  if (value === "" || value === "#" || value === "#/") return "/crm";
  if (OWN[value]) return OWN[value];
  const order = /^#\/order\/([^/?#]+)$/.exec(value);
  if (order) return `/crm/projects/${order[1]}`;
  const section = /^#\/section\/([A-Za-z0-9_-]+)$/.exec(value);
  if (section) {
    if (REDRAWN[section[1]]) return REDRAWN[section[1]];
    if (sections.includes(section[1])) return `/crm/section/${section[1]}`;
  }
  return null;
}

/** Goes first in <head>, so the previous look is never painted on the way. */
export function singleEntryHtml(sections: readonly string[], allowFixtureClassic = false) {
  return `<script id="rolanpro-single-entry">
(() => {
  try {
    if (window.top !== window.self) return;
    if (${allowFixtureClassic} && new URLSearchParams(window.location.search).get('classic') === '1') {
      document.documentElement.setAttribute('data-rp-classic-entry', '1');
      return;
    }
    try { sessionStorage.removeItem('rolanpro-classic'); } catch (_) {}
    const REDRAWN = ${JSON.stringify(REDRAWN)};
    const OWN = ${JSON.stringify(OWN)};
    const sections = ${JSON.stringify(sections)};
    // The same rule as singleEntryTarget above, written out: a compiled function must not be pasted into a page.
    const hash = String(window.location.hash || '');
    let target = null;
    const order = /^#\\/order\\/([^/?#]+)$/.exec(hash);
    const section = /^#\\/section\\/([A-Za-z0-9_-]+)$/.exec(hash);
    if (hash === '' || hash === '#' || hash === '#/') target = '/crm';
    else if (OWN[hash]) target = OWN[hash];
    else if (order) target = '/crm/projects/' + order[1];
    else if (section && REDRAWN[section[1]]) target = REDRAWN[section[1]];
    else if (section && sections.includes(section[1])) target = '/crm/section/' + section[1];
    if (target) window.location.replace(target);
  } catch (error) { /* stay in the working CRM */ }
})();
</script>`;
}
