/**
 * Installer cabinet look. Owner, 2026-12-23: the installer phone screen was too
 * dark, with a heavy overlay and a gradient band. The cabinet keeps the ocean
 * interior, brighter emerald cards, and neon mint edges. Logic stays in the
 * working CRM.
 */
export const INSTALLER_CABINET_CSS = `
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer {
  background:
    linear-gradient(180deg, rgb(214 236 226 / .28), rgb(186 220 208 / .16)),
    url("/brand/bg-ocean-1280.webp") center / cover fixed no-repeat !important;
  color: #F7FFFB !important;
  font-family: "Wix Madefor Display", Inter, system-ui, sans-serif !important;
}
@media (min-width: 1024px) {
  html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer {
    background:
      linear-gradient(180deg, rgb(214 236 226 / .28), rgb(186 220 208 / .16)),
      url("/brand/bg-ocean-2560.webp") center / cover fixed no-repeat !important;
  }
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .app-topbar {
  position: sticky !important;
  top: 0 !important;
  z-index: 40 !important;
  display: grid !important;
  grid-template-columns: auto minmax(0, 1fr) auto !important;
  align-items: center !important;
  gap: 8px !important;
  padding: 8px 10px !important;
  background: #002024 !important;
  color: #F4FFF9 !important;
  border-bottom: 1px solid rgb(143 208 180 / .55) !important;
  box-shadow: none !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .app-topbar,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .app-topbar * {
  color: #F4FFF9 !important;
  -webkit-text-fill-color: #F4FFF9 !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .topbar-title {
  background: url("/brand/rolanpro-logo-on-dark.svg") left center / contain no-repeat !important;
  min-height: 28px;
  min-width: 7.4rem;
  overflow: hidden !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .topbar-title * { display: none !important; }
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .topbar-search input {
  background: #0d2821 !important;
  color: #F4FFF9 !important;
  -webkit-text-fill-color: #F4FFF9 !important;
  border: 1px solid #8FD0B4 !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .topbar-actions > *:not(.topbar-user-pill):not(.phone-search-toggle):not([aria-label^="Уведомления"]):not([aria-label^="Входящие сообщения"]) {
  display: none !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .topbar-user-pill,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .topbar-actions > [aria-label^="Уведомления"],
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .topbar-actions > [aria-label^="Входящие сообщения"] {
  display: inline-flex !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .phone-search-toggle {
  display: none !important;
}
@media (max-width: 767px) {
  html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .phone-search-toggle {
    display: inline-flex !important;
  }
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .topbar-user-pill {
  max-width: 12rem !important;
  width: auto !important;
  background: transparent !important;
  border: 0 !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .rolanpro-top-user-avatar,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .topbar-avatar {
  width: 40px !important;
  height: 40px !important;
  border-radius: 50% !important;
  background: #0d3a32 !important;
  border: 1px solid #8FD0B4 !important;
  color: #8FD0B4 !important;
  -webkit-text-fill-color: #8FD0B4 !important;
  overflow: hidden !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .rolanpro-top-user-avatar img,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .topbar-avatar img {
  width: 100% !important;
  height: 100% !important;
  object-fit: cover !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .rolanpro-top-user-meta,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .topbar-user-lines {
  display: flex !important;
  flex-direction: column !important;
  min-width: 0;
  max-width: 7.6rem;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .rolanpro-top-user-name,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .topbar-user-lines b {
  color: #F4FFF9 !important;
  -webkit-text-fill-color: #F4FFF9 !important;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .rolanpro-top-user-role,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .topbar-user-lines small {
  color: #8FD0B4 !important;
  -webkit-text-fill-color: #8FD0B4 !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .app-content {
  background: transparent !important;
  padding-top: .85rem !important;
  position: relative;
  z-index: 1;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .app-main {
  padding-top: 0 !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer :is(.field-day-hero, .field-day-next, .field-metric-strip, .field-task-card, .card, .installer-map-fold, .field-task-row, .installer-object-card, .installer-service-ring, .installer-week-line, .installer-week-strip) {
  background: #145a4c !important;
  background-image: none !important;
  color: #F7FFFB !important;
  border: 1px solid #8FD0B4 !important;
  border-radius: 14px !important;
  box-shadow: 0 0 0 1px rgb(143 208 180 / .4), 0 0 18px rgb(143 208 180 / .28) !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .field-day-hero::after { display: none !important; }
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer :is(h1, h2, h3, strong, b, .field-day-hero h2) {
  font-family: Unbounded, "Wix Madefor Display", sans-serif !important;
  color: #F7FFFB !important;
  -webkit-text-fill-color: #F7FFFB !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer :is(p, span, small, .field-task-meta, .text-gray-500, .text-slate-500, .installer-action-note):not(.tech-sheet *, .pdf-document *, .crm-notes *) {
  color: #E8F5EF !important;
  -webkit-text-fill-color: #E8F5EF !important;
}
/* Notes on the installer card stay a light sheet, so their letters stay dark. */
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .crm-notes,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .crm-notes *:not(.crm-notes-save) {
  color: #10312b !important;
  -webkit-text-fill-color: #10312b !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .crm-notes-save {
  color: #f7f8f9 !important;
  -webkit-text-fill-color: #f7f8f9 !important;
}
/* The technical sheet stays a light document, with dark letters. */
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer :is(.tech-sheet, .pdf-document, .card:has(.tech-sheet)) {
  background: #ffffff !important;
  background-image: none !important;
  color: #0f172a !important;
  border-color: #d2e3da !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer :is(.tech-sheet, .pdf-document),
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer :is(.tech-sheet, .pdf-document) *:not(.cut-continuous-start, .cut-continuous-start *, .cut-continuous-end, .cut-continuous-end *, .smart-room-title span) {
  color: #0f172a !important;
  -webkit-text-fill-color: #0f172a !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer :is(.bg-slate-50, .bg-white, .bg-gray-50) {
  background: #ffffff !important;
  color: #0f172a !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer :is(.bg-slate-50, .bg-white, .bg-gray-50) * {
  color: #0f172a !important;
  -webkit-text-fill-color: #0f172a !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .tech-sheet .tag {
  background: #e7f6ef !important;
  color: #0f3d30 !important;
  -webkit-text-fill-color: #0f3d30 !important;
}
/* The side menu follows the theme: on its light ground the light ink above could not be read. */
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .app-sidebar :is(p, span, small) {
  color: inherit !important;
  -webkit-text-fill-color: currentColor !important;
}
/* The map keeps its own light ground, so its loading line, credits and pop-ups need dark ink. */
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer #installer-map {
  background: #dddddd;
  color: #12342c !important;
  -webkit-text-fill-color: currentColor !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer #installer-map :is(.h-full, .leaflet-control-attribution, .leaflet-control-attribution *, .leaflet-popup-content, .leaflet-popup-content :not(a)) {
  color: #12342c !important;
  -webkit-text-fill-color: #12342c !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-action-note,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-work-group > h3 {
  display: inline-block;
  margin: 8px 0;
  padding: 6px 10px;
  border-radius: 10px;
  background: #0d3a32 !important;
  color: #F7FFFB !important;
  -webkit-text-fill-color: #F7FFFB !important;
  border: 1px solid #8FD0B4;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .card .bg-emerald-50,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .card .bg-emerald-50 * {
  background: #0d3a32 !important;
  color: #F7FFFB !important;
  -webkit-text-fill-color: #F7FFFB !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .field-metric-strip {
  display: grid !important;
  grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
  gap: 8px !important;
  background: transparent !important;
  border: 0 !important;
  box-shadow: none !important;
  padding: 0 !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .field-metric-strip > div {
  background: #0f463c !important;
  background-image: none !important;
  border: 1px solid #8FD0B4 !important;
  border-radius: 14px !important;
  padding: 12px 10px !important;
  box-shadow: 0 0 16px rgb(143 208 180 / .28) !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .field-metric-strip strong,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-week strong {
  color: #B8FFE0 !important;
  -webkit-text-fill-color: #B8FFE0 !important;
  text-shadow: 0 0 12px rgb(143 208 180 / .75);
  font-size: 1.45rem !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .field-metric-strip small {
  color: #F7FFFB !important;
  -webkit-text-fill-color: #F7FFFB !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-week-line {
  display: grid !important;
  grid-template-columns: minmax(0, 1fr) auto !important;
  gap: 4px 10px !important;
  padding: 10px 12px !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-week .installer-week-line {
  display: flex !important;
  flex-direction: column !important;
  align-items: flex-start !important;
  gap: 6px !important;
  padding: 12px 14px !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-week .installer-week-line span {
  white-space: normal !important;
  overflow-wrap: anywhere;
  color: #F7FFFB !important;
  -webkit-text-fill-color: #F7FFFB !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .card :is(.status-badge, .tag, .installer-day-label) {
  white-space: nowrap !important;
  overflow-wrap: normal !important;
  word-break: keep-all !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-when {
  display: flex !important;
  align-items: center !important;
  justify-content: space-between !important;
  gap: 8px !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-when span {
  min-width: 0;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-payout,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-payout * {
  color: #B8FFE0 !important;
  -webkit-text-fill-color: #B8FFE0 !important;
  font-weight: 800 !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-week-line b,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-week-line span:last-child {
  white-space: nowrap !important;
  color: #B8FFE0 !important;
  -webkit-text-fill-color: #B8FFE0 !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer :is(button.btn-primary, button.installer-primary-action, a.installer-route, .installer-profile-screen button.btn-primary) {
  background: #8FD0B4 !important;
  background-image: none !important;
  color: #04241c !important;
  -webkit-text-fill-color: #04241c !important;
  border: 0 !important;
  box-shadow: 0 0 18px rgb(143 208 180 / .55) !important;
  font-weight: 800 !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer :is(button.btn-ghost, .installer-doc-actions button, .installer-shift-stop, .installer-more-row) {
  background: #0d3a32 !important;
  background-image: none !important;
  color: #F7FFFB !important;
  -webkit-text-fill-color: #F7FFFB !important;
  border: 1px solid #8FD0B4 !important;
  box-shadow: 0 0 12px rgb(143 208 180 / .28) !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-primary-action,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-doc-actions button,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-route,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-shift-stop {
  min-height: 52px !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-primary-action {
  width: 100%;
  margin-top: 12px;
  font-size: 1.15rem !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-route {
  display: inline-flex !important;
  align-items: center;
  justify-content: center;
  margin-top: 8px;
  padding: 0 16px;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .mobile-primary-nav {
  background: #002024 !important;
  border-top: 1px solid rgb(143 208 180 / .45) !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .app-content {
  padding-bottom: calc(5.5rem + env(safe-area-inset-bottom)) !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-week-switch b,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-pay .installer-week-switch b {
  display: inline-block !important;
  padding: 6px 10px !important;
  border-radius: 8px !important;
  background: #0d3a32 !important;
  color: #F7FFFB !important;
  -webkit-text-fill-color: #F7FFFB !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-overdue {
  margin: 10px 0 0 !important;
  padding: 8px 10px !important;
  border-radius: 10px !important;
  background: #0d3a32 !important;
  color: #F7FFFB !important;
  -webkit-text-fill-color: #F7FFFB !important;
  border: 1px solid #8FD0B4 !important;
}
/* Project card: action tiles, the stage, done services and the status pill stay dark, with light letters. */
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer :is(.order-clean-stage, .order-action-card, .order-clean-shell .card, [data-installer-services] .bg-white, .order-clean-topbar) {
  background: #145a4c !important;
  background-image: none !important;
  color: #F7FFFB !important;
  border: 1px solid #8FD0B4 !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer :is(.order-action-title, .order-action-sub, .order-clean-stage-title, .order-clean-stage-sub, .order-clean-stage .text-xs, .order-clean-topbar, .order-clean-topbar *) {
  color: #F7FFFB !important;
  -webkit-text-fill-color: #F7FFFB !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .order-clean-stage-title {
  color: #B8FFE0 !important;
  -webkit-text-fill-color: #B8FFE0 !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer :is(.status-badge, .tag, .order-clean-topbar .tag) {
  background: #0d3a32 !important;
  background-image: none !important;
  color: #B8FFE0 !important;
  -webkit-text-fill-color: #B8FFE0 !important;
  border: 1px solid #8FD0B4 !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer [data-installer-services] :is(b, span, .text-gray-500, .text-xs) {
  color: #F7FFFB !important;
  -webkit-text-fill-color: #F7FFFB !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-pay-summary {
  display: grid !important;
  gap: 2px !important;
  width: 100% !important;
  text-align: left !important;
  margin-top: 10px !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-pay-summary strong {
  font-size: 1.35rem !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-pay .installer-week-line {
  display: grid !important;
  grid-template-columns: minmax(0, 1fr) !important;
  gap: 4px !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-pay .installer-week-line :is(span, b) {
  white-space: normal !important;
  overflow-wrap: anywhere !important;
  min-width: 0 !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .mobile-primary-nav button {
  color: #D7F3E8 !important;
  -webkit-text-fill-color: #D7F3E8 !important;
  background: transparent !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .mobile-primary-nav button.active {
  color: #8FD0B4 !important;
  -webkit-text-fill-color: #8FD0B4 !important;
  text-shadow: 0 0 10px rgb(143 208 180 / .7);
  background: rgb(143 208 180 / .12) !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .mobile-primary-nav-icon img,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .mobile-primary-nav-icon {
  width: 26px;
  height: 26px;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-profile-screen label,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-profile-screen input,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-profile-screen select,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-profile-screen button {
  display: block;
  width: 100%;
  min-height: 52px;
  margin-top: 8px;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-profile-screen label {
  color: #F7FFFB !important;
  -webkit-text-fill-color: #F7FFFB !important;
  font-size: 1rem !important;
  font-weight: 700 !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-profile-screen :is(input, select) {
  background: #0d2821 !important;
  color: #F4FFF9 !important;
  -webkit-text-fill-color: #F4FFF9 !important;
  border: 1px solid #8FD0B4 !important;
  border-radius: 10px;
  padding: 0 12px;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-more {
  display: grid;
  gap: 8px;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-more-row,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-window-check {
  min-height: 52px !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-service-ring {
  display: block !important;
  padding: 12px;
  margin-top: 10px;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-service-ring-main {
  display: flex;
  align-items: center;
  gap: 12px;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-service-ring-main > div:last-child {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-service-ring-main b,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-service-ring-main span {
  display: block !important;
  white-space: normal !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-service-ring-dial {
  position: relative;
  width: 66px;
  height: 66px;
  flex: none;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-service-ring-dial i {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-style: normal;
  font-weight: 800;
  color: #B8FFE0 !important;
  -webkit-text-fill-color: #B8FFE0 !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-window-check {
  display: flex !important;
  align-items: center;
  gap: 10px;
  margin-top: 8px;
  padding: 10px 12px;
  border: 1px solid #8FD0B4;
  border-radius: 12px;
  background: #0f463c !important;
  color: #F7FFFB !important;
  -webkit-text-fill-color: #F7FFFB !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-window-check span {
  color: #F7FFFB !important;
  -webkit-text-fill-color: #F7FFFB !important;
  font-size: 1rem !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-window-check input {
  width: 22px;
  height: 22px;
  accent-color: #8FD0B4;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-doc-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-top: 10px;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .card :is(.text-gray-600, .text-sm, a) {
  color: #E8F5EF !important;
  -webkit-text-fill-color: #E8F5EF !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .card .bg-purple-50 {
  background: #0d3a32 !important;
  color: #F7FFFB !important;
  -webkit-text-fill-color: #F7FFFB !important;
  border-color: #8FD0B4 !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .card :is(.bg-emerald-50, .status-badge, .tag) {
  background: #0d3a32 !important;
  color: #8FD0B4 !important;
  -webkit-text-fill-color: #8FD0B4 !important;
  border-color: #8FD0B4 !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .card .installer-payout,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .card .installer-payout .installer-payout-value,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .card .installer-payout b {
  color: #B8FFE0 !important;
  -webkit-text-fill-color: #B8FFE0 !important;
  font-weight: 800 !important;
}
html body .modal-content:has(.tech-sheet),
html body .modal-content:has(.cut-sheet) {
  background: #0f463c !important;
  color: #F4FFF9 !important;
}
html body .modal-content .tech-sheet,
html body .modal-content .cut-sheet,
html body .modal-content .tech-sheet :is(h1, h2, h3, p, b, div, span),
html body .modal-content .cut-sheet :is(h1, h2, h3, p, b, div, span):not(.cut-continuous-piece):not(.cut-continuous-piece *) {
  color: #F4FFF9 !important;
  -webkit-text-fill-color: #F4FFF9 !important;
}
html body .modal-content .tech-sheet,
html body .modal-content .cut-sheet {
  background: #0f463c !important;
}
html body .modal-content .tech-window,
html body .modal-content .tech-sheet .bg-slate-50,
html body .modal-content .cut-roll-run {
  background: #145a4c !important;
  border-color: #8FD0B4 !important;
}
html body .modal-content:has(.tech-sheet) .measure-head,
html body .modal-content:has(.cut-sheet) .measure-head {
  position: sticky;
  top: 0;
  z-index: 5;
  background: #002024 !important;
  color: #F4FFF9 !important;
  border-bottom: 1px solid #8FD0B4 !important;
}
html body .modal-content:has(.tech-sheet) .measure-head *,
html body .modal-content:has(.cut-sheet) .measure-head * {
  color: #F4FFF9 !important;
}
html body .installer-room,
html body .installer-take,
html body .installer-room-photos,
html body .installer-pay-breakdown {
  margin-top: 8px;
}
html body .installer-room summary { cursor: pointer; font-weight: 800; }
html body .installer-pay-breakdown { margin-top: 6px; font-size: 13px; }
html:not(#_#_#_) body .modal-content:has(.cut-sheet) .measure-head :is(h2, h3, div, .font-black),
html:not(#_#_#_) body .modal-content .cut-sheet:not(.mt-5) > div:first-child :is(h1, div),
html:not(#_#_#_) body .modal-content .cut-sheet .cut-roll-run-head .text-gray-500 {
  color: #F4FFF9 !important;
  -webkit-text-fill-color: #F4FFF9 !important;
}
html body .modal-content .cut-sheet-help {
  background: #0d3a32 !important;
  color: #F4FFF9 !important;
  -webkit-text-fill-color: #F4FFF9 !important;
  border-color: #8FD0B4 !important;
}
html body .modal-content .cut-continuous-wrap {
  padding-left: 0 !important;
  max-width: 100% !important;
}
html body .modal-content .cut-continuous-scale {
  background: #0d3a32 !important;
  color: #B8FFE0 !important;
  -webkit-text-fill-color: #B8FFE0 !important;
  border-color: #8FD0B4 !important;
}
html body .modal-content .cut-roll-run-controls button {
  background: #0d3a32 !important;
  color: #F7FFFB !important;
  -webkit-text-fill-color: #F7FFFB !important;
  border: 1px solid #8FD0B4 !important;
}
html body .modal-content .cut-roll-run-controls button.active {
  background: #8FD0B4 !important;
  color: #04241c !important;
  -webkit-text-fill-color: #04241c !important;
}
@media (max-width: 840px) {
  html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .app-topbar {
    display: grid !important;
    grid-template-columns: minmax(7.4rem, 1fr) 40px auto !important;
    grid-template-rows: auto !important;
    height: auto !important;
    min-height: 4.6rem !important;
    max-height: none !important;
    overflow: hidden !important;
    padding-bottom: 8px !important;
  }
  html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .topbar-search {
    display: none !important;
    position: static !important;
    grid-column: 1 / -1 !important;
    grid-row: 2 !important;
  }
  html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .app-topbar.is-search-open {
    grid-template-rows: auto auto !important;
    min-height: 7.4rem !important;
  }
  html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .app-topbar.is-search-open .topbar-search {
    display: block !important;
  }
  html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .topbar-title {
    grid-column: 1 !important;
    width: 100% !important;
    max-width: 8.6rem !important;
  }
  html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .topbar-user-pill {
    max-width: 9.2rem !important;
  }
  html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .topbar-actions { grid-column: 3 !important; }
  html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-search-toggle {
    grid-column: 2 !important;
    grid-row: 1 !important;
    position: static !important;
    display: inline-flex !important;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    margin: 0 !important;
    padding: 0 !important;
    border-radius: 50%;
    border: 1px solid #8FD0B4 !important;
    background: #0d3a32 !important;
    color: #8FD0B4 !important;
    -webkit-text-fill-color: #8FD0B4 !important;
    box-shadow: 0 0 14px rgb(143 208 180 / .55) !important;
  }
  html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-search-toggle svg {
    width: 22px !important;
    height: 22px !important;
    display: block !important;
    stroke: #8FD0B4 !important;
    fill: none !important;
  }
  html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .rolanpro-top-user-role,
  html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .topbar-user-lines small {
    white-space: normal !important;
    line-height: 1.15;
    max-width: 6.8rem;
  }
  html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .rolanpro-top-user-meta,
  html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .topbar-user-lines {
    display: none !important;
  }
}
@media (min-width: 841px) {
  html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .installer-search-toggle { display: none !important; }
  html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .topbar-search {
    display: block !important;
    grid-column: 1 / -1;
    position: static !important;
  }
}
@media (max-width: 767px) {
  html body .tech-window {
    display: flex !important;
    flex-direction: column !important;
    grid-template-columns: none !important;
  }
  html body .tech-window > div:first-child,
  html body .tech-window svg {
    width: 100% !important;
    max-width: none !important;
  }
  html body .tech-sheet .tag,
  html body .smart-install-plan .tag {
    display: inline-flex !important;
    white-space: nowrap !important;
    writing-mode: horizontal-tb !important;
  }
  html body .cut-continuous-ruler-mark { display: none !important; }
  html body .cut-continuous-wrap {
    padding: 0 !important;
    margin: 0 !important;
    max-width: 100% !important;
    width: 100% !important;
  }
  html body .cut-roll-run,
  html body .cut-continuous-canvas {
    width: 100% !important;
    max-width: 100% !important;
    margin: 0 !important;
  }
  html body .cut-sheet {
    padding-left: 10px !important;
    padding-right: 10px !important;
  }
  html body .cut-continuous-piece,
  html body .cut-map-piece,
  html body .cut-continuous-piece *,
  html body .cut-map-piece * {
    background: #d7f6ea !important;
    color: #04241c !important;
    -webkit-text-fill-color: #04241c !important;
    font-size: 13px !important;
    font-weight: 800 !important;
    white-space: normal !important;
  }
  html body .cut-roll-run-layout { grid-template-columns: 1fr !important; }
}
@media print {
  html body .tech-sheet,
  html body .cut-sheet,
  html body .cut-continuous-piece,
  html body .modal-content .tech-sheet :is(h1, h2, h3, p, b, div, span) {
    background: #fff !important;
    color: #0f172a !important;
    -webkit-text-fill-color: #0f172a !important;
  }
}
/* Last word: the technical sheet is a light document, including its headings. */
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .order-clean-shell .tech-sheet,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .order-clean-shell .tech-sheet *:not(.cut-continuous-start, .cut-continuous-start *, .cut-continuous-end, .cut-continuous-end *, .smart-room-title span) {
  color: #0f172a !important;
  -webkit-text-fill-color: #0f172a !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .tech-sheet .cut-continuous-start,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .tech-sheet .cut-continuous-start * {
  background: #065f46 !important;
  color: #ffffff !important;
  -webkit-text-fill-color: #ffffff !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .tech-sheet .cut-continuous-end,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .tech-sheet .cut-continuous-end * {
  background: #0f172a !important;
  color: #ffffff !important;
  -webkit-text-fill-color: #ffffff !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .order-clean-shell .card:has(.tech-sheet) {
  background: #ffffff !important;
  border-color: #d2e3da !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .tech-sheet .tag,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .tech-sheet .tag * {
  background: #e7f6ef !important;
  color: #0f3d30 !important;
  -webkit-text-fill-color: #0f3d30 !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .tech-sheet [style*="background"] span,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .tech-sheet .rounded-full {
  color: #ffffff !important;
  -webkit-text-fill-color: #ffffff !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .tech-sheet .flex.items-center.justify-center {
  background: #ffffff !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .tech-sheet svg g[stroke="#475569"] text,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .tech-sheet svg text[fill="#475569"] {
  fill: #0f172a !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .tech-sheet .smart-room-title span {
  background: #1d4ed8 !important;
  color: #ffffff !important;
  -webkit-text-fill-color: #ffffff !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .tech-sheet .smart-install-inline,
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .tech-sheet .smart-install-inline svg {
  background: #ffffff !important;
}
html body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .tech-sheet svg g[stroke="#475569"] {
  stroke: #cbd5e1 !important;
}
/* Light theme keeps the #963 chrome: pale bars and dark letters, including the desktop sidebar. */
html:not([data-rp-crm-theme="emerald"]) body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer {
  background: #f7f8f9 !important;
  color: #002e32 !important;
}
html:not([data-rp-crm-theme="emerald"]) body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .app-topbar,
html:not([data-rp-crm-theme="emerald"]) body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .app-sidebar,
html:not([data-rp-crm-theme="emerald"]) body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .mobile-primary-nav {
  background: #ffffff !important;
  color: #002e32 !important;
  border-color: #d2e3da !important;
}
html:not([data-rp-crm-theme="emerald"]) body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .app-topbar,
html:not([data-rp-crm-theme="emerald"]) body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .app-topbar *,
html:not([data-rp-crm-theme="emerald"]) body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .app-sidebar,
html:not([data-rp-crm-theme="emerald"]) body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .app-sidebar :is(.nav-item, .nav-label, .sidebar-logout-label, p, span, small, b, button),
html:not([data-rp-crm-theme="emerald"]) body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .mobile-primary-nav button,
html:not([data-rp-crm-theme="emerald"]) body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .mobile-primary-nav button span,
html:not([data-rp-crm-theme="emerald"]) body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .mobile-primary-nav button.active,
html:not([data-rp-crm-theme="emerald"]) body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .mobile-primary-nav button.active span {
  color: #004d4f !important;
  -webkit-text-fill-color: #004d4f !important;
  text-shadow: none !important;
}
html:not([data-rp-crm-theme="emerald"]) body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .topbar-title {
  background-image: url("/brand/rolan-pro-logo-dark.svg") !important;
}
html:not([data-rp-crm-theme="emerald"]) body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .topbar-search input {
  background: #ffffff !important;
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32 !important;
  border-color: #b9d3c7 !important;
}
/* Light theme: the installer order is a pale emerald sheet. Dark cards stay in the dark theme only. */
html:not([data-rp-crm-theme="emerald"]) body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer :is(.order-clean-stage, .order-action-card, .order-clean-shell .card, [data-installer-services] .bg-white, .order-clean-topbar) {
  background: #e7f6ef !important;
  background-image: none !important;
  color: #002e32 !important;
  border: 1px solid #8fd0b4 !important;
}
html:not([data-rp-crm-theme="emerald"]) body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer :is(.order-action-title, .order-action-sub, .order-clean-stage-sub, .order-clean-stage .text-xs, .order-clean-topbar, .order-clean-topbar *) {
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32 !important;
}
html:not([data-rp-crm-theme="emerald"]) body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .order-clean-stage-title {
  color: #004d4f !important;
  -webkit-text-fill-color: #004d4f !important;
}
html:not([data-rp-crm-theme="emerald"]) body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer :is(.status-badge, .tag, .order-clean-topbar .tag, .card .bg-emerald-50, .card .bg-emerald-50 *) {
  background: #d2e3da !important;
  background-image: none !important;
  color: #004d4f !important;
  -webkit-text-fill-color: #004d4f !important;
  border-color: #8fd0b4 !important;
}
html:not([data-rp-crm-theme="emerald"]) body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer [data-installer-services] :is(b, span, .text-gray-500, .text-xs),
html:not([data-rp-crm-theme="emerald"]) body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .card :is(.text-gray-600, .text-sm, a) {
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32 !important;
}
html:not([data-rp-crm-theme="emerald"]) body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .card .installer-payout,
html:not([data-rp-crm-theme="emerald"]) body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .card .installer-payout .installer-payout-value,
html:not([data-rp-crm-theme="emerald"]) body:has(#app > .app-shell.role-installer) #app > .app-shell.role-installer .card .installer-payout b {
  color: #004d4f !important;
  -webkit-text-fill-color: #004d4f !important;
}
html:not([data-rp-crm-theme="emerald"]) body .installer-pay-breakdown,
html:not([data-rp-crm-theme="emerald"]) body .installer-pay-breakdown * {
  background: #ffffff !important;
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32 !important;
  border-color: #8fd0b4 !important;
}
html:not([data-rp-crm-theme="emerald"]) body .modal-content:has(.tech-sheet),
html:not([data-rp-crm-theme="emerald"]) body .modal-content:has(.cut-sheet),
html:not([data-rp-crm-theme="emerald"]) body .modal-content .tech-sheet,
html:not([data-rp-crm-theme="emerald"]) body .modal-content .cut-sheet {
  background: #e7f6ef !important;
  color: #002e32 !important;
}
html:not([data-rp-crm-theme="emerald"]) body .modal-content .tech-sheet :is(h1, h2, h3, p, b, div, span),
html:not([data-rp-crm-theme="emerald"]) body .modal-content .cut-sheet :is(h1, h2, h3, p, b, div, span):not(.cut-continuous-piece):not(.cut-continuous-piece *) {
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32 !important;
}
html:not([data-rp-crm-theme="emerald"]) body .modal-content:has(.tech-sheet) .measure-head,
html:not([data-rp-crm-theme="emerald"]) body .modal-content:has(.cut-sheet) .measure-head,
html:not([data-rp-crm-theme="emerald"]) body .modal-content:has(.tech-sheet) .measure-head *,
html:not([data-rp-crm-theme="emerald"]) body .modal-content:has(.cut-sheet) .measure-head * {
  background: #004d4f !important;
  color: #f7f8f9 !important;
  -webkit-text-fill-color: #f7f8f9 !important;
}
html:not([data-rp-crm-theme="emerald"]) body .modal-content .tech-window,
html:not([data-rp-crm-theme="emerald"]) body .modal-content .tech-sheet .bg-slate-50,
html:not([data-rp-crm-theme="emerald"]) body .modal-content .cut-roll-run,
html:not([data-rp-crm-theme="emerald"]) body .modal-content .cut-sheet-help,
html:not([data-rp-crm-theme="emerald"]) body .modal-content .cut-continuous-scale {
  background: #ffffff !important;
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32 !important;
  border-color: #8fd0b4 !important;
}
#rolanpro-cloud-status {
  background: #0d2821 !important;
  color: #F4FFF9 !important;
  border: 1px solid #8FD0B4 !important;
  box-shadow: 0 0 16px rgb(143 208 180 / .35) !important;
}
`;

