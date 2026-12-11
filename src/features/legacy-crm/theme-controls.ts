import { CRM_THEME_ATTRIBUTE, CRM_THEME_CHANGE, CRM_THEME_TOGGLE } from "../crm-shell/theme-preference";
import { BEFORE_PAINT_SCRIPT } from "./before-paint";

/** A direct field/office view has its own switch; a working iframe uses the parent toolbar. */
export const LEGACY_THEME_CONTROLS_SCRIPT = `(() => {
  if (window.top !== window.self) return;
  const root = document.documentElement;
  const attribute = ${JSON.stringify(CRM_THEME_ATTRIBUTE)};
  const change = ${JSON.stringify(CRM_THEME_CHANGE)};
  const toggle = ${JSON.stringify(CRM_THEME_TOGGLE)};
  const hostSelector = '#app > .app-shell:is(.role-owner, .role-manager, .role-measurer, .role-installer) .app-sidebar .sidebar-logout-label';

  function syncSwitch() {
    const host = document.querySelector(hostSelector)?.closest('button')?.parentElement;
    if (!host) return;
    let control = host.querySelector('[data-crm-theme-toggle]');
    if (root.hasAttribute('data-rp-classic-entry') || root.getAttribute('data-rp-style') === 'classic') {
      control?.remove();
      return;
    }
    if (!control) {
      control = document.createElement('button');
      control.type = 'button';
      control.className = 'rolanpro-style-toggle rp-crm-theme-toggle';
      control.setAttribute('data-crm-theme-toggle', '');
      control.setAttribute('aria-label', 'Тёмная тема');
      control.addEventListener('click', () => window.dispatchEvent(new Event(toggle)));
      host.appendChild(control);
    }
    const emerald = root.getAttribute(attribute) === 'emerald';
    const pressed = String(emerald);
    if (control.getAttribute('aria-pressed') !== pressed) control.setAttribute('aria-pressed', pressed);
    const nextLabel = emerald ? 'Светлая тема' : 'Тёмная тема';
    if (control.textContent !== nextLabel) control.textContent = nextLabel;
  }
${BEFORE_PAINT_SCRIPT}
  window.addEventListener(change, syncSwitch);
  const observer = new MutationObserver(() => beforePaint(syncSwitch));
  observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-rp-style', 'data-rp-classic-entry'] });
  beforePaint(syncSwitch);
})();`;

export const LEGACY_THEME_CONTROLS_HTML = `<script id="rolanpro-crm-legacy-theme-controls">${LEGACY_THEME_CONTROLS_SCRIPT}</script>`;
