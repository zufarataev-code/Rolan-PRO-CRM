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
 *   - an installer lands in his cabinet in /crm (installerEntryHtml below; Owner, 2026-12-28: «удали старую, не делай
 *     задвоения»); measurers keep /legacy-crm as their workspace until their cabinet moves too;
 *   - the previous look has no address any more (Owner, 2026-12-11: «удали старый дизайн»):
 *     /legacy-crm?classic=1 is treated as any other address;
 *   - an address the new frame does not know is left where it is.
 */

/**
 * The installer has one cabinet, /crm. Any address of the working CRM he opens as a page of its own (an old bookmark,
 * a link in a message) goes to the same place there; the rule is installerPathFor of installer-sections.ts, written
 * out because a compiled function must not be pasted into a page. Inside /crm the page is the frame and is not moved.
 */
export function installerEntryHtml(paths: Record<string, string>) {
  return `<script id="rolanpro-installer-entry">
(() => {
  try {
    if (window.top !== window.self) return;
    const paths = ${JSON.stringify(paths)};
    const hash = String(window.location.hash || '').replace(/\\/+$/, '');
    const order = /^#\\/order\\/([^/?#]+)/.exec(hash);
    const visit = /^#\\/consultation\\/([^/?#]+)$/.exec(hash);
    window.location.replace(paths[hash] || (order ? '/crm/projects/' + order[1] : visit ? '/crm/visits/' + visit[1] : '/crm'));
  } catch (error) { /* the page stays where it is */ }
})();
</script>`;
}

/** Sections the new frame has redrawn: their own page, not /crm/section/<key>. */
const REDRAWN: Record<string, string> = { orders: "/crm/projects", leads: "/crm/leads", calendar: "/crm/calendar", clients: "/crm/clients", tasks: "/crm/tasks" };

/** Addresses the working CRM opens without #/section/. */
const OWN: Record<string, string> = { "#/service-pricing": "/crm/section/servicePricing", "#/installer-operations": "/crm/section/installerOps" };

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
export function singleEntryHtml(sections: readonly string[]) {
  return `<script id="rolanpro-single-entry">
(() => {
  try {
    if (window.top !== window.self) return;
    try { sessionStorage.removeItem('rolanpro-classic'); } catch (error) {}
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

/**
 * A project card is the one screen that opens the working CRM directly
 * (/legacy-crm?workspace=project#/order/<id>). Leaving the card there — «← Проекты», a menu item, «Закрыть» —
 * used to stay inside the working CRM with its own menu and look, so a manager who came from /crm/projects
 * found himself in another interface.
 *
 * Owner, 2026-12-12: «я вошёл в проект с одного интерфейса, а вернулся в другой … у нас две CRM живут».
 *
 * The card keeps its address; any other address or menu screen on this page goes to the same screen of /crm
 * (the rule of singleEntryTarget; a menu item has no address, its screen is read from state.view). Before leaving, the page waits for the save in progress (up to 6 s) and stays hidden, so
 * neither an edit nor a glimpse of the other interface is left behind.
 */
export function directProjectExitHtml(sections: readonly string[]) {
  return `<script id="rolanpro-direct-project-exit">
(() => {
  try {
    if (window.top !== window.self) return;
    const REDRAWN = ${JSON.stringify(REDRAWN)};
    const OWN = ${JSON.stringify(OWN)};
    const sections = ${JSON.stringify(sections)};
    const targetFor = (hash) => {
      if (/^#\\/order\\//.test(hash)) return null;
      const section = /^#\\/section\\/([A-Za-z0-9_-]+)$/.exec(hash);
      if (hash === '' || hash === '#' || hash === '#/') {
        // A menu item changes the screen without an address (history.replaceState): the screen is in state.view.
        let view;
        try { view = typeof state === 'object' && state ? state.view : undefined; } catch (error) { view = undefined; }
        if (view === undefined || view === 'orders') return '/crm/projects';
        if (view === 'orderDetails') return null;
        if (view === 'dashboard') return '/crm';
        if (REDRAWN[view]) return REDRAWN[view];
        return sections.includes(view) ? '/crm/section/' + view : null;
      }
      if (OWN[hash]) return OWN[hash];
      if (section && REDRAWN[section[1]]) return REDRAWN[section[1]];
      if (section && sections.includes(section[1])) return '/crm/section/' + section[1];
      return null;
    };
    let leaving = false;
    const leave = () => {
      if (leaving) return;
      const target = targetFor(String(window.location.hash || ''));
      if (!target) return;
      leaving = true;
      document.documentElement.setAttribute('data-rp-boot', '1');
      const started = Date.now();
      const go = () => {
        let busy = false;
        try { busy = typeof cloudHasPendingChanges === 'function' && !!cloudHasPendingChanges(); } catch (error) { busy = false; }
        if (busy && Date.now() - started < 6000) { setTimeout(go, 120); return; }
        window.location.replace(target);
      };
      go();
    };
    window.addEventListener('hashchange', leave);
    // The working CRM's menu clears the address with replaceState, which raises no event.
    for (const name of ['replaceState', 'pushState']) {
      const original = history[name];
      if (typeof original !== 'function') continue;
      history[name] = function () { const result = original.apply(this, arguments); setTimeout(leave, 0); return result; };
    }
    leave();
  } catch (error) { /* stay in the working CRM */ }
})();
</script>`;
}
