import { CRM_SURFACE_CSS } from "../crm-shell/dialog-surface";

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

// The phone bar of the working CRM (phone-topbar.ts) is drawn with a stronger selector, so it is hidden once more
// with the same strength: inside /crm it must not come back as a second bar under the shell's own one.
export const EMBED_FRAME_CSS = `
${CRM_SURFACE_CSS.replace(/^html/gm, 'html[data-rp-embed="1"]')}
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
${ON} .app-topbar,
${ON} .topbar-title,
${ON} .topbar-eyebrow,
${ON} .topbar-subtitle { display: none !important; }
${ON} body .app-shell .app-topbar { display: none !important; }
${ON} body:has(.erp-intake-modal) .app-shell { display: none !important; }
${ON} .erp-intake-head,
${ON} #proposal-registry-search,
${ON} input[placeholder^="Поиск: компания"] { display: none !important; }
${ON} .modal-backdrop:has(.erp-intake-modal) {
  position: static !important;
  inset: auto !important;
  display: block !important;
  min-height: 0 !important;
  padding: 0 !important;
  background: transparent !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  animation: none !important;
}
${ON} .modal-content.erp-intake-modal {
  width: 100% !important;
  max-width: none !important;
  height: auto !important;
  max-height: none !important;
  margin: 0 !important;
  overflow: visible !important;
  border-radius: 0 !important;
  box-shadow: none !important;
  animation: none !important;
}
${ON} .erp-intake-body { overflow: visible !important; background: transparent !important; }
${AI} body * { visibility: hidden !important; }
${AI} .ai-agent-panel, ${AI} .ai-agent-panel * { visibility: visible !important; }
${AI} .ai-agent-panel { width: 100% !important; inset: 0 !important; }
${AI} .ai-agent-header, ${AI} .ai-agent-launcher { display: none !important; }
${CARD} .app-content { padding: .4rem .7rem .8rem !important; }
${CARD} .order-clean-topbar { margin-bottom: .25rem !important; gap: 6px !important; }
${CARD} .order-clean-topbar > .btn-ghost { min-height: 28px !important; padding: .12rem .5rem !important; font-size: .75rem !important; }
${CARD} .order-clean-heading { font-size: .82rem !important; }
${CARD} .project-entry-bar { margin: 0 0 .25rem !important; }
${CARD} .project-entry-bar .btn-primary,
${CARD} .project-entry-bar .btn-ghost { width: auto !important; min-height: 30px !important; padding: .15rem .7rem !important; font-size: .78rem !important; }
${CARD} .project-command-hero { padding: .4rem .55rem !important; }
${CARD} .project-command-title { font-size: 1.05rem !important; line-height: 1.1 !important; margin: 0 !important; }
${CARD} .project-command-meta { margin-top: .1rem !important; }
${CARD} .project-command-contacts { margin-top: 4px !important; gap: 4px !important; }
${CARD} .project-command-contact { min-height: 30px !important; padding: 2px 6px !important; font-size: 11px !important; }
${CARD} .project-command-facts { margin-top: .3rem !important; gap: .25rem !important; }
${CARD} .project-command-fact { padding: .22rem .35rem !important; }
${CARD} .project-command-hero .order-clean-progress { margin-top: .28rem !important; padding-top: .25rem !important; }
${CARD} .order-clean-stage-btn { padding: .1rem .25rem !important; gap: .06rem !important; }
${CARD} .order-clean-stage-btn-hint { display: none !important; }
${CARD} .order-clean-shell { gap: .45rem !important; }
`;

