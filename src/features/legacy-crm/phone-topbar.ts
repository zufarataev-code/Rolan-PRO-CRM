/**
 * Phone top bar for every role. Owner, 2026-12-23: one 56px row, logo on the
 * left, search / SMS / bell as matching squares, employee photo on the right.
 * Desktop keeps the existing bar. Logic stays in the working CRM.
 */
export const PHONE_TOPBAR_CSS = `
@media (max-width: 767px) {
  html body .pulse-mobile-header { display: none !important; }
  html[data-rp-embed="1"] body .app-shell .app-topbar { display: none !important; }
  html body .app-shell .app-topbar {
    position: sticky !important;
    top: 0 !important;
    z-index: 40 !important;
    display: grid !important;
    grid-template-columns: minmax(7.6rem, 1fr) auto !important;
    grid-template-rows: 56px !important;
    align-items: center !important;
    gap: 8px !important;
    height: 56px !important;
    min-height: 56px !important;
    max-height: 56px !important;
    padding: 0 10px !important;
    overflow: visible !important;
    background: #002024 !important;
    color: #F4FFF9 !important;
    border-bottom: 1px solid rgb(143 208 180 / .55) !important;
    box-shadow: none !important;
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
  }
  html[data-rp-crm-theme="emerald"] body .app-shell .mobile-primary-nav {
    background: #002024 !important;
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
  }
  html:not([data-rp-crm-theme="emerald"]) body .app-shell .app-topbar {
    background: #ffffff !important;
    color: #002e32 !important;
    border-bottom-color: #d2e3da !important;
  }
  html:not([data-rp-crm-theme="emerald"]) body .app-shell .mobile-primary-nav {
    background: #ffffff !important;
    border-top-color: #d2e3da !important;
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
  }
  html:not([data-rp-crm-theme="emerald"]) body .app-shell .mobile-primary-nav button,
  html:not([data-rp-crm-theme="emerald"]) body .app-shell .mobile-primary-nav button span {
    color: #004d4f !important;
    -webkit-text-fill-color: #004d4f !important;
  }
  html:not([data-rp-crm-theme="emerald"]) body .app-shell .topbar-title {
    background-image: url("/brand/rolan-pro-logo-dark.svg") !important;
  }
  html body .app-shell .app-topbar > .topbar-icon-btn,
  html body .app-shell .app-topbar > div:empty { display: none !important; }
  html body .app-shell .topbar-title {
    grid-column: 1 !important;
    position: relative !important;
    display: block !important;
    width: auto !important;
    min-width: 7.6rem !important;
    max-width: 9.4rem !important;
    height: 32px !important;
    min-height: 32px !important;
    overflow: visible !important;
    background: url("/brand/rolanpro-logo-on-dark.svg") left center / contain no-repeat !important;
  }
  html body .app-shell .topbar-title * { display: none !important; }
  html body .app-shell .topbar-title .phone-logo-snow {
    display: block !important;
    position: absolute;
    inset: -4px 0 -2px;
    pointer-events: none;
    overflow: hidden;
  }
  html body .app-shell .topbar-title .phone-logo-snow i {
    position: absolute;
    top: 0;
    width: 3px;
    height: 3px;
    border-radius: 50%;
    background: #f2fff9;
    box-shadow: 0 0 5px #d3fff6be;
    animation: phone-logo-snow 4.8s linear infinite;
  }
  html body .app-shell .topbar-search {
    display: none !important;
    position: fixed !important;
    z-index: 45 !important;
    top: calc(56px + env(safe-area-inset-top) + 8px) !important;
    left: 12px !important;
    right: 12px !important;
    width: auto !important;
    grid-column: auto !important;
    grid-row: auto !important;
  }
  html body .app-shell .app-topbar.is-search-open .topbar-search { display: block !important; }
  html body .app-shell .topbar-actions {
    grid-column: 2 !important;
    display: flex !important;
    align-items: center !important;
    justify-content: flex-end !important;
    gap: 10px !important;
    min-width: 0 !important;
  }
  html body .app-shell .topbar-actions > *:not(.phone-search-toggle):not(.topbar-user-pill):not([aria-label^="Уведомления"]):not([aria-label^="Входящие сообщения"]) {
    display: none !important;
  }
  html body .app-shell .phone-search-toggle { order: 1 !important; }
  html body .app-shell .topbar-actions > [aria-label^="Входящие сообщения"] { order: 2 !important; }
  html body .app-shell .topbar-actions > [aria-label^="Уведомления"] { order: 3 !important; }
  html body .app-shell .topbar-user-pill { order: 4 !important; }
  html body .app-shell .phone-search-toggle,
  html body .app-shell .topbar-actions > [aria-label^="Уведомления"],
  html body .app-shell .topbar-actions > [aria-label^="Входящие сообщения"] {
    display: inline-flex !important;
    align-items: center !important;
    justify-content: center !important;
    width: 40px !important;
    height: 40px !important;
    min-width: 40px !important;
    min-height: 40px !important;
    margin: 0 !important;
    padding: 0 !important;
    border-radius: 12px !important;
    border: 1px solid #8FD0B4 !important;
    background: #0d3a32 !important;
    color: #8FD0B4 !important;
    box-shadow: 0 0 12px rgb(143 208 180 / .42) !important;
    position: relative !important;
  }
  html body .app-shell .phone-search-toggle svg {
    width: 22px !important;
    height: 22px !important;
    display: block !important;
    stroke: #8FD0B4 !important;
    fill: none !important;
  }
  html body .app-shell .topbar-actions > [aria-label^="Уведомления"] img,
  html body .app-shell .topbar-actions > [aria-label^="Входящие сообщения"] img {
    width: 22px !important;
    height: 22px !important;
  }
  html body .app-shell .topbar-user-pill,
  html body .app-shell .topbar-user-pill[data-rolanpro-user-top="1"] {
    display: inline-flex !important;
    align-items: center !important;
    justify-content: center !important;
    width: 40px !important;
    height: 40px !important;
    max-width: 40px !important;
    padding: 0 !important;
    border: 0 !important;
    background: transparent !important;
    box-shadow: none !important;
    cursor: pointer !important;
  }
  html body .app-shell .topbar-user-lines,
  html body .app-shell .rolanpro-top-user-meta { display: none !important; }
  html body .app-shell .topbar-avatar,
  html body .app-shell .rolanpro-top-user-avatar,
  html body .app-shell.role-installer .topbar-avatar,
  html body .app-shell.role-installer .rolanpro-top-user-avatar {
    display: grid !important;
    place-items: center !important;
    width: 40px !important;
    height: 40px !important;
    min-width: 40px !important;
    min-height: 40px !important;
    flex: 0 0 40px !important;
    overflow: hidden !important;
    border-radius: 50% !important;
    background: #0d3a32 !important;
    border: 1px solid #8FD0B4 !important;
    color: #8FD0B4 !important;
    -webkit-text-fill-color: #8FD0B4 !important;
    box-shadow: 0 0 12px rgb(143 208 180 / .55) !important;
    font-size: 14px !important;
    font-weight: 800 !important;
  }
  html body .app-shell .topbar-avatar img,
  html body .app-shell .rolanpro-top-user-avatar img {
    width: 100% !important;
    height: 100% !important;
    object-fit: cover !important;
    display: block !important;
  }
  html body .app-shell .staff-photo-empty {
    display: grid !important;
    place-items: center !important;
    width: 100%;
    height: 100%;
    color: #8FD0B4 !important;
  }
  html body .app-shell .staff-photo-empty span { display: none !important; }
  html body .app-shell .staff-photo-empty svg {
    width: 18px !important;
    height: 18px !important;
    stroke: #8FD0B4 !important;
    fill: none !important;
  }
  html body .phone-user-menu {
    position: fixed;
    z-index: 60;
    top: calc(56px + env(safe-area-inset-top) + 6px);
    right: 10px;
    min-width: 12rem;
    padding: 8px;
    border: 1px solid #8FD0B4;
    border-radius: 12px;
    background: #0d3a32;
    box-shadow: 0 0 18px rgb(143 208 180 / .35);
  }
  html body .phone-user-menu button {
    display: block;
    width: 100%;
    min-height: 40px;
    margin: 0;
    padding: 8px 10px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: #F4FFF9;
    text-align: left;
    font-weight: 700;
  }
}
html body .installer-today-hello {
  display: flex;
  align-items: center;
  gap: 14px;
  margin: 0 0 14px;
}
html body .installer-today-hello .staff-hello-photo {
    width: 72px;
    height: 72px;
    flex: 0 0 72px;
    border-radius: 50%;
    overflow: hidden;
    border: 1px solid #8FD0B4;
    background: #0d3a32;
    box-shadow: 0 0 16px rgb(143 208 180 / .55);
    display: grid;
    place-items: center;
    color: #8FD0B4;
    cursor: pointer;
  }
  html body .installer-today-hello .staff-hello-photo img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  html body .installer-today-hello .staff-photo-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    padding: 6px;
    text-align: center;
  }
  html body .installer-today-hello .staff-photo-empty span {
    display: block !important;
    font-size: 9px;
    font-weight: 800;
    line-height: 1.1;
    color: #8FD0B4 !important;
    -webkit-text-fill-color: #8FD0B4 !important;
  }
  html body .installer-today-hello h1 {
    margin: 0;
    font-size: 1.55rem;
    line-height: 1.15;
    color: #F7FFFB !important;
    -webkit-text-fill-color: #F7FFFB !important;
    text-shadow: 0 1px 10px rgb(0 16 14 / .9);
  }
  html body .installer-role-chip {
    display: inline-flex;
    margin-top: 6px;
    padding: 4px 10px;
    border-radius: 999px;
    border: 1px solid #8FD0B4;
    background: #0d3a32;
    color: #B8FFE0 !important;
    -webkit-text-fill-color: #B8FFE0 !important;
    font-size: .82rem;
    font-weight: 800;
  }
@media (min-width: 768px) {
  html body .app-shell .phone-search-toggle,
  html body .phone-search-toggle,
  html body .phone-user-menu,
  html body .phone-logo-snow { display: none !important; }
  html body .topbar-avatar .staff-photo-empty,
  html body .rolanpro-top-user-avatar .staff-photo-empty {
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    color: #8FD0B4;
  }
  html body .topbar-avatar .staff-photo-empty span,
  html body .rolanpro-top-user-avatar .staff-photo-empty span { display: none; }
}
@keyframes phone-logo-snow {
  from { transform: translate3d(0, -6px, 0); opacity: 0; }
  18% { opacity: .95; }
  to { transform: translate3d(4px, 28px, 0); opacity: 0; }
}
`;