export const INSTALLER_CABINET_HTML = `<style id="rolanpro-installer-cabinet">${INSTALLER_CABINET_CSS}</style>
<script id="rolanpro-installer-cabinet-script">
(() => {
  const icons = { dashboard: "home", installations: "installers", payroll: "payroll", calendar: "calendar", analytics: "reports", more: "control" };
  const paint = () => {
    const shell = document.querySelector(".app-shell.role-installer");
    if (!shell) return;
    shell.querySelectorAll(".mobile-primary-nav button").forEach((button) => {
      const label = (button.getAttribute("aria-label") || "").trim();
      const key = label === "Сегодня" ? "dashboard" : label === "Работы" ? "installations" : label === "Зарплата" ? "payroll" : label === "Календарь" ? "calendar" : label === "Аналитика" ? "analytics" : label === "Ещё" || label === "Открыть все разделы" ? "more" : "";
      const slot = button.querySelector(".mobile-primary-nav-icon");
      const file = icons[key];
      if (!slot || !file || slot.querySelector("img")) return;
      slot.innerHTML = '<img src="/brand/menu/' + file + '.webp" alt="" width="26" height="26">';
    });
    shell.querySelectorAll(".installer-search-toggle").forEach((node) => node.remove());
  };
  const hideToast = () => {
    const node = document.getElementById("rolanpro-cloud-status");
    if (!node || node.dataset.rpHide === "1") return;
    node.dataset.rpHide = "1";
    window.setTimeout(() => { node.remove(); }, 2600);
  };
  const routeCalendar = () => {
    const shell = document.querySelector(".app-shell.role-installer");
    if (!shell) return;
    if (shell.getAttribute("data-view") === "calendar" || /^#\\/calendar\\b/.test(location.hash)) {
      location.replace("/crm/calendar");
    }
  };
  const tick = () => { paint(); hideToast(); routeCalendar(); };
  tick();
  new MutationObserver(tick).observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener("hashchange", routeCalendar);
})();
</script>`;
