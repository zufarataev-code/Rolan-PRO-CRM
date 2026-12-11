/** One device preference for the React screens, standalone staff screens and legacy frames. */
export const CRM_THEME_KEY = "rolanpro.crm.theme.v1";
export const CRM_THEME_ATTRIBUTE = "data-rp-crm-theme";
export const CRM_THEME_CHANGE = "rp-crm-theme-change";
export const CRM_THEME_TOGGLE = "rp-crm-theme-toggle";

// This deliberately runs before first paint. Also embedded verbatim in the legacy
// HTML (which does not use the React layout); the manual roll-back entry is scoped
// out in CSS. No user data or role claims are put in the preference.
export const CRM_THEME_SCRIPT = `(() => {
  const key = ${JSON.stringify(CRM_THEME_KEY)};
  const attribute = ${JSON.stringify(CRM_THEME_ATTRIBUTE)};
  const signal = ${JSON.stringify(CRM_THEME_CHANGE)};
  const toggle = ${JSON.stringify(CRM_THEME_TOGGLE)};
  const root = document.documentElement;
  const normal = (value) => value === 'emerald' ? 'emerald' : 'light';
  const saved = () => {
    try { return window.localStorage.getItem(key); }
    catch { return null; }
  };
  let theme = normal(saved());
  root.setAttribute(attribute, theme);
  const apply = (next) => {
    if (theme === next) return;
    theme = next;
    root.setAttribute(attribute, next);
    window.dispatchEvent(new Event(signal));
  };
  window.addEventListener(toggle, () => {
    const next = theme === 'emerald' ? 'light' : 'emerald';
    try { window.localStorage.setItem(key, next); }
    catch { /* private browsers can still change the current view */ }
    apply(next);
  });
  window.addEventListener('storage', (event) => {
    if (event.key === key || event.key === null) apply(normal(saved()));
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) apply(normal(saved() ?? root.getAttribute(attribute)));
  });
})();`;

export const CRM_THEME_HTML = `<script id="rolanpro-crm-theme">${CRM_THEME_SCRIPT}</script>`;