/** The shared emerald look for every section shown inside the shell. Visual only. */
export const EMBED_LOOK_CSS = `
@font-face { font-family: Unbounded; src: url("/fonts/brand/Unbounded-Medium.ttf") format("truetype"); font-weight: 500; font-display: swap; }
@font-face { font-family: "Wix Madefor Display"; src: url("/fonts/brand/WixMadeforDisplay-Regular.ttf") format("truetype"); font-weight: 400; font-display: swap; }
html[data-rp-embed="1"] { color-scheme: light; }
html[data-rp-embed="1"] body {
  font-family: "Wix Madefor Display", Inter, system-ui, sans-serif !important;
  color: #0c2e28 !important;
  background: linear-gradient(180deg, rgb(0 22 26 / .58), rgb(0 10 14 / .7)) !important;
}
html[data-rp-embed="1"] h1,
html[data-rp-embed="1"] h2,
html[data-rp-embed="1"] h3 {
  font-family: Unbounded, "Wix Madefor Display", sans-serif !important;
  color: #071f1b !important;
}
html[data-rp-embed="1"] .bg-white,
html[data-rp-embed="1"] .card,
html[data-rp-embed="1"] .erp-intake-card {
  background-color: rgb(214 236 226 / .97) !important;
  color: #071f1b !important;
  border-radius: 8px !important;
}
html[data-rp-embed="1"] .btn-primary {
  background-color: #087a58 !important;
  color: #f7fffb !important;
  border-radius: 8px !important;
  min-height: 44px;
}
html[data-rp-embed="1"] input,
html[data-rp-embed="1"] select,
html[data-rp-embed="1"] textarea {
  font-size: 16px !important;
  color: #10241f !important;
  background-color: #fff !important;
}
html[data-rp-embed="1"] table {
  color: #0c2e28 !important;
}
html[data-rp-embed="1"] .progress-bar,
html[data-rp-embed="1"] .paybar > span {
  background-color: #8FD0B4 !important;
}
html[data-rp-embed="1"] .app-main {
  padding-bottom: calc(72px + env(safe-area-inset-bottom));
}
/* 2026-12-29: on a computer that room for the mascot was an empty strip that cut the page off mid-line.
   The page now runs to the bottom edge; the room is at the end of the scroll. */
@media (min-width: 841px) {
  html[data-rp-embed="1"] .app-shell:is(.role-owner, .role-manager) .app-main { padding-bottom: 0; }
  html[data-rp-embed="1"]:not(#_) .app-shell:is(.role-owner, .role-manager) .app-content { padding-bottom: calc(72px + env(safe-area-inset-bottom)) !important; }
}
html[data-rp-embed="1"] .order-clean-topbar .order-clean-heading,
html[data-rp-embed="1"] .order-clean-heading[data-rp-contrast],
html[data-rp-embed="1"] .project-command-hero .project-command-title,
html[data-rp-embed="1"] .hist-hero .project-command-title {
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb !important;
}
html[data-rp-embed="1"][data-rp-crm-theme="emerald"] .project-command-hero .project-command-client {
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb !important;
}
html[data-rp-embed="1"]:not([data-rp-crm-theme="emerald"]) .project-command-hero .project-command-client {
  color: #10312b !important;
  -webkit-text-fill-color: #10312b !important;
}
html[data-rp-embed="1"] .claim-card,
html[data-rp-embed="1"] .claim-dialog {
  background: #0f3d30 !important;
  background-color: #0f3d30 !important;
  color: #f7fffb !important;
}
html[data-rp-embed="1"] .claim-card :is(b, label, p, .claim-muted, .claim-check) {
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb !important;
}
html[data-rp-embed="1"]:not([data-rp-crm-theme="emerald"]) .claim-card,
html[data-rp-embed="1"]:not([data-rp-crm-theme="emerald"]) .claim-dialog {
  background: #ffffff !important;
  background-color: #ffffff !important;
  color: #002e32 !important;
  border-color: #d2e3da !important;
}
html[data-rp-embed="1"]:not([data-rp-crm-theme="emerald"]) .claim-card :is(h3, b, label, p, .claim-muted, .claim-check, .claim-sla) {
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32 !important;
}
@media (max-width: 767px) {
  html[data-rp-embed="1"] body,
  html[data-rp-embed="1"] .app-main,
  html[data-rp-embed="1"] .app-content {
    max-width: 100%;
    overflow-x: hidden;
  }
  html[data-rp-embed="1"] .app-content {
    padding: 12px 12px calc(88px + env(safe-area-inset-bottom)) !important;
  }
  html[data-rp-embed="1"] .card,
  html[data-rp-embed="1"] .bg-white,
  html[data-rp-embed="1"] .modal-content,
  html[data-rp-embed="1"] .settings-hub,
  html[data-rp-embed="1"] .settings-hub-item {
    max-width: 100%;
    overflow-wrap: break-word;
    color: #071f1b !important;
  }
  html[data-rp-embed="1"] .text-slate-900,
  html[data-rp-embed="1"] .text-slate-800,
  html[data-rp-embed="1"] h1,
  html[data-rp-embed="1"] h2,
  html[data-rp-embed="1"] h3 {
    color: #071f1b !important;
    overflow-wrap: break-word;
  }
  /* Dark figures for the light boxes of the light theme; the dark theme paints these boxes dark, where the
     figures keep the theme's own ink (owner, 2026-12-20: «$0» dark on dark in the project card). */
  html[data-rp-embed="1"]:not([data-rp-crm-theme="emerald"]) .kpi-value,
  html[data-rp-embed="1"]:not([data-rp-crm-theme="emerald"]) .project-command-metric strong,
  html[data-rp-embed="1"]:not([data-rp-crm-theme="emerald"]) .project-command-fact strong {
    color: #071f1b !important;
  }
  html[data-rp-embed="1"] .kpi-value,
  html[data-rp-embed="1"] .project-command-metric strong,
  html[data-rp-embed="1"] .project-command-fact strong {
    white-space: nowrap !important;
    overflow-wrap: normal !important;
  }
  html[data-rp-embed="1"] h2,
  html[data-rp-embed="1"] .ops-hero {
    white-space: normal !important;
    max-width: 100%;
  }
  html[data-rp-embed="1"] .ops-hero .grid { min-width: 0 !important; }
  html[data-rp-embed="1"] .card .flex {
    flex-wrap: wrap !important;
    max-width: 100%;
    min-width: 0;
  }
  html[data-rp-embed="1"] .text-gray-500,
  html[data-rp-embed="1"] .text-slate-500 {
    color: #24564a !important;
  }
  html[data-rp-embed="1"] input,
  html[data-rp-embed="1"] select,
  html[data-rp-embed="1"] textarea {
    font-size: 16px !important;
    min-height: 44px;
    max-width: 100%;
  }
  html[data-rp-embed="1"] .btn-primary,
  html[data-rp-embed="1"] .btn-ghost,
  html[data-rp-embed="1"] .btn-danger {
    min-height: 44px;
    white-space: nowrap;
    overflow-wrap: normal;
  }
  html[data-rp-embed="1"] .btn-primary { color: #f7fffb !important; }
  html[data-rp-embed="1"] .ai-agent-launcher { display: none !important; }
  html[data-rp-embed="1"] .project-command-contacts {
    display: grid !important;
    grid-template-columns: repeat(var(--contacts, 4), minmax(0, 1fr));
    width: 100%;
  }
  html[data-rp-embed="1"] .project-command-contact {
    width: auto;
    max-width: none;
    min-height: 52px;
    overflow: visible;
    white-space: normal;
    font-size: 11px;
  }
  /* The compact card makes them 30px; on the phone they are pressed with a thumb. */
  ${CARD} .project-command-contacts .project-command-contact { min-height: 44px !important; }
  html[data-rp-embed="1"] .order-clean-topbar {
    display: grid !important;
    grid-template-columns: auto minmax(0, 1fr) auto !important;
    align-items: center !important;
    gap: 8px;
    width: 100% !important;
    max-width: 100% !important;
    min-width: 0;
  }
  /* Owner, 2026-12-22 (PR 809 screenshots): a percent cap on an auto grid column squeezed «← Проекты» to a
     sliver and the words ran out of the frame. The button keeps its words on one line; the name gives way. */
  html[data-rp-embed="1"] .order-clean-topbar > .btn-ghost { width: auto !important; max-width: none; white-space: nowrap; }
  html[data-rp-embed="1"] .order-clean-heading { min-width: 0 !important; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  html[data-rp-embed="1"] .project-entry-bar { display: grid !important; width: 100%; max-width: 100%; }
  html[data-rp-embed="1"] .project-entry-bar .btn-primary { width: 100%; }
  html[data-rp-embed="1"] .order-clean-topbar {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
  }
  /* Owner, 2026-12-17: two columns squeezed «Следующий шаг» into a strip one letter wide.
     On a phone the next step and «До монтажа осталось» stand one under the other. */
  html[data-rp-embed="1"] .project-feed-top {
    grid-template-columns: minmax(0, 1fr) !important;
  }
  html[data-rp-embed="1"] .project-feed-top > .project-feed-gate { max-width: none !important; }
  html[data-rp-embed="1"] .project-feed-next {
    flex-direction: column !important;
    align-items: stretch !important;
    gap: 6px;
  }
  html[data-rp-embed="1"] .project-feed-next .order-action-card {
    width: 100% !important;
    flex: none !important;
  }
  /* Owner, 2026-12-17: the sizes window «ran around» inside the screen. The finger moves only the
     open window: the page under it and the app around the frame stay still. */
  html[data-rp-embed="1"],
  html[data-rp-embed="1"] body {
    overscroll-behavior: none;
  }
  html[data-rp-embed="1"]:has(.modal-backdrop),
  html[data-rp-embed="1"]:has(.modal-backdrop) body {
    overflow: hidden !important;
  }
  html[data-rp-embed="1"] .modal-content {
    overscroll-behavior: contain;
  }
  html[data-rp-embed="1"] table,
  html[data-rp-embed="1"] .overflow-x-auto {
    display: block;
    max-width: 100%;
    overflow-x: auto;
  }
  html[data-rp-embed="1"] .settings-hub-grid,
  html[data-rp-embed="1"] .grid-cols-2,
  html[data-rp-embed="1"] .grid-cols-3,
  html[data-rp-embed="1"] .grid-cols-4,
  html[data-rp-embed="1"] .md\\:grid-cols-2,
  html[data-rp-embed="1"] .md\\:grid-cols-3,
  html[data-rp-embed="1"] .md\\:grid-cols-4 {
    grid-template-columns: minmax(0, 1fr) !important;
  }
}
/* Field roles now share the CRM shell. Keep content legibility independently
   from the old installer navigation palette. The technical sheet stays a
   light document; the surrounding shell keeps its chosen theme. */
html[data-rp-embed="1"][data-rp-crm-theme="emerald"] body #app > .app-shell.role-measurer :is(.field-section-head h3, h3[data-measurer-pay-head], .field-task-card h3) {
  color: #eaf7f1 !important;
  -webkit-text-fill-color: #eaf7f1 !important;
}
html[data-rp-embed="1"] body #app > .app-shell.role-installer .order-clean-shell .order-clean-stage > .order-clean-stage-head > div > .text-xs {
  color: #0f172a !important;
  -webkit-text-fill-color: #0f172a !important;
}
html[data-rp-embed="1"] body #app > .app-shell.role-installer .order-clean-shell .order-clean-stage-sub {
  color: #475569 !important;
  -webkit-text-fill-color: #475569 !important;
}
html[data-rp-embed="1"] body #app > .app-shell.role-installer .tech-sheet .tech-window > div:first-child {
  background: #fff !important;
  background-color: #fff !important;
}
html[data-rp-embed="1"] body #app > .app-shell.role-installer .tech-sheet svg text[fill="#475569"],
html[data-rp-embed="1"] body #app > .app-shell.role-installer .tech-sheet svg g[stroke="#475569"] text {
  fill: #0f172a !important;
  stroke: none !important;
}
html[data-rp-embed="1"] body #app > .app-shell.role-installer .tech-sheet .tech-window .tag[style*="#d97706" i] {
  color: #92400e !important;
  -webkit-text-fill-color: #92400e !important;
}
html[data-rp-embed="1"] body #app > .app-shell.role-installer .tech-sheet .cut-roll-run-controls button:not(.active) {
  color: #475569 !important;
  -webkit-text-fill-color: #475569 !important;
}
@media (max-width: 767px) {
  /* On the light phone layout the project breadcrumb is on a pale surface,
     not the office's dark desktop strip. Preserve the surface and read the name. */
  html[data-rp-embed="1"]:not([data-rp-crm-theme="emerald"]) body #app > .app-shell.role-measurer .order-clean-topbar .order-clean-heading {
    color: #14362f !important;
    -webkit-text-fill-color: #14362f !important;
  }
  /* Mobile field cards retain their approved light-mint document surface,
     even in the emerald theme. Keep dark ink on that surface. */
  html[data-rp-embed="1"][data-rp-crm-theme="emerald"] body #app > .app-shell.role-measurer .field-task-card h3 {
    color: #14362f !important;
    -webkit-text-fill-color: #14362f !important;
  }
  html[data-rp-embed="1"] body #app > .app-shell.role-installer .tech-sheet .tech-window {
    grid-template-columns: minmax(0, 1fr) !important;
  }
  html[data-rp-embed="1"] body #app > .app-shell.role-installer .tech-sheet :is(.tech-window, .tech-window > div, .tech-window svg) {
    min-width: 0 !important;
    max-width: 100% !important;
  }
}

html[data-rp-embed="1"][data-rp-dialog-only="1"],
html[data-rp-embed="1"][data-rp-dialog-only="1"] body,
html[data-rp-embed="1"][data-rp-dialog-only="1"] body #app { background:transparent !important; }
html[data-rp-embed="1"][data-rp-dialog-only="1"] body #app > .app-shell { display:none !important; }
/* Menus and editable panels use the same surface as the native dialogs. */
html[data-rp-embed="1"] body #app :is(.project-more-menu-body,.hist-sec,.hist-edit-extra,.hist-edit-service,.hist-edit-controls,.project-estimate-kpi,.project-estimate-quick-card,.project-estimate-footer,.rpc-card,.installer-more,.installer-more-row,.iday-card),
html[data-rp-embed="1"] body :is(.modal-content.workspace-modal,.order-workspace-modal-head,.order-workspace-modal-body:not(.hist-page),.estimate-pane .project-estimate-quick) {
  background: var(--rp-panel) !important;
  color: var(--rp-ink) !important;
  border-color: var(--rp-line) !important;
  color-scheme: var(--rp-scheme);
}
html[data-rp-embed="1"] body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer :is(.installer-more,.installer-more-row,.installer-profile-screen input,.installer-profile-screen select,.iday-card),
html[data-rp-embed="1"] body #app :is(.hist-card,.estimate-dialog,.project-more-menu-body,.mm-cs-sketch) :is(select,textarea,input:not([type="checkbox"],[type="radio"],[type="range"])) {
  background-color: var(--rp-control) !important;
  color: var(--rp-ink) !important;
  -webkit-text-fill-color: var(--rp-ink) !important;
  border-color: var(--rp-edge) !important;
  color-scheme: var(--rp-scheme);
}
html[data-rp-embed="1"] body #app :is(.project-estimate-quick-card,.project-estimate-kpi) > :is(span,small,strong:not([class*="text-"])),
html[data-rp-embed="1"] body #app :is(.hist-edit-service,.hist-edit-extra) > summary,
html[data-rp-embed="1"] body #app .project-more-menu-body button {
  color: var(--rp-ink) !important;
  -webkit-text-fill-color: currentColor !important;
}
html[data-rp-embed="1"] body #app .mm-cs-sketch { flex-wrap: wrap; gap: .75rem; }
html[data-rp-embed="1"] .mm-cs-sketch label { display: grid; gap: .35rem; max-width: 100%; }
html[data-rp-embed="1"] .mm-cs-sketch select { min-height: 36px; max-width: 100%; }

`;

