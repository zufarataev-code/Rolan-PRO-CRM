/**
 * Installer cabinet look. Owner, 2026-12-23: the installer phone screen was too
 * dark, with a heavy overlay and a gradient band. The cabinet keeps the ocean
 * interior, dark emerald glass cards, and neon mint edges. Logic stays in the
 * working CRM.
 */
export const INSTALLER_CABINET_CSS = `
html body .app-shell.role-installer {
  background:
    linear-gradient(180deg, rgb(4 28 32 / .28), rgb(2 16 20 / .38)),
    url("/brand/bg-ocean-1280.webp") center / cover fixed no-repeat !important;
  color: #E8F5EF !important;
  font-family: "Wix Madefor Display", Inter, system-ui, sans-serif !important;
}
@media (min-width: 1024px) {
  html body .app-shell.role-installer {
    background:
      linear-gradient(180deg, rgb(4 28 32 / .28), rgb(2 16 20 / .38)),
      url("/brand/bg-ocean-2560.webp") center / cover fixed no-repeat !important;
  }
}
html body .app-shell.role-installer .app-topbar {
  position: sticky !important;
  top: 0 !important;
  z-index: 40 !important;
  background: #002024 !important;
  color: #F4FFF9 !important;
  border-bottom: 1px solid rgb(143 208 180 / .55) !important;
  box-shadow: 0 0 18px rgb(143 208 180 / .18) !important;
}
html body .app-shell.role-installer .app-topbar,
html body .app-shell.role-installer .app-topbar * {
  color: #F4FFF9 !important;
  -webkit-text-fill-color: #F4FFF9 !important;
}
html body .app-shell.role-installer .topbar-title {
  background: url("/brand/rolanpro-logo-on-dark.svg") left center / auto 26px no-repeat !important;
  min-height: 28px;
}
html body .app-shell.role-installer .topbar-title * { display: none !important; }
html body .app-shell.role-installer .app-topbar {
  display: grid !important;
  grid-template-columns: auto minmax(0, 1fr) auto !important;
  align-items: center !important;
  gap: 8px !important;
  padding: 8px 10px !important;
}
html body .app-shell.role-installer .topbar-search {
  display: block !important;
  grid-column: 1 / -1;
  position: static !important;
}
html body .app-shell.role-installer .topbar-user-pill { max-width: 9rem !important; display: inline-flex !important; }
html body .app-shell.role-installer .topbar-user-lines { display: grid !important; }
html body .app-shell.role-installer .topbar-user-lines b,
html body .app-shell.role-installer .topbar-user-lines small { display: block !important; color: #F4FFF9 !important; -webkit-text-fill-color: #F4FFF9 !important; }
html body .app-shell.role-installer .installer-route {
  display: inline-flex !important;
  margin-top: 8px;
  color: #06241c !important;
  -webkit-text-fill-color: #06241c !important;
  background: #8FD0B4 !important;
}
html body .app-shell.role-installer .app-content {
  padding-top: 1rem !important;
}
html body .app-shell.role-installer .installer-today,
html body .app-shell.role-installer .installer-profile-screen,
html body .app-shell.role-installer .installer-more,
html body .app-shell.role-installer .installer-week {
  padding-top: .35rem;
}
html body .app-shell.role-installer .cut-sheet-help,
html body .modal-content .cut-sheet-help {
  background: rgb(6 36 32 / .94) !important;
  color: #F4FFF9 !important;
  -webkit-text-fill-color: #F4FFF9 !important;
  border-color: #8FD0B4 !important;
}
@media (min-width: 1024px) {
  html body .app-shell.role-installer .sidebar,
  html body .app-shell.role-installer .nav-item,
  html body .app-shell.role-installer .nav-item span {
    color: #F4FFF9 !important;
    -webkit-text-fill-color: #F4FFF9 !important;
  }
}
@media (max-width: 767px) {
  html body .app-shell.role-installer .app-topbar { position: sticky !important; }
  html body .app-shell.role-installer .app-content { padding-top: 1rem !important; }
  html body .app-shell.role-installer .app-topbar { position: sticky !important; }
}
html body .app-shell.role-installer .topbar-user-lines b,
html body .app-shell.role-installer .topbar-user-lines small { display: block !important; max-width: 7.5rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
html body .app-shell.role-installer .field-metric-strip small,
html body .app-shell.role-installer .installer-week-strip,
html body .app-shell.role-installer .installer-action-note { color: #E8F5EF !important; -webkit-text-fill-color: #E8F5EF !important; }
html body .app-shell.role-installer .topbar-search input {
  background: #0d2821 !important;
  color: #F4FFF9 !important;
  -webkit-text-fill-color: #F4FFF9 !important;
  border: 1px solid #8FD0B4 !important;
}
html body .app-shell.role-installer .topbar-actions > *:not(.topbar-user-pill):not([aria-label^="Уведомления"]):not([aria-label^="Входящие сообщения"]) {
  display: none !important;
}
html body .app-shell.role-installer .topbar-user-pill,
html body .app-shell.role-installer .topbar-actions > [aria-label^="Уведомления"],
html body .app-shell.role-installer .topbar-actions > [aria-label^="Входящие сообщения"] {
  display: inline-flex !important;
}
html body .app-shell.role-installer .topbar-user-lines { display: grid !important; }
html body .app-shell.role-installer .topbar-user-lines small { color: #8FD0B4 !important; -webkit-text-fill-color: #8FD0B4 !important; }
html body .app-shell.role-installer .app-content {
  background: transparent !important;
  padding-top: .75rem !important;
  position: relative;
  z-index: 1;
}
html body .app-shell.role-installer .app-main {
  padding-top: 0 !important;
}
html body .app-shell.role-installer .installer-window-check {
  display: flex !important;
  align-items: center;
  gap: 10px;
  margin-top: 8px;
  padding: 10px 12px;
  border: 1px solid #8FD0B4;
  border-radius: 12px;
  background: rgb(6 36 32 / .92) !important;
  color: #F4FFF9 !important;
  -webkit-text-fill-color: #F4FFF9 !important;
}
html body .app-shell.role-installer .installer-week-switch b,
html body .app-shell.role-installer .field-metric-strip small,
html body .app-shell.role-installer .field-metric-strip strong {
  color: #F4FFF9 !important;
  -webkit-text-fill-color: #F4FFF9 !important;
}
html body .app-shell.role-installer .field-metric-strip strong {
  color: #8FD0B4 !important;
  -webkit-text-fill-color: #8FD0B4 !important;
}
html body .app-shell.role-installer :is(.field-day-hero, .field-day-next, .field-metric-strip, .field-task-card, .card, .installer-map-fold, .field-task-row) {
  background: rgb(6 36 32 / .88) !important;
  background-image: none !important;
  color: #E8F5EF !important;
  border: 1px solid #8FD0B4 !important;
  border-radius: 14px !important;
  box-shadow: 0 0 0 1px rgb(143 208 180 / .25), 0 0 18px rgb(143 208 180 / .16) !important;
}
html body .app-shell.role-installer .field-day-hero::after { display: none !important; }
html body .app-shell.role-installer :is(h1, h2, h3, strong, b, .field-day-hero h2) {
  font-family: Unbounded, "Wix Madefor Display", sans-serif !important;
  color: #F4FFF9 !important;
  -webkit-text-fill-color: #F4FFF9 !important;
}
html body .app-shell.role-installer :is(p, span, small, .field-task-meta, .text-gray-500, .text-slate-500) {
  color: #C9EBDD !important;
  -webkit-text-fill-color: #C9EBDD !important;
}
html body .app-shell.role-installer .field-metric-strip strong {
  color: #8FD0B4 !important;
  -webkit-text-fill-color: #8FD0B4 !important;
  text-shadow: 0 0 12px rgb(143 208 180 / .55);
  font-size: 1.35rem;
}
html body .app-shell.role-installer :is(.btn-primary, .field-day-next button, .field-primary-action) {
  background: #8FD0B4 !important;
  color: #06241c !important;
  -webkit-text-fill-color: #06241c !important;
  border: 0 !important;
  box-shadow: 0 0 16px rgb(143 208 180 / .45) !important;
  font-weight: 800 !important;
}
html body .app-shell.role-installer .mobile-primary-nav {
  background: #002024 !important;
  border-top: 1px solid rgb(143 208 180 / .45) !important;
}
html body .app-shell.role-installer .mobile-primary-nav button {
  color: #D7F3E8 !important;
  -webkit-text-fill-color: #D7F3E8 !important;
  background: transparent !important;
}
html body .app-shell.role-installer .mobile-primary-nav button.active {
  color: #8FD0B4 !important;
  -webkit-text-fill-color: #8FD0B4 !important;
  text-shadow: 0 0 10px rgb(143 208 180 / .7);
  background: rgb(143 208 180 / .12) !important;
}
html body .app-shell.role-installer .mobile-primary-nav-icon img,
html body .app-shell.role-installer .mobile-primary-nav-icon {
  width: 26px;
  height: 26px;
}
html body .app-shell.role-installer .installer-profile-screen label,
html body .app-shell.role-installer .installer-profile-screen input,
html body .app-shell.role-installer .installer-profile-screen select,
html body .app-shell.role-installer .installer-profile-screen button {
  display: block;
  width: 100%;
  min-height: 52px;
  margin-top: 8px;
  color: #F4FFF9;
}
html body .app-shell.role-installer .installer-profile-screen input,
html body .app-shell.role-installer .installer-profile-screen select {
  background: #0d2821;
  border: 1px solid #8FD0B4;
  border-radius: 10px;
  padding: 0 12px;
}
html body .app-shell.role-installer .installer-primary-action,
html body .app-shell.role-installer .installer-doc-actions button,
html body .app-shell.role-installer .installer-route {
  min-height: 52px !important;
}
html body .app-shell.role-installer .installer-more {
  display: grid;
  gap: 8px;
}
html body .app-shell.role-installer .installer-more-row {
  width: 100% !important;
  justify-content: flex-start;
  color: #F4FFF9 !important;
  -webkit-text-fill-color: #F4FFF9 !important;
  background: rgb(6 36 32 / .92) !important;
}
html body .app-shell.role-installer .installer-card-actions,
html body .app-shell.role-installer .card .tag,
html body .app-shell.role-installer .card .bg-purple-50 {
  color: #F4FFF9 !important;
  -webkit-text-fill-color: #F4FFF9 !important;
  background: rgb(6 36 32 / .92) !important;
  border-color: #8FD0B4 !important;
}
html body .app-shell.role-installer .installer-more-row,
html body .app-shell.role-installer .installer-window-check {
  min-height: 52px !important;
}
html body .app-shell.role-installer .installer-primary-action {
  width: 100%;
  margin-top: 12px;
  font-size: 1.15rem !important;
}
html body .app-shell.role-installer .installer-service-ring,
html body .app-shell.role-installer .installer-week-line,
html body .app-shell.role-installer .installer-week-strip {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin-top: 8px;
  padding: 12px;
  border: 1px solid #8FD0B4;
  border-radius: 12px;
  background: rgb(6 36 32 / .88);
  color: #F4FFF9;
}
html body .app-shell.role-installer .installer-doc-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-top: 10px;
}
html body .modal-content:has(.tech-sheet),
html body .modal-content:has(.cut-sheet) {
  background: #062420 !important;
  color: #F4FFF9 !important;
}
html body .modal-content .tech-sheet,
html body .modal-content .cut-sheet,
html body .modal-content .tech-sheet :is(h1, h2, h3, p, b, div, span) {
  color: #F4FFF9 !important;
  -webkit-text-fill-color: #F4FFF9 !important;
}
html body .modal-content .tech-sheet,
html body .modal-content .cut-sheet {
  background: #062420 !important;
}
html body .modal-content .tech-window,
html body .modal-content .tech-sheet .bg-slate-50,
html body .modal-content .cut-roll-run {
  background: rgb(6 36 32 / .94) !important;
  border-color: #8FD0B4 !important;
}
html body .app-shell.role-installer .installer-profile-screen :is(input, select) {
  background: #0d2821 !important;
  color: #F4FFF9 !important;
  -webkit-text-fill-color: #F4FFF9 !important;
}
html body .app-shell.role-installer .card :is(.bg-emerald-50, .status-badge) {
  background: rgb(6 36 32 / .94) !important;
  color: #8FD0B4 !important;
  -webkit-text-fill-color: #8FD0B4 !important;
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
  html body .cut-continuous-wrap {
    max-width: 100% !important;
    padding-left: 0 !important;
  }
  html body .cut-continuous-ruler-mark { display: none !important; }
  html body .cut-continuous-piece,
  html body .cut-map-piece {
    background: #d7f6ea !important;
    color: #06241c !important;
    font-size: 12px !important;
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
  const icons = { dashboard: "home", installations: "installers", analytics: "reports", calendar: "calendar", more: "team" };
  const paint = () => {
    const shell = document.querySelector(".app-shell.role-installer");
    if (!shell) return;
    shell.querySelectorAll(".mobile-primary-nav button").forEach((button) => {
      const label = (button.getAttribute("aria-label") || "").trim();
      const key = label === "Сегодня" ? "dashboard" : label === "Работы" ? "installations" : label === "Неделя" ? "analytics" : label === "Календарь" ? "calendar" : label === "Ещё" || label === "Открыть все разделы" ? "more" : "";
      const slot = button.querySelector(".mobile-primary-nav-icon");
      const file = icons[key];
      if (!slot || !file || slot.querySelector("img")) return;
      slot.innerHTML = '<img src="/brand/menu/' + file + '.webp" alt="" width="26" height="26">';
    });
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