export const PHONE_TOPBAR_HTML = `<style id="rolanpro-phone-topbar">${PHONE_TOPBAR_CSS}</style>
<script id="rolanpro-phone-topbar-script">
(() => {
  const phone = () => window.matchMedia("(max-width: 767px)").matches;
  const camera = '<span class="staff-photo-empty" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#8FD0B4" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"></path><circle cx="12" cy="13" r="3.2"></circle></svg><span>Добавить фото</span></span>';
  const searchIcon = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="#8FD0B4" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"></circle><path d="M20 20l-3.5-3.5"></path></svg>';
  const holidayOn = () => {
    try { return localStorage.getItem("rp-holiday-logo") !== "off"; } catch (_) { return true; }
  };
  const newYear = () => {
    const now = new Date();
    const month = now.getMonth() + 1;
    const day = now.getDate();
    return (month === 12 && day >= 15) || (month === 1 && day <= 7);
  };
  const user = () => {
    try { return typeof currentUser === "function" ? currentUser() : null; } catch (_) { return null; }
  };
  const closeMenu = () => document.querySelector(".phone-user-menu")?.remove();
  const openMenu = (pill) => {
    closeMenu();
    const person = user();
    const menu = document.createElement("div");
    menu.className = "phone-user-menu";
    menu.setAttribute("role", "menu");
    const add = (label, run) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.addEventListener("click", () => { closeMenu(); run(); });
      menu.appendChild(button);
    };
    add(person?.photo ? "Заменить фото" : "Добавить фото", () => window.crmPickOwnPhoto?.());
    if (person?.role === "installer") add("Профиль", () => window.selectAppView?.("installerProfile"));
    if (person?.role === "owner") add("Проверка ролей", () => window.openRoleTesting?.());
    // Someone with several roles moves between their cabinets here, without signing out.
    for (const card of window.cloudOtherRoleCards?.() ?? []) add("Кабинет: " + window.teamRoleName(card), () => window.cloudSwitchRole(card.id));
    add("Выйти", () => window.logout?.());
    document.body.appendChild(menu);
  };
  const paint = () => {
    const bar = document.querySelector(".app-topbar");
    if (!bar) return;
    const title = bar.querySelector(".topbar-title");
    if (title && holidayOn() && newYear() && !title.querySelector(".phone-logo-snow")) {
      const snow = document.createElement("span");
      snow.className = "phone-logo-snow";
      snow.setAttribute("aria-hidden", "true");
      snow.innerHTML = [8,22,36,51,66,80,93].map((left, index) => '<i style="left:' + left + '%;animation-delay:' + (-index * 0.55) + 's"></i>').join("");
      title.appendChild(snow);
    }
    if (!bar.querySelector(".phone-search-toggle")) {
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "phone-search-toggle";
      toggle.setAttribute("aria-label", "Поиск");
      toggle.innerHTML = searchIcon;
      toggle.addEventListener("click", () => {
        bar.classList.toggle("is-search-open");
        if (bar.classList.contains("is-search-open")) bar.querySelector("#global-search")?.focus();
      });
      const actions = bar.querySelector(".topbar-actions");
      if (actions) actions.insertBefore(toggle, actions.firstChild);
      else bar.appendChild(toggle);
    }
    bar.querySelectorAll(".installer-search-toggle").forEach((node) => node.remove());
    const pill = bar.querySelector(".topbar-user-pill");
    const person = user();
    if (pill && person && !person.photo) {
      const avatar = pill.querySelector(".topbar-avatar, .rolanpro-top-user-avatar");
      if (avatar && !avatar.querySelector(".staff-photo-empty") && !avatar.querySelector("img")) avatar.innerHTML = camera;
    }
    if (pill && pill.dataset.phonePhotoBound !== "1") {
      pill.dataset.phonePhotoBound = "1";
      pill.setAttribute("role", "button");
      pill.setAttribute("tabindex", "0");
      pill.setAttribute("aria-label", "Профиль");
      const tap = (event) => {
        if (!phone()) {
          if (!user()?.photo) {
            event.preventDefault();
            window.crmPickOwnPhoto?.();
          }
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        // Without a photo the tap goes straight to adding one, except for someone with several roles:
        // the switch between their cabinets is in this menu («Добавить фото» is there too).
        if (!user()?.photo && !(window.cloudOtherRoleCards?.() ?? []).length) window.crmPickOwnPhoto?.();
        else openMenu(pill);
      };
      pill.addEventListener("click", tap);
      pill.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") tap(event);
      });
    }
  };
  document.addEventListener("click", (event) => {
    const menu = document.querySelector(".phone-user-menu");
    if (menu && event.target instanceof Node && !menu.contains(event.target) && !event.target.closest?.(".topbar-user-pill")) closeMenu();
  });
  const tick = () => paint();
  tick();
  new MutationObserver(tick).observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener("resize", tick, { passive: true });
})();
</script>`;