export const EMBED_FRAME_SCRIPT = `
    <script>
      (() => {
        if (typeof document.addEventListener === 'function') document.addEventListener('focusin', (event) => {
          const field = event.target;
          if (!field || field.tagName !== 'INPUT') return;
          if (field.type !== 'number' && field.inputMode !== 'decimal' && field.getAttribute('inputmode') !== 'decimal') return;
          try { field.select(); } catch (error) { /* a field that cannot select stays as it is */ }
        });
        window.crmStay = (href) => {
          try {
            if (window.self !== window.top) {
              window.parent.postMessage({ type: 'rp-crm-navigate', href }, window.location.origin);
              return;
            }
          } catch (error) { /* opened on its own */ }
          window.location.href = href;
        };
        let embedded = false;
        try { embedded = window.self !== window.top && /^\\/crm(\\/|$)/.test(window.parent.location.pathname); } catch (error) { embedded = false; }
        if (embedded) document.documentElement.setAttribute('data-rp-embed', '1');
        let hash = '';
        try { hash = String(window.location && window.location.hash || ''); } catch (error) { hash = ''; }
        if (embedded && /^#\\/ai\\/?$/.test(hash)) document.documentElement.setAttribute('data-rp-embed-ai', '1');
        // Owner, 2026-12-26: the sizes window «чтобы открывалось на весь экран». Inside /crm the frame stands between
        // the menu and the bars of the new interface, so while that window is open its box covers them too
        // (data-rp-full, app/crm/crm.css).
        if (embedded && typeof MutationObserver === 'function' && document.body) {
          const cover = () => {
            try {
              const box = window.frameElement && window.frameElement.parentElement;
              const full = Boolean(document.querySelector('.mm-full-backdrop'));
              if (box && box.hasAttribute('data-rp-full') !== full) box.toggleAttribute('data-rp-full', full);
            } catch (error) { /* the frame is leaving */ }
          };
          new MutationObserver(cover).observe(document.body, { childList: true, subtree: true });
        }
        // One project, one address: a project opened here (from a client, the calendar, a lead…) moves the
        // new interface to /crm/projects/<id>, and leaving the card returns it to the list of projects, so a
        // card never opens inside another screen as a second card (Owner, 2026-12-08).
        if (embedded && typeof window.addEventListener === 'function') {
          let sent = '', sentAt = 0;
          const go = (href) => {
            // Leaving the card can be seen twice (its address and its screen): one move is enough.
            if (href === sent && Date.now() - sentAt < 1500) return;
            sent = href; sentAt = Date.now();
            try { window.parent.postMessage({ type: 'rp-crm-navigate', href }, window.location.origin); } catch (error) { /* the frame is leaving */ }
          };
          // Back to the list only once the change made in the card is on the server: the list reads the server, so
          // a project just archived would otherwise still be shown there (review of PR 709). Never waits forever.
          // A calendar return is different from navigating to a legacy list: do not
          // expose the old page while the asynchronous save / outer router is pending.
          let calendarReturning = false;
          const goCalendarSaved = async (href) => {
            if (calendarReturning) return;
            calendarReturning = true;
            let from = '', originalHash = '';
            try { from = String(window.parent.location.pathname || ''); originalHash = String(window.location.hash || ''); } catch (_) {}
            if (!/^#\\/order\\//.test(originalHash)) originalHash = '#/order/' + from.split('/').filter(Boolean).pop();
            const stillHere = () => { try { return String(window.parent.location.pathname || '') === from; } catch (_) { return false; } };
            let cover = null;
            if (document.body && typeof document.createElement === 'function') {
              cover = document.createElement('div');
              cover.setAttribute('data-rp-calendar-return', '1');
              cover.setAttribute('role', 'status');
              cover.textContent = 'Сохраняю изменения…';
              cover.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;background:#edf3ef;color:#12302a;font:600 15px system-ui;text-align:center;';
              if (document.documentElement.getAttribute('data-rp-crm-theme') === 'emerald') { cover.style.background='#0c362f'; cover.style.color='#e7f6ef'; }
              document.body.appendChild(cover);
            }
            const cleanup = () => { cover?.remove(); calendarReturning = false; };
            try {
              if (typeof window.cloudHasPendingChanges === 'function' && window.cloudHasPendingChanges()) {
                if (typeof window.cloudPersistConfirmed !== 'function') throw new Error('save unavailable');
                let timer;
                try {
                  const ok = await Promise.race([window.cloudPersistConfirmed(), new Promise(resolve => { timer = setTimeout(() => resolve(false), 8000); })]);
                  if (ok !== true) throw new Error('save not confirmed');
                } finally { if (timer) clearTimeout(timer); }
              }
              if (!stillHere()) { cleanup(); return; }
              if (cover) cover.textContent = 'Открываю календарь…';
              go(href);
              // The parked frame is reused on the next project. Remove its cover
              // only when the outer native route actually changes or navigation fails.
              const deadline = Date.now() + 10000;
              const finish = () => {
                if (!stillHere() || Date.now() >= deadline) { cleanup(); return; }
                setTimeout(finish, 100);
              };
              finish();
            } catch (error) {
              if (stillHere() && originalHash && String(window.location.hash || '') !== originalHash) {
                try { window.location.replace(originalHash); } catch (_) {}
              }
              cleanup();
              if (stillHere() && typeof window.alert === 'function') window.alert('Изменения ещё не сохранены. Повторите выход после сохранения.');
            }
          };
          const goSaved = (href) => {
            if (/^\\/crm\\/calendar(?:\\?|$)/.test(href)) return goCalendarSaved(href);
            let wait = null;
            try {
              if (typeof window.cloudHasPendingChanges === 'function' && window.cloudHasPendingChanges() && typeof window.cloudPersistConfirmed === 'function') wait = window.cloudPersistConfirmed();
            } catch (error) { wait = null; }
            if (!wait || typeof wait.then !== 'function') return go(href);
            let done = false;
            const once = () => { if (!done) { done = true; go(href); } };
            wait.then(once, once);
            setTimeout(once, 8000);
          };
          const onProjectPage = () => { try { return /^\\/crm\\/projects\\/[^/]+\\/?$/.test(String(window.parent.location.pathname || '')); } catch (error) { return false; } };
          // Close returns to the screen the card was opened from. The old handler always sent the person to the kanban.
          const returnHref = () => {
            try {
              const raw = new URLSearchParams(String(window.parent.location.search || '')).get('returnTo') || '';
              const decoded = decodeURIComponent(raw);
              if (/^\\/crm(?:\\/[A-Za-z0-9_%.-]+)*\\/?(?:\\?[A-Za-z0-9_.=&%-]*)?$/.test(decoded) && !/^\\/crm\\/projects\\/[^/]+/.test(decoded.split('?')[0])) return decoded;
            } catch (error) { /* stay with the list */ }
            return window.__RP_FIELD_ROLE__ ? (window.__RP_FIELD_ROLE__ === 'installer' ? '/crm/section/jobs' : '/crm') : '/crm/projects';
          };
          // Capture the explicit Back before the old onclick can replace the project
          // with its orders/calendar screen. The normal browser Back and other
          // sources retain their own navigation.
          if (typeof document.addEventListener === 'function') document.addEventListener('click', (event) => {
            const target = event.target;
            if (!target || typeof target.closest !== 'function' || !target.closest('.order-clean-back') || !onProjectPage()) return;
            const href = returnHref();
            if (!/^\\/crm\\/calendar(?:\\?|$)/.test(href)) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            void goCalendarSaved(href);
          }, true);
          window.addEventListener('hashchange', () => {
            // The agent has its own address in the one frame (/crm/agent → #/ai): alone on the page while there,
            // closed again when the frame moves on, so a section never opens with the agent over it.
            const root = document.documentElement;
            if (/^#\\/ai\\/?$/.test(String(window.location.hash || ''))) root.setAttribute('data-rp-embed-ai', '1');
            else if (typeof root.hasAttribute === 'function' && root.hasAttribute('data-rp-embed-ai')) {
              root.removeAttribute('data-rp-embed-ai');
              try { if (typeof state !== 'undefined' && state.aiSidebarOpen && typeof toggleAiSidebar === 'function') toggleAiSidebar(); } catch (error) { /* the CRM is still starting */ }
            }
            let path = '';
            try { path = String(window.parent.location.pathname || ''); } catch (error) { return; }
            const now = String(window.location.hash || '');
            const order = now.match(/^#\\/order\\/([^/]+)(\\/edit|\\/card)?\\/?$/);
            if (order) {
              if (order[2] === '/edit') return;
              let id = '';
              try { id = decodeURIComponent(order[1]); } catch (error) { return; }
              const href = '/crm/projects/' + encodeURIComponent(id) + String(window.parent.location.search || '');
              if (path + String(window.parent.location.search || '') !== href) go(href);
              return;
            }
            if (/^\\/crm\\/projects\\/[^/]+\\/?$/.test(path) && /^#?\\/?$/.test(now)) goSaved(returnHref());
          });
          // Some ways out of the card change no address (the plain edit's «Закрыть» clears it with
          // replaceState and draws the list). The screen itself tells: the card was open and now is not.
          if (typeof MutationObserver === 'function' && document.body) {
            let wasCard = false;
            new MutationObserver(() => {
              // The agent itself moved on (its «open the tasks», «open the order»): show that screen, not an empty page.
              const root = document.documentElement;
              try {
                if (root.hasAttribute('data-rp-embed-ai') && typeof state !== 'undefined' && state.aiSidebarOpen === false) root.removeAttribute('data-rp-embed-ai');
              } catch (error) { /* the CRM is still starting */ }
              const view = document.querySelector('.app-shell')?.getAttribute('data-view') || '';
              if (view === 'orderDetails') { wasCard = true; return; }
              if (!wasCard || !view) return;
              wasCard = false;
              if (onProjectPage()) goSaved(returnHref());
            }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-view'] });
          }
        }
      })();
    </script>`;

