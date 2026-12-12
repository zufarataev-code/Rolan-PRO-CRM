import { directCrmWorkspaceEnabled } from "@/features/legacy-crm/working-ui-address";

/**
 * The owner's «Кабинет проекта» example (2026-11-17) as ONE interface layer for
 * every tab of the CRM: a light green-tinted ground, white rounded cards with a
 * soft shadow, a light glass menu with a green marker on the active item, a
 * glass top bar with a serif page title, green gradient primary buttons, calm
 * rounded inputs, pill-shaped chips.
 *
 * Owner, 2026-11-17: «то дизайнерское и интерфейсное решение должно быть
 * реализовано в нашей CRM … без изменения нашей логики … всё в едином слое».
 * So this is presentation only. No section, calculation, status, role or
 * layout grid is changed, and nothing is hidden. Meaning colours (status
 * chips, direction colours, the entity colour code) stay as they are.
 *
 * It is injected last, after the canvas theme (design-theme.ts) and the
 * «Пульс» theme (pulse-theme.ts), and re-colours their tokens. It applies to
 * every role. The light/emerald control still changes the palette, not the interface.
 */
import { LIVING_GLASS_HTML } from "./living-glass";
import { LEGACY_THEME_CONTROLS_HTML } from "./theme-controls";

const ON = 'html:not([data-rp-style="classic"])';
const SHELL = `${ON} body .app-shell`;

const FONTS =
  '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@600;700&display=swap">';

