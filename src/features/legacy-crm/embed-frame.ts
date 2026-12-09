/**
 * The working CRM inside the frame of the new interface (/crm).
 *
 * Owner, 2026-11-17: «все экраны между собой разные, каждый открывается
 * по-своему, нет единого архитектурного решения». Until a section is redrawn
 * in the new template, the new interface shows the working section inside its
 * own frame: one menu, one phone dock, one way to open every screen. Here the
 * working CRM only steps aside — its own menu, phone dock and account buttons
 * are hidden while it is shown inside /crm — and its own bell and client messages too, because the frame of
 * /crm already has them on every screen (Owner, 2026-12-07: «в настройках их теперь два»). Nothing else changes: the same
 * page, the same data, the same actions.
 *
 * Opened directly (not inside /crm) the working CRM is exactly as before.
 */
const ON = 'html[data-rp-embed="1"]';
// The agent panel of /crm: the working CRM shows only its agent (Owner, 2026-11-27).
const AI = `${ON}[data-rp-embed-ai="1"]`;
// The project card (Owner, 2026-12-08: «карточка в карточке — недопустимо»): one heading, one stage line, and
// no second search or «+ Проект» of the working CRM above the card.
const CARD = `${ON} .app-shell[data-view="orderDetails"]`;

export const EMBED_FRAME_CSS = `
${ON} .app-shell, ${ON} .app-shell.sidebar-collapsed { grid-template-columns: minmax(0, 1fr) !important; }
${ON} .app-sidebar,
${ON} .mobile-sidebar-scrim,
${ON} .mobile-primary-nav,
${ON} .pulse-mobile-header,
${ON} .app-topbar > .topbar-icon-btn:first-child,
${ON} .app-topbar .topbar-user-pill,
${ON} .app-topbar button[onclick="openInboundMessagesInbox()"],
${ON} .app-topbar button[onclick*="state.view='notifications'"],
${ON} .app-topbar button[onclick="logout()"],
${ON} .app-topbar button[onclick="openRoleTesting()"] { display: none !important; }
${CARD} .app-topbar .topbar-search,
${CARD} .app-topbar button[onclick="openOrderModal()"] { display: none !important; }
${AI} body * { visibility: hidden !important; }
${AI} .ai-agent-panel, ${AI} .ai-agent-panel * { visibility: visible !important; }
${AI} .ai-agent-panel { width: 100% !important; inset: 0 !important; }
${AI} .ai-agent-header, ${AI} .ai-agent-launcher { display: none !important; }
`;

export const EMBED_FRAME_SCRIPT = `
    <script>
      (() => {
        let embedded = false;
        try { embedded = window.self !== window.top && /^\\/crm(\\/|$)/.test(window.parent.location.pathname); } catch (error) { embedded = false; }
        if (embedded) document.documentElement.setAttribute('data-rp-embed', '1');
        let hash = '';
        try { hash = String(window.location && window.location.hash || ''); } catch (error) { hash = ''; }
        if (embedded && /^#\\/ai\\/?$/.test(hash)) document.documentElement.setAttribute('data-rp-embed-ai', '1');
        // One project, one address: a project opened here (from a client, the calendar, a lead…) moves the
        // new interface to /crm/projects/<id>, and leaving the card returns it to the list of projects, so a
        // card never opens inside another screen as a second card (Owner, 2026-12-08).
        if (embedded && typeof window.addEventListener === 'function') {
          const go = (href) => { try { window.parent.postMessage({ type: 'rp-crm-navigate', href }, window.location.origin); } catch (error) { /* the frame is leaving */ } };
          window.addEventListener('hashchange', () => {
            let path = '';
            try { path = String(window.parent.location.pathname || ''); } catch (error) { return; }
            const now = String(window.location.hash || '');
            const order = now.match(/^#\\/order\\/([^/]+)(\\/edit)?\\/?$/);
            if (order) {
              if (order[2]) return;
              let id = '';
              try { id = decodeURIComponent(order[1]); } catch (error) { return; }
              const href = '/crm/projects/' + encodeURIComponent(id);
              if (path !== href) go(href);
              return;
            }
            if (/^\\/crm\\/projects\\/[^/]+\\/?$/.test(path) && /^#?\\/?$/.test(now)) go('/crm/projects');
          });
        }
      })();
    </script>`;

export const EMBED_FRAME_HTML = `<style id="rolanpro-embed-frame">${EMBED_FRAME_CSS}</style>${EMBED_FRAME_SCRIPT}`;