export const EMBED_FRAME_HTML = `<style id="rolanpro-embed-frame">${EMBED_FRAME_CSS}</style><style id="rolanpro-embed-look">${EMBED_LOOK_CSS}</style>${EMBED_FRAME_SCRIPT}`;

/**
 * Nothing of the working CRM is painted until its whole page — the new look included — has been read.
 *
 * Owner, 2026-12-10: «бывает подгружается старый … на всех периодически»; 2026-12-11: «новый дизайн наложил
 * поверх старого … при открытии карты подгружается старый дизайн, а потом новый — убери срочно».
 *
 * The working CRM draws its last copy saved on this device the moment its own script runs, and that script is
 * far above the end of the ~3 MB page where the new look (design-theme, pulse-theme, interface-layer) and the
 * embed mode are added. So every load of the page showed the previous look until the end of the page arrived:
 * inside the frame of /crm (a new release, «Назад», a slow connection) and opened directly — which is how a
 * project card opens (/crm/projects/<id> → /legacy-crm?workspace=project).
 *
 * From the first line of <head>: the page is kept hidden (`data-rp-boot`) until DOMContentLoaded, on the ground
 * colour of the new look, in both cases; inside /crm the embed mode and its rules are also set from the start,
 * so the old menu is never there. A 10 s safety shows the page whatever happens.
 */