export const INTERFACE_LAYER_CSS = `
${ON} {
  --rp-blue: #178A52;
  --rp-cyan: #34BD79;
  --rp-gradient: linear-gradient(135deg, #34BD79, #178A52);
  --rp-ground: radial-gradient(1100px 620px at 100% -12%, rgba(52,189,121,.20), transparent 60%),
    radial-gradient(900px 700px at -12% 112%, rgba(90,170,200,.14), transparent 62%),
    linear-gradient(180deg, #F4F8F5, #EDF3EF);
  --rp-hero: radial-gradient(460px 280px at 108% -12%, rgba(52,189,121,.55), transparent 70%),
    radial-gradient(340px 240px at -12% 125%, rgba(23,138,82,.5), transparent 70%),
    linear-gradient(135deg, #1B4634 0%, #0B2018 100%);
  --rp-card-shadow: 0 1px 2px rgba(16,60,38,.05), 0 10px 28px -16px rgba(16,60,38,.22);
  --rp-card-shadow-hover: 0 2px 4px rgba(16,60,38,.06), 0 18px 36px -18px rgba(16,60,38,.34);
  --rp-line: #DFEAE3;
  --rp-input: #F3F8F5;
  --brand-blue: #178A52;
  --brand-blue-dark: #0F6B3E;
  --brand-accent: #34BD79;
  --brand-light: #E8F5EE;
  --bg: #EFF4F1;
  --border: #DFEAE3;
  --text: #11261B;
  --text-muted: #5F7468;
  --rpx-display: 'Cormorant Garamond', Georgia, 'Times New Roman', serif;
  --rpx-glass: rgba(255,255,255,.80);
  --rpx-sunk: rgba(16,60,38,.045);
}
${ON} body { background: #EDF3EF; color: var(--text); }
${SHELL} {
  --radius: 14px; --radius-sm: 10px; --radius-lg: 16px;
  --rp-ground: radial-gradient(1100px 620px at 100% -12%, rgba(52,189,121,.20), transparent 60%),
    radial-gradient(900px 700px at -12% 112%, rgba(90,170,200,.14), transparent 62%),
    linear-gradient(180deg, #F4F8F5, #EDF3EF);
  --rp-input: #F3F8F5;
  --rp-gradient: linear-gradient(135deg, #34BD79, #178A52);
  --rp-line: #DFEAE3;
}

/* Menu: a light glass card, as in the example. */
${SHELL} .app-sidebar {
  background: var(--rpx-glass);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  border-right: 1px solid var(--rp-line);
  box-shadow: 8px 0 28px -22px rgba(16,60,38,.35);
  color: var(--text);
}
${SHELL} .app-sidebar::before,
${SHELL} .app-sidebar::after { display: none; }
${SHELL} .sidebar-brand { border-bottom-color: var(--rp-line); }
${SHELL} .sidebar-brand .text-slate-400 { color: var(--text-muted); }
${SHELL} .sidebar-logo-panel { background: transparent; box-shadow: none; }
${SHELL} .app-sidebar .border-slate-700 { border-color: var(--rp-line); }
${SHELL} .app-sidebar .nav-item {
  color: var(--text-muted);
  border-radius: 10px !important;
  margin: 0 2px;
}
${SHELL} .app-sidebar .nav-item:hover { background: var(--rpx-sunk); color: var(--text); }
${SHELL} .app-sidebar .nav-item.active {
  background: rgba(23,138,82,.10);
  color: var(--text);
  box-shadow: inset 3px 0 0 #1C9A5C, inset 0 0 0 1px rgba(23,138,82,.14);
}
${SHELL} .app-sidebar .nav-item.active .nav-icon { color: #178A52; }
${SHELL} .sidebar-user { background: var(--rpx-sunk); border-color: var(--rp-line); border-radius: 12px; color: var(--text); }
${SHELL} .sidebar-user .text-slate-400,
${SHELL} .sidebar-user-meta > :last-child { color: var(--text-muted); }
${SHELL} .sidebar-avatar { background: var(--rp-gradient); border-radius: 10px; color: #fff; }
${SHELL} .sidebar-toggle-btn { background: var(--rpx-sunk); border-color: var(--rp-line); color: var(--text-muted); border-radius: 10px; }
${SHELL} .app-sidebar input,
${SHELL} .app-sidebar select { background-color: #fff; border-color: var(--rp-line); color: var(--text); }

/* Top bar: glass, with the page title in the display face. */
${SHELL} .app-topbar {
  background: var(--rpx-glass);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  border-bottom: 1px solid var(--rp-line);
}
${SHELL} .topbar-eyebrow { color: var(--text-muted); }
${SHELL} .topbar-title h1 { font-family: var(--rpx-display); font-weight: 700; font-size: 26px; letter-spacing: 0; color: var(--text); }
${SHELL} .topbar-search input { border-radius: 12px !important; border-color: var(--rp-line); background: #fff; box-shadow: none; }
${SHELL} .topbar-icon-btn { border-radius: 10px; border-color: var(--rp-line); }
${SHELL} .topbar-user-pill { border-radius: 12px; border-color: var(--rp-line); background: #fff; }

/* Surfaces: white rounded cards with a soft shadow. */
${SHELL} :is(.card, .pw-panel, .pw-funnel, .orders-command-panel, .calendar-toolbar, .dispatch-workspace, .calendar-month-workspace) {
  border-radius: 14px !important;
  border-color: var(--rp-line);
  box-shadow: var(--rp-card-shadow);
}
${SHELL} .card:hover { box-shadow: var(--rp-card-shadow-hover); }
${SHELL} :is(.pw-today-head h2, .pw-panel-head h3, .calendar-period-title) { font-family: var(--rpx-display); font-weight: 700; letter-spacing: 0; }
${SHELL} .pw-today-kicker { color: #178A52; }

/* Every tab uses the same corner scale, whatever the screen calls its blocks. */
${SHELL} .app-content :is([class*="card"], [class*="panel"], [class*="tile"]):not([class*="kanban-card-main"]) { border-radius: 12px !important; }
${SHELL} .app-content :is([class*="kpi"], [class*="summary"], [class*="stage-chip"], [class*="stage-pill"], [class*="-step"]):not([class*="bar"]):not(svg) { border-radius: 10px !important; }
${ON} body:has(.app-shell) :is(.app-content, .modal-content) .rounded { border-radius: 8px; }
${ON} body:has(.app-shell) :is(.app-content, .modal-content) :is(.rounded-md, .rounded-lg) { border-radius: 10px; }
${ON} body:has(.app-shell) :is(.app-content, .modal-content) .rounded-xl { border-radius: 12px; }
${ON} body:has(.app-shell) :is(.app-content, .modal-content) :is(.rounded-2xl, .rounded-3xl) { border-radius: 14px; }

/* Buttons, inputs, chips. */
${SHELL} .btn-primary,
${ON} body:has(.app-shell) .modal-content .btn-primary {
  background: var(--rp-gradient) !important;
  border-radius: 10px !important;
  box-shadow: 0 10px 22px -14px rgba(23,138,82,.9);
}
${SHELL} .btn-ghost,
${ON} body:has(.app-shell) .modal-content .btn-ghost { border-radius: 10px !important; border-color: var(--rp-line); }
${SHELL} .btn-ghost:hover { background: #E8F5EE; border-color: rgba(23,138,82,.2); }
${SHELL} .btn-danger { border-radius: 10px !important; }
${SHELL} :is(input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]), select, textarea),
${ON} body:has(.app-shell) .modal-content :is(input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]), select, textarea) {
  border-radius: 10px !important;
  border-color: var(--rp-line);
}
${ON} body :is(input, select, textarea):focus { border-color: #34BD79; box-shadow: 0 0 0 3px rgba(52,189,121,.22); }
${SHELL} :is(button, input, select, textarea):focus-visible { outline-color: #34BD79; }
${SHELL} :is(.tag, .status-badge, .chip) { border-radius: 999px !important; }
${ON} body:has(.app-shell) .modal-content { border-radius: 16px !important; box-shadow: 0 30px 80px -30px rgba(8,26,18,.55); }
${ON} body .modal-backdrop { background: rgba(8,26,18,.40); }

/* Switches (period, mode, role): one shape everywhere. */
${SHELL} :is([class*="-toggle"], [class*="-switch"]):has(> button) {
  border-radius: 12px !important;
  border-color: var(--rp-line);
  background: var(--rpx-sunk);
  padding: 3px;
}
${SHELL} :is([class*="-toggle"], [class*="-switch"]) > button { border-radius: 9px !important; }
${SHELL} :is([class*="-toggle"], [class*="-switch"]) > button.active { background: var(--rp-gradient) !important; color: #fff !important; box-shadow: none; }

/* Projects: totals, funnel columns and project cards. */
${SHELL} .orders-kpi-card { border-radius: 14px !important; border-color: var(--rp-line); background: #fff; box-shadow: var(--rp-card-shadow); }
${SHELL} .kanban-column { border-radius: 14px !important; border-color: var(--rp-line); background: rgba(255,255,255,.62); overflow: hidden; }
${SHELL} :is(.kanban-card, .kanban-card-main) { border-radius: 12px !important; }
${SHELL} .kanban-card { box-shadow: var(--rp-card-shadow); }

/* «Пульс бизнеса». */
${ON} body .pulse-dashboard { color: var(--text); }
${ON} body .pulse-heading h2 { font-family: var(--rpx-display); font-weight: 700; font-size: 36px; letter-spacing: 0; }
${ON} body .pulse-heading > span,
${ON} body .pulse-heading p { color: var(--text-muted); }
${ON} body .pulse-period { border-radius: 12px; border-color: var(--rp-line); background: var(--rpx-sunk); padding: 3px; overflow: hidden; }
${ON} body .pulse-period button { border-radius: 9px !important; color: var(--text-muted); }
${ON} body .pulse-period button.active { background: var(--rp-gradient); color: #fff; }
${ON} body .pulse-revenue { border-radius: 14px; border-color: var(--rp-line); box-shadow: var(--rp-card-shadow); }
${ON} body .pulse-total { color: #178A52; font-family: var(--rpx-display); letter-spacing: 0; }
${ON} body .pulse-metric { border-radius: 12px !important; }
${ON} body .pulse-metric:hover { background: var(--rpx-sunk); }
${ON} body .pulse-report-link { background: var(--rp-gradient); border-radius: 12px !important; }
${ON} body .pulse-chart i,
${ON} body .pulse-chart .pulse-bar { background: var(--rp-gradient); border-radius: 6px 6px 2px 2px; }

/* Calendar. */
${SHELL} .calendar-nav-button { border-radius: 10px; color: #178A52; }
${SHELL} .calendar-nav-button:hover,
${SHELL} .calendar-nav-button:focus-visible { border-color: rgba(23,138,82,.28); background: #E8F5EE; }
${SHELL} .calendar-mode-switch { border-radius: 12px; }
${SHELL} .calendar-mode-switch button { border-radius: 9px !important; }
${SHELL} .calendar-mode-switch button.active { background: var(--rp-gradient); box-shadow: none; }
${SHELL} .dispatch-week-head .today,
${SHELL} .calendar-month-cell.today { background: rgba(52,189,121,.11); color: #178A52; }
${SHELL} .calendar-month-cell.today { box-shadow: inset 0 0 0 2px rgba(52,189,121,.55); }
${SHELL} .dispatch-day-column.today { background-color: rgba(52,189,121,.05); }
${SHELL} :is(.calendar-event-card, .dispatch-event) { border-radius: 10px !important; }

/* Brand blue of the old look, where screens name it through utility classes.
   Tints (-50, -100) are left alone: status chips use them for meaning. */
${SHELL} :is(.bg-blue-600, .bg-blue-700, .bg-sky-600) { background-color: #178A52 !important; }
${SHELL} :is(.hover\\:bg-blue-700:hover, .hover\\:bg-blue-800:hover) { background-color: #0F6B3E !important; }
${SHELL} :is(.border-blue-600, .border-blue-500) { border-color: #1C9A5C !important; }

/* Phone header: the same deep green as the hero blocks. */
${ON} body .pulse-mobile-header { background: linear-gradient(135deg, #1B4634 0%, #0B2018 100%) !important; }
${ON} body .pulse-mobile-header button { border-radius: 10px !important; }

/* Phone dock. */
${ON} body .mobile-primary-nav { background: rgba(255,255,255,.90); border-top-color: var(--rp-line); box-shadow: 0 -10px 30px -16px rgba(16,60,38,.3); }
${ON} body .mobile-primary-nav button { color: var(--text-muted); border-radius: 12px !important; }
${ON} body .mobile-primary-nav button.active { color: #178A52; }
${ON} body .mobile-fab { border-radius: 14px !important; background: var(--rp-gradient); box-shadow: 0 14px 28px -10px rgba(23,138,82,.9), 0 0 0 5px #F4F8F5; }

.rolanpro-style-toggle { display: block; width: 100%; margin-top: 6px; padding: 6px 10px; border: 0; background: none; font-size: 11.5px; font-weight: 600; color: inherit; opacity: .6; text-align: left; white-space: nowrap; cursor: pointer; }
.rolanpro-style-toggle:hover { opacity: 1; text-decoration: underline; }
.sidebar-collapsed .rolanpro-style-toggle { display: none; }
`;