export const EMBED_FRAME_HEAD_HTML = `<style id="rolanpro-embed-look-early">${EMBED_LOOK_CSS}</style><style id="rolanpro-embed-frame-early">${EMBED_FRAME_CSS}
html[data-rp-boot="1"] body { visibility: hidden !important; }
html[data-rp-boot="1"]:not([data-rp-embed]) { background: #EDF3EF; }
html[data-rp-boot="1"][data-rp-crm-theme="emerald"]:not([data-rp-embed]) { background: #0c362f; }
</style>
<script id="rolanpro-embed-frame-early-script">
(() => {
  const root = document.documentElement;
  root.setAttribute('data-rp-boot', '1');
  // Shown once the whole page, its new look included, has been read; never hidden for good if something fails.
  const show = () => root.removeAttribute('data-rp-boot');
  if (typeof document.addEventListener === 'function') document.addEventListener('DOMContentLoaded', show, { once: true });
  setTimeout(show, 10000);
  let embedded = false;
  try { embedded = window.self !== window.top && /^\\/crm(\\/|$)/.test(window.parent.location.pathname); } catch (error) { embedded = false; }
  if (!embedded) return;
  root.setAttribute('data-rp-embed', '1');
  let hash = '';
  try { hash = String(window.location && window.location.hash || ''); } catch (error) { hash = ''; }
  if (/^#\\/ai\\/?$/.test(hash)) root.setAttribute('data-rp-embed-ai', '1');
})();
</script>`;