// Clear the retired mode on upgraded tabs; don't create links to a second look.
export const INTERFACE_LAYER_SCRIPT = `<script>
  (() => {
    try { localStorage.removeItem('rp_style_panorama_v1'); localStorage.removeItem('rp_project_cabinet'); } catch (_) {}
    document.documentElement.removeAttribute('data-rp-style');
  })();
</script>`;

const DIRECT_WORKSPACE_HTML = `<style id="rolanpro-direct-workspace">
html:not([data-rp-style="classic"]) body .app-shell {
  --rp-single-surface: #0c362f;
  --rp-single-chrome: #0b2825;
  --rp-single-text: #f2fff8;
  --rp-single-line: #3a7b68;
  --rp-single-icon-teal: #baf5d8;
  --rp-single-icon-teal-bg: #235746;
  --rp-single-icon-blue: #bfe9ff;
  --rp-single-icon-blue-bg: #184b69;
  --rp-single-icon-amber: #ffe6a7;
  --rp-single-icon-amber-bg: #614114;
  --rp-single-icon-violet: #eedcff;
  --rp-single-icon-violet-bg: #49376d;
  --rp-single-avatar-green: #21795b;
  background: transparent;
}
html[data-rp-crm-theme="light"]:not([data-rp-style="classic"]) body .app-shell {
  --rp-single-surface: #f2fbf5;
  --rp-single-chrome: #dcefe3;
  --rp-single-text: #103a29;
  --rp-single-line: #6ba591;
  --rp-single-icon-teal: #075b44;
  --rp-single-icon-teal-bg: #d9f0e8;
  --rp-single-icon-blue: #075083;
  --rp-single-icon-blue-bg: #deefff;
  --rp-single-icon-amber: #714307;
  --rp-single-icon-amber-bg: #ffedc3;
  --rp-single-icon-violet: #53318b;
  --rp-single-icon-violet-bg: #eee4ff;
  --rp-single-avatar-green: #17624e;
}
html:not([data-rp-style="classic"]) body:has(#app > .app-shell) {
  --rp-workspace-canvas: linear-gradient(125deg, rgba(8, 39, 35, .66), rgba(8,39,35,.28)),
    url('/brand/crm-panoramic-reference.webp') center center / cover no-repeat;
  background: var(--rp-workspace-canvas) !important;
  background-attachment: fixed !important;
}
html[data-rp-crm-theme="light"]:not([data-rp-style="classic"]) body:has(#app > .app-shell) {
  --rp-workspace-canvas: linear-gradient(125deg, rgba(229, 245, 232, .44), rgba(244,255,249,.14)),
    url('/brand/crm-panoramic-reference.webp') center center / cover no-repeat;
}
html:not([data-rp-style="classic"]) .app-shell .app-topbar {
  background: var(--rp-single-chrome);
  color: var(--rp-single-text);
  border-bottom: 1px solid var(--rp-single-line);
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
  border-radius: 0;
}
html:not([data-rp-style="classic"]) .app-shell .app-content :is(.card,.order-clean-shell) {
  border-radius: 0 !important;
  --rp-card-shadow: 0 8px 24px rgb(1 34 20 / .22);
}
html:not([data-rp-style="classic"]) .app-shell :is(.topbar-icon-btn,.nav-icon) { isolation: isolate; }
html:not([data-rp-style="classic"]) .app-shell .app-sidebar .nav-item > .nav-icon {
  display: inline-grid;
  place-items: center;
  flex: 0 0 32px;
  width: 32px;
  height: 32px;
  border-radius: 6px;
  color: var(--rp-nav-icon-fg, var(--rp-single-icon-teal));
  background: var(--rp-nav-icon-bg, var(--rp-single-icon-teal-bg));
}
html:not([data-rp-style="classic"]) .app-shell .app-sidebar .nav-item:is([onclick*="'leads'"],[onclick*="'clients'"],[onclick*="'calendar'"],[onclick*="'coldcalls'"],[onclick*="'measurements'"]) {
  --rp-nav-icon-fg: var(--rp-single-icon-blue);
  --rp-nav-icon-bg: var(--rp-single-icon-blue-bg);
}
html:not([data-rp-style="classic"]) .app-shell .app-sidebar .nav-item:is([href="/legacy-crm/control-center"],[onclick*="'tasks'"],[onclick*="'payroll'"],[onclick*="'paymentsdue'"],[onclick*="'accounting'"]) {
  --rp-nav-icon-fg: var(--rp-single-icon-amber);
  --rp-nav-icon-bg: var(--rp-single-icon-amber-bg);
}
html:not([data-rp-style="classic"]) .app-shell .app-sidebar .nav-item:is([onclick*="'orders'"],[onclick*="'canonicalProjects'"],[onclick*="'proposals'"],[onclick*="'quickEntry'"],[onclick*="'installations'"]) {
  --rp-nav-icon-fg: var(--rp-single-icon-violet);
  --rp-nav-icon-bg: var(--rp-single-icon-violet-bg);
}
html[data-rp-crm-theme="emerald"]:not([data-rp-style="classic"]) .app-shell .app-sidebar .nav-item.active {
  background: #173a30;
}
html[data-rp-crm-theme="emerald"]:not([data-rp-style="classic"]) .app-shell .app-sidebar .nav-item.active .nav-label {
  color: #b9f568;
}
html:not([data-rp-style="classic"]) .app-shell .topbar-icon-btn[aria-label^="Входящие сообщения"],
html:not([data-rp-style="classic"]) .app-shell .topbar-icon-btn[onclick*="markAllRead"] {
  color: var(--rp-single-icon-amber);
  border-color: currentColor;
  background: var(--rp-single-icon-amber-bg);
}
html:not([data-rp-style="classic"]) .app-shell .topbar-icon-btn[aria-label^="Входящие сообщения"] {
  color: var(--rp-single-icon-blue);
  border-color: currentColor;
  background: var(--rp-single-icon-blue-bg);
}
html:not([data-rp-style="classic"]) .app-shell :is(.nav-item,.topbar-icon-btn) {
  transition: background-color .14s ease, color .14s ease;
}
@media(prefers-reduced-motion: reduce) {
  html:not([data-rp-style="classic"]) .app-shell :is(.nav-item,.topbar-icon-btn) { transition: none; }
}
html:not([data-rp-style="classic"]) .app-shell .sidebar-user { display: none; }
html:not([data-rp-style="classic"]) .app-shell .topbar-actions button[onclick="logout()"] { display: none; }
html:not([data-rp-style="classic"]) .app-shell .topbar-user-pill {
  display: inline-flex; align-items: center; gap: .45rem; min-width: 0;
  padding: 0;
  border: 0;
  box-shadow: none;
  color: var(--rp-single-text);
  background: transparent;
}
html:not([data-rp-style="classic"]) .app-shell .crm-topbar-avatar {
  display: inline-grid; place-items: center; position: relative;
  flex: 0 0 30px; width: 30px; height: 30px; overflow: hidden;
  color: #fff; background: var(--rp-single-avatar-green);
  border: 0; padding: 0; border-radius: 0; box-shadow: none;
  font-size: 12px; font-weight: 800;
}
html:not([data-rp-style="classic"]) .app-shell .crm-topbar-portrait {
  position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block;
  border: 0; border-radius: 0;
}
html:not([data-rp-style="classic"]) .app-shell .crm-topbar-user-name {
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
@media (max-width: 840px) {
  html:not([data-rp-style="classic"]) .app-shell:is(.role-measurer,.role-installer) .topbar-actions:has(.crm-topbar-avatar) {
    display: flex;
  }
  html:not([data-rp-style="classic"]) .app-shell:is(.role-measurer,.role-installer) .topbar-actions:has(.crm-topbar-avatar) > :not(.topbar-user-pill) {
    display: none;
  }
}
html:not([data-rp-style="classic"]) .app-shell :is(a,button):focus-visible { outline: 2px solid #33b981; outline-offset: 3px; }
@media(max-width: 700px) {
  html:not([data-rp-style="classic"]) body:has(#app > .app-shell) { background-attachment: scroll !important; }
  html:not([data-rp-style="classic"]) .app-shell .topbar-user-pill { max-width: 120px; }
}
</style>`;

export const INTERFACE_LAYER_HTML = `${FONTS}<style id="rolanpro-interface-layer">${INTERFACE_LAYER_CSS}</style>${LIVING_GLASS_HTML}${INTERFACE_LAYER_SCRIPT}${LEGACY_THEME_CONTROLS_HTML}${directCrmWorkspaceEnabled() ? DIRECT_WORKSPACE_HTML : ""}`;
