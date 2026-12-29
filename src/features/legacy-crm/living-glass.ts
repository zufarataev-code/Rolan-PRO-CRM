/**
 * Signed-in screens still rendered by the working CRM, including those inside
 * /crm. The authenticated workspace is the boundary for this theme.
 */
const THEME = 'html:not([data-rp-classic-entry]):is([data-rp-embed="1"], :not([data-rp-style="classic"]))';
const ROLE_SHELL = "#app > .app-shell:is(.role-owner, .role-manager, .role-measurer, .role-installer)";
const WORKSPACE = `body:has(> ${ROLE_SHELL})`;
const OFFICE = `${THEME} ${WORKSPACE}`;
const EMBEDDED = `${THEME}[data-rp-embed="1"] ${WORKSPACE}`;
const SHELL = `${OFFICE} .app-shell`;
const OFFICE_LAYOUT = `${SHELL}:is(.role-owner, .role-manager)`;
const FIELD_SHELL = `${SHELL}:is(.role-measurer, .role-installer)`;
const EMERALD = `${THEME}[data-rp-crm-theme="emerald"]`;
const LIGHT_THEME = `${THEME}:not([data-rp-crm-theme="emerald"])`;
const UI = `${OFFICE} :is(.app-content, .modal-content, .ai-agent-panel, .kanban-fullscreen)`;
const NON_DOCUMENT = ":not(.pdf-document, .pdf-document *, .gm-style, .gm-style *)";
const FORM_FIELD = ':is(input:not([type="checkbox"], [type="radio"], [type="range"], [type="color"], [type="hidden"]), select, textarea)';

/**
 * Owner, 2026-12-13: «на светлом фоне в некоторых окнах белые буквы, они не видны» (project card, dark theme:
 * «КП и документы», Invoice, «Заказ-наряд», the total and the headings of «Состав проекта», «Расходы проекта»).
 *
 * The working CRM's own stylesheet paints these boxes white or near-white and gives them no text colour, and no
 * layer of the new look repaints them. In the dark theme the text tokens are light, so the text inherited light
 * on a light box. Inside such a box the ink is now the light theme's: the box stays as it is, its text reads.
 * The list is checked against the stylesheet by living-glass-light-boxes.test.ts, so a new light box cannot be
 * added without landing here or being repainted by a layer.
 */
export const LIGHT_BOXES = [
  "account-order-card", "account-stat", "act-signature-pad", "addr-suggest-box", "addr-suggest-item",
  "address-card-mini", "address-overlay-card", "address-overlay-head", "client-autofill-note", "client-request-card",
  "crm-notice-card", "cut-piece-card", "cut-roll-run", "cut-roll-run-controls", "cut-sheet-strip",
  "dispatch-map-canvas", "erp-intake-segment", "film-cut-variant-card", "install-chip", "install-progress",
  "install-quick", "manager-add-room-card", "manager-glass-card", "manager-measure-body",
  "manager-measure-confirm-one", "manager-measure-confirm-row", "manager-measure-footer", "manager-measure-header", "manager-measure-kpi",
  "manager-measure-progress-no", "manager-measure-room", "manager-removal-check", "manager-results-panel",
  "manager-room-film-control", "manager-room-film-disclosure", "manager-room-focus", "manager-size-placeholder",
  "manager-smart-cashier-item", "manager-smart-control", "manager-smart-zone", "manager-window-card",
  "manager-window-card-head", "manager-window-service-bar", "manager-window-type-btn", "map-area-stat",
  "measure-mini-row", "measure-panel", "measure-photo-thumb", "measure-scope-btn", "measure-scope-icon",
  "mm-window-navigator", "mm-window-photos",
  "measure-smart-template", "measure-type-card", "ops-lane", "ops-stage-card", "order-addon-card",
  "order-builder-preview", "order-clean-card", "order-clean-card-body", "order-clean-mini", "order-command-section",
  "order-command-section-head", "order-passport-action", "order-passport-fact", "order-passport-side",
  "order-service-icon", "order-variant-card", "order-workspace-tile", "portal-request-panel",
  "project-card-crew-list", "project-cashier-flow", "project-command-metric", "project-direction-card",
  "project-estimate-assignee", "project-estimate-kpi", "project-estimate-quick-card", "project-expense-row",
  "project-expenses", "project-feed-check", "project-feed-context", "project-feed-doc", "project-feed-gate",
  "project-feed-next", "project-feed-section", "project-feed-services", "project-more-menu-body",
  "project-profit-card", "project-recommendation", "project-recommendations", "project-service-edit",
  "project-service-fact", "project-service-footer", "project-service-ledger", "project-service-list", "qe-bar",
  "qe-checks-card", "qe-client-results", "qe-client-selected", "qe-expenses", "qe-form", "qe-hired", "qe-pricing",
  "qe-summary-profit", "qe-supply", "qe-supply-auto", "qe-svc", "quick-production-details", "rates-back",
  "rates-group", "rates-row", "rates-row-missing", "rates-tile", "rates-tile-warn", "rp-dirwin-foot",
  "rp-dirwin-owner", "rp-dirwin-pick", "rp-dirwin-row", "rp-dirwin-steps", "rp-intake-service", "rp-kpsum",
  "rp-kpsum-contact", "rp-kpwin-dir", "rp-kpwin-frame", "rp-kpwin-full-btn", "rp-kpwin-views", "rp-lineopt-add", "rp-lineopt-chip", "rp-service-mode",
  "rp-wiz-direction", "service-direction-card-icon", "service-directory-body", "service-directory-head",
  "service-directory-row", "service-editor-panel", "service-pricing-block-icon", "service-pricing-costs",
  "service-pricing-metric", "smart-install-inline", "smart-install-plan", "smart-kp-row", "smart-room-diagram",
  "smart-toggle", "tech-panel-chip", "work-item-card", "work-people", "work-type-chip",
] as const;
/** Light utility fills the layer does not darken (slate and gray ones it does). */
const LIGHT_UTILITIES = ["amber", "blue", "cyan", "emerald", "green", "indigo", "orange", "purple", "red", "rose", "teal", "violet", "yellow", "sky"]
  .flatMap((hue) => [`.bg-${hue}-50`, `.bg-${hue}-100`]);
const LIGHT_BOX_SELECTOR = [...LIGHT_BOXES.map((name) => `.${name}`), ...LIGHT_UTILITIES, ".topbar-user-pill"].join(", ");
/**
 * Owner, 2026-12-20, measurer's phone, light theme: «Документы», «Заказ-наряд», «ТЗ-лист» white on white.
 * The phone screens of the measurer and the installer give the whole work area light ink (#EAF7F1) in every
 * theme, and the light-box rule below held for the dark theme only, so the light theme missed them. The same screens paint their task
 * cards light with !important in every theme too. Every theme now keeps dark ink inside a light box, at the
 * weight the dark-theme rule had.
 */
const ANY_THEME = `${THEME}:is([data-rp-crm-theme], :not([data-rp-crm-theme]))`;
const FIELD_LIGHT_BOX_SELECTOR = ".card, .field-task-card, .field-metric-strip, .field-task-compose";

/** The light theme's ink, for the inside of a box that stays light. */
const LIGHT_INK = `
  --lg-text: #153339;
  --lg-muted: #405f65;
  --lg-accent: #14675d;
  --lg-info-text: #205c8d;
  --lg-success-text: #20664c;
  --lg-warning-text: #805012;
  --lg-danger-text: #9a282d;
  --text: #153339;
  --text-muted: #405f65;
  /* Owner, 2026-12-18: «темный зелёный графа и темные цифры, не видно» — a field inside a light box is
     light too, so its dark digits read on site (#153339 on #fff, 12:1). */
  --lg-input: #ffffff;
  --lg-line: rgb(38 98 104 / .42);
  --lg-divider: rgb(38 98 104 / .2);
  --coast-blue: #245dce;
  --coast-amber: #a05213;
  color: #153339;
  -webkit-text-fill-color: currentColor;
`;
/**
 * Light surfaces that open inside a window of the dark theme: the body of «Расчёт проекта» and of the other workspace
 * windows, the light boxes above, the cards the embed look keeps light, and a printed document on its white sheet.
 * Their headings and tables keep their own dark ink; everything else in the window is light on dark.
 */
const ON_DARK_WINDOW = `:not(.order-workspace-modal-body *, .pdf-document *, ${LIGHT_BOX_SELECTOR}, :is(${LIGHT_BOX_SELECTOR}) *, [data-rp-embed="1"] :is(.card, .bg-white, .erp-intake-card) *)`;

export const LIVING_GLASS_CSS = `
@font-face {
  font-family: Inter;
  src: url("/fonts/brand/InterVariable.woff2") format("woff2");
  font-style: normal;
  font-weight: 100 900;
  font-display: swap;
}

${OFFICE} {
  --lg-ground: #edf6f6;
  --lg-text: #153339;
  --lg-muted: #405f65;
  --lg-accent: #14675d;
  --lg-info-text: #205c8d;
  --lg-success-text: #20664c;
  --lg-warning-text: #805012;
  --lg-danger-text: #9a282d;
  --lg-input: #e2f6f3;
  --lg-elevated: #e1f0ee;
  --lg-line: rgba(38, 98, 104, .27);
  --lg-divider: rgba(38, 98, 104, .16);
  --lg-reflection: linear-gradient(152deg, rgba(255, 255, 255, .44), transparent 52%);
  --lg-panel: var(--lg-reflection), rgba(207, 242, 239, .91);
  --lg-chrome: var(--lg-reflection), rgba(220, 247, 244, .95);
  --lg-shadow: 0 14px 34px rgba(16, 66, 80, .12), inset 0 1px rgba(255, 255, 255, .8);
  --lg-action: linear-gradient(160deg, #19796d, #115a51);
  --lg-action-text: #fff;
  --lg-logo: url("/brand/rolan-pro-logo-dark.svg");
  --lg-font: Inter, system-ui, -apple-system, "Segoe UI", sans-serif;
  --lg-canvas: linear-gradient(180deg, rgb(223 247 245 / .28), rgb(219 245 242 / .45)),
    url("/brand/crm-coastal-glass.webp") center 34% / cover no-repeat;
  --text: var(--lg-text);
  --text-muted: var(--lg-muted);
  --bg: var(--lg-ground);
  --surface: var(--lg-elevated);
  --border: var(--lg-line);
  --rp-line: var(--lg-line);
  --rp-input: var(--lg-input);
  --rp-hero: var(--lg-panel);
  --rp-card-shadow: var(--lg-shadow);
  --brand-light: rgba(32, 133, 117, .14);
  --rpx-display: var(--lg-font);
  --rpx-sunk: rgba(32, 133, 117, .08);
  font-family: var(--lg-font);
  color: var(--text);
  background: var(--lg-canvas) var(--lg-ground);
  background-attachment: fixed;
  color-scheme: only light;
}

${EMERALD} ${WORKSPACE} {
  --lg-ground: #0d2821;
  --lg-text: #effbf5;
  --lg-muted: #bad8ce;
  --lg-accent: #a0ecd0;
  --lg-info-text: #acd9ff;
  --lg-success-text: #9ff0c6;
  --lg-warning-text: #ffdc9f;
  --lg-danger-text: #ffb3b8;
  --lg-input: #1c4236;
  --lg-elevated: #204d40;
  --lg-line: rgb(179 235 215 / .38);
  --lg-divider: rgb(179 235 215 / .22);
  --lg-reflection: linear-gradient(152deg, rgb(199 255 232 / .09), transparent 52%);
  --lg-panel: var(--lg-reflection), rgb(23 65 52 / .92);
  --lg-chrome: var(--lg-reflection), rgb(18 54 43 / .96);
  --lg-shadow: 0 14px 34px rgb(0 20 12 / .28), inset 0 1px 0 rgb(229 255 242 / .15);
  --lg-action: #0f3d30;
  --lg-action-text: #f7fffb;
  --lg-logo: url("/brand/rolanpro-logo-on-dark.svg");
  --lg-canvas: linear-gradient(180deg, rgb(14 49 41 / .54), rgb(12 39 31 / .73)),
    url("/brand/crm-coastal-glass.webp") center 34% / cover no-repeat;
  --rpx-sunk: rgb(160 236 208 / .12);
  --brand-light: rgb(160 236 208 / .14);
  color-scheme: dark;
}

/* Every theme: a box that stays light keeps dark ink (see LIGHT_BOXES and ANY_THEME).
   Owner, 2026-12-20 (screenshot of «Отчёты», «белый текст на белом»): inside the shell's sections the embed
   look paints .card / .bg-white / .erp-intake-card light (EMBED_LOOK_CSS), so in the dark theme they get dark ink too. */
${ANY_THEME} ${WORKSPACE} :is(${LIGHT_BOX_SELECTOR})${NON_DOCUMENT},
${EMERALD}[data-rp-embed="1"] ${WORKSPACE} :is(.card, .bg-white, .erp-intake-card)${NON_DOCUMENT},
${EMERALD}[data-rp-embed="1"] ${WORKSPACE} .order-workspace-modal-body:not(.hist-page)${NON_DOCUMENT} {${LIGHT_INK}}
/* Measurement v2 stays a dark emerald sheet in the dark theme. The light theme paints the same sheet light, with dark letters. */
${ANY_THEME} .manager-measure-modal.mm-v2-on .manager-measure-body,
${ANY_THEME} .manager-measure-modal.mm-v2-on .mm-v2,
${ANY_THEME} .manager-measure-modal.mm-v2-on .mm-v2 :is(small, span, b, button, label, p, input) {
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb !important;
}
${ANY_THEME} .manager-measure-modal.mm-v2-on .mm-v2-kp {
  color: #0b3d30 !important;
  -webkit-text-fill-color: #0b3d30 !important;
}
${ANY_THEME} .manager-measure-modal.mm-v2-on .mm-v2-dim-label {
  fill: #111 !important;
  color: #111 !important;
  -webkit-text-fill-color: #111 !important;
}
${ANY_THEME} .manager-measure-modal.mm-v2-on .mm-v2-field,
${ANY_THEME} .manager-measure-modal.mm-v2-on .mm-v2-field input,
${ANY_THEME} ${WORKSPACE} .manager-measure-modal.mm-v2-on .mm-v2-field input {
  background: #0a221c !important;
  background-color: #0a221c !important;
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb !important;
  caret-color: #f7fffb !important;
}
${ANY_THEME} .manager-measure-modal.mm-v2-on .mm-v2-field.empty { border-color: #f0c27a !important; }
${ANY_THEME} .manager-measure-modal.mm-v2-on .mm-v2-field.filled,
${ANY_THEME} .manager-measure-modal.mm-v2-on .mm-v2-field.active { border-color: #9ef0c4 !important; }
${ANY_THEME} .manager-measure-modal.mm-v2-on .manager-measure-footer,
${ANY_THEME} .manager-measure-modal.mm-v2-on .manager-measure-footer :is(b, span) {
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb !important;
}
${ANY_THEME} .manager-measure-modal.mm-v2-on .mm-v2-amber,
${ANY_THEME} .manager-measure-modal.mm-v2-on .mm-v2-badge.warn,
${ANY_THEME} .manager-measure-modal.mm-v2-on .mm-v2-film.is-warn,
${ANY_THEME} .manager-measure-modal.mm-v2-on .mm-v2-ready.warn,
${ANY_THEME} .manager-measure-modal.mm-v2-on .mm-v2-waste.warn,
${ANY_THEME} .manager-measure-modal.mm-v2-on .mm-v2-kp-warn {
  color: #fff6e8 !important;
  -webkit-text-fill-color: #fff6e8 !important;
  background: #8a4b08 !important;
}
${ANY_THEME} .manager-measure-modal.mm-v2-on .mm-v2-badge.bad,
${ANY_THEME} .manager-measure-modal.mm-v2-on .mm-v2-ready.bad,
${ANY_THEME} .manager-measure-modal.mm-v2-on .mm-v2-waste.bad {
  color: #fff5f5 !important;
  -webkit-text-fill-color: #fff5f5 !important;
  background: #8f2424 !important;
}
${ANY_THEME} .manager-measure-modal.mm-v2-on .mm-v2-pad .frac {
  color: #fff6d8 !important;
  -webkit-text-fill-color: #fff6d8 !important;
  background: #6a4a12 !important;
}
${ANY_THEME} .manager-measure-modal.mm-v2-on .mm-v2-pad .back {
  color: #fff5f5 !important;
  -webkit-text-fill-color: #fff5f5 !important;
  background: #7a3030 !important;
}
${ANY_THEME} .manager-measure-modal.mm-v2-on .mm-v2-pad .go {
  color: #04241c !important;
  -webkit-text-fill-color: #04241c !important;
  background: #9ef0c4 !important;
}
${ANY_THEME} .manager-measure-modal.mm-v2-on .mm-v2-check {
  color: #9ef0c4 !important;
  -webkit-text-fill-color: #9ef0c4 !important;
}
html[data-rp-embed="1"]:not(#_#_) body .manager-measure-modal.mm-v2-on .mm-v2 small,
html[data-rp-embed="1"]:not(#_#_) body .manager-measure-modal.mm-v2-on .mm-v2-row small {
  color: #d7f3e8 !important;
  -webkit-text-fill-color: #d7f3e8 !important;
}
html[data-rp-embed="1"]:not(#_#_) body .manager-measure-modal.mm-v2-on .mm-v2-field input {
  background: #0a221c !important;
  background-color: #0a221c !important;
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb !important;
  caret-color: #f7fffb !important;
}
${LIGHT_THEME} .manager-measure-modal.mm-v2-on,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .manager-measure-body,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .manager-measure-workspace,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .manager-measure-main,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-card,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-row,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .manager-measure-footer {
  background: #ffffff !important;
  background-color: #ffffff !important;
  color: #002e32 !important;
}
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2 :is(small, span, b, button, label, p, input),
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .manager-measure-footer,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .manager-measure-footer :is(b, span),
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2 small,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-row small {
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32 !important;
}
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .manager-measure-footer .measure-visit-chip,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .manager-measure-footer .measure-visit-chip :is(b, span) {
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb !important;
}
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-pill,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-chip,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-tabs,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-tabs button,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-field,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-field input {
  background: #ffffff !important;
  background-color: #ffffff !important;
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32 !important;
  border-color: #b9d3c7 !important;
  caret-color: #002e32 !important;
}
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-chip.on,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-pill.on,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-tabs button.on {
  background: #d2e3da !important;
  background-color: #d2e3da !important;
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32 !important;
  border-color: #004d4f !important;
}
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-add,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-kp {
  background: #004d4f !important;
  background-color: #004d4f !important;
  color: #f7f8f9 !important;
  -webkit-text-fill-color: #f7f8f9 !important;
  border-color: #004d4f !important;
}
${THEME} .tech-sheet .tag {
  color: #7c2d12 !important;
  -webkit-text-fill-color: #7c2d12 !important;
}
${THEME} .cut-roll-run-controls button {
  color: #1e293b !important;
  -webkit-text-fill-color: #1e293b !important;
}
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-film.is-ok,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-badge.ok,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-ready.ok {
  color: #f7f8f9 !important;
  -webkit-text-fill-color: #f7f8f9 !important;
}
html:not([data-rp-crm-theme="emerald"]) #iday .iday-ask input {
  background: #ffffff !important;
  background-color: #ffffff !important;
  color: #004d4f !important;
  -webkit-text-fill-color: #004d4f !important;
}
html[data-rp-crm-theme="emerald"] #iday .iday-ask input {
  background: #0d3a32 !important;
  background-color: #0d3a32 !important;
  color: #f4fff9 !important;
  -webkit-text-fill-color: #f4fff9 !important;
}
html[data-rp-crm-theme="emerald"] .iday-ask input::placeholder {
  color: #f4fff9 !important;
  -webkit-text-fill-color: #f4fff9 !important;
  opacity: 1 !important;
}
${THEME} .tech-window-dims {
  display: block;
  margin-top: 6px;
  text-align: center;
  color: #0f172a !important;
  -webkit-text-fill-color: #0f172a !important;
  background: #ffffff !important;
}
@media (max-width: 767px) {
  ${THEME} .tech-window {
    grid-template-columns: minmax(0, 1fr) !important;
  }
}
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-photo,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-pad,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-extra span,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-pad button {
  background: #ffffff !important;
  background-color: #ffffff !important;
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32 !important;
  border-color: #b9d3c7 !important;
}
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-photo span,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-photo svg {
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32 !important;
  stroke: #002e32 !important;
}
html[data-rp-embed="1"]:not([data-rp-crm-theme="emerald"]):not(#_#_) body .manager-measure-modal.mm-v2-on .mm-v2-field,
html[data-rp-embed="1"]:not([data-rp-crm-theme="emerald"]):not(#_#_) body .manager-measure-modal.mm-v2-on .mm-v2-field input {
  background: #ffffff !important;
  background-color: #ffffff !important;
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32 !important;
  caret-color: #002e32 !important;
}
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-field span,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-sqft,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-sqft span,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-sqft b,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-hint,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-meta b,
${LIGHT_THEME} .manager-measure-modal.mm-v2-on .mm-v2-meta span {
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32 !important;
}

/* The phone's field cards are light only below 768px, where the working CRM paints them light. */
@media (max-width: 767px) {
  ${ANY_THEME} ${WORKSPACE} .app-shell:is(.role-measurer, .role-installer) :is(${FIELD_LIGHT_BOX_SELECTOR})${NON_DOCUMENT} {${LIGHT_INK}}
}

${EMBEDDED},
${SHELL} :is(.app-main, .app-content),
${SHELL} { background: transparent; }

/* Match the iframe canvas to its parent; a different color-scheme paints it opaque. */
${THEME}[data-rp-embed="1"]:has(> body > ${ROLE_SHELL}) {
  background: transparent;
  color-scheme: only light;
}

${EMERALD}[data-rp-embed="1"]:has(> body > ${ROLE_SHELL}) { color-scheme: dark; }

${SHELL} {
  --radius: 16px;
  --radius-sm: 10px;
  --radius-lg: 18px;
  --rp-gradient: var(--lg-action);
  /* Ink that reads on --rp-gradient: white on the light theme's dark green, dark on the dark theme's mint
     (owner, 2026-12-20: white «Расписание» on mint in the dark theme). */
  --rp-gradient-text: var(--lg-action-text);
  --rp-line: var(--lg-line);
  --rp-input: var(--lg-input);
}

${OFFICE} :is(h1, h2, h3, h4, .money, .mono, .font-mono, .pulse-total, .pulse-metric > strong)${NON_DOCUMENT} {
  font-family: var(--lg-font);
}

${OFFICE} :is(.money, .mono, .font-mono, .kpi-value, .orders-kpi-value, .pulse-total, .pulse-metric > strong)${NON_DOCUMENT} {
  font-variant-numeric: tabular-nums;
}

${OFFICE_LAYOUT} .app-content {
  padding-inline: clamp(12px, 2.4vw, 34px);
  padding-top: clamp(14px, 2.4vw, 28px);
}

${EMBEDDED} .app-content { padding-bottom: clamp(16px, 2.4vw, 32px); }
${EMBEDDED} .project-command-mobile-action { bottom: 0; }

${SHELL} :is(.app-topbar, .app-sidebar, .pulse-mobile-header, .mobile-primary-nav) {
  background: var(--lg-chrome);
  border-color: var(--lg-line);
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
  box-shadow: var(--lg-shadow);
  color: var(--text);
}

${SHELL} .pulse-mobile-header { background: var(--lg-chrome) !important; }
${SHELL} :is(.brand-logo-sidebar, .pulse-logo) { content: var(--lg-logo); }
${SHELL} .mobile-primary-nav button.active,
${SHELL} .app-sidebar .nav-item.active {
  background: rgba(32, 133, 117, .14);
  color: var(--lg-accent);
  box-shadow: inset 3px 0 var(--lg-accent);
}
${SHELL} .mobile-primary-nav button.active { box-shadow: inset 0 2px var(--lg-accent); }
${SHELL} .app-sidebar .nav-item.active .nav-icon { color: currentColor; }

${SHELL} :is(.sidebar-user, .topbar-user-pill, .topbar-icon-btn, .sidebar-toggle-btn) {
  background: var(--rpx-sunk);
  border-color: var(--lg-line);
  color: var(--text);
}

${SHELL} .topbar-title h1 {
  color: var(--text);
  font: 650 clamp(1.05rem, 2.3vw, 1.45rem)/1.2 var(--lg-font);
  letter-spacing: -.025em;
}

${EMBEDDED} .app-topbar {
  grid-template-columns: minmax(0, 1fr) minmax(12rem, 1fr) auto;
}

${EMBEDDED} .topbar-actions > select {
  min-inline-size: 3.5rem;
}

@media (max-width: 1180px) {
  ${EMBEDDED} .app-topbar {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  ${EMBEDDED} .topbar-title h1 {
    white-space: normal;
    overflow-wrap: anywhere;
  }
}

${SHELL} .mobile-fab {
  background: var(--lg-action);
  color: var(--lg-action-text);
  box-shadow: 0 8px 26px rgba(16, 66, 80, .23);
}

/* Mobile staff already have their own navigation and geometry; recolor only. */
${FIELD_SHELL} :is(.field-task-card, .field-metric-strip, .field-calendar-toggle,
  .field-task-compose, .field-task-row, .field-day-hero, .field-day-next) {
  background: var(--lg-panel);
  border-color: var(--lg-line);
  color: var(--text);
  box-shadow: var(--lg-shadow);
}
${FIELD_SHELL} :is(.field-day-hero, .field-day-next) :is(p, span, small) { color: var(--text-muted); }
${FIELD_SHELL} :is(.field-day-time, .field-task-kicker, .field-section-head button, .topbar-eyebrow) { color: var(--lg-accent); }
${FIELD_SHELL} :is(.field-task-card h3, .field-metric-strip strong, .field-task-compose > summary) { color: var(--text); }
${FIELD_SHELL} :is(.field-task-card .field-task-meta, .field-metric-strip small, .mobile-primary-nav button) { color: var(--text-muted); }
${FIELD_SHELL} .mobile-primary-nav button.active {
  background: var(--rpx-sunk);
  color: var(--lg-accent);
}
${FIELD_SHELL} :is(.field-task-actions, .field-task-actions > *, .field-metric-strip > div) {
  background: var(--lg-input);
  border-color: var(--lg-divider);
  color: var(--text);
}
${FIELD_SHELL} :is(.field-task-actions .field-primary-action, .field-day-next button, .field-calendar-toggle button.active) {
  background: var(--lg-action);
  color: var(--lg-action-text);
}
${FIELD_SHELL} .field-calendar-toggle button:not(.active) { color: var(--text-muted); }

${SHELL} .rp-crm-theme-toggle {
  min-height: 36px;
  border: 1px solid var(--lg-line);
  border-radius: .625rem;
  background: var(--rpx-sunk);
  opacity: 1;
  color: var(--text);
}
${SHELL} .rp-crm-theme-toggle:hover { border-color: var(--lg-accent); }

/* Panels shared by registries, command views and the agent. */
${UI} :is(
  .card, .pw-panel, .pw-funnel, .orders-command-panel, .orders-kpi-card,
  .kanban-column, .kanban-fullscreen-bar, .calendar-toolbar, .calendar-month-workspace,
  .dispatch-workspace, .pulse-revenue, .pulse-metric, .project-command-hero,
  .project-command-card, .project-command-mobile-action, .erp-intake-card
)${NON_DOCUMENT} {
  background: var(--lg-panel);
  border-color: var(--lg-line);
  box-shadow: var(--lg-shadow);
}

${UI} :is(.orders-command-panel, .pulse-revenue, .project-command-hero) {
  backdrop-filter: blur(10px) saturate(115%);
}

${UI} :is(
  .kanban-card, .kanban-col-head, .kanban-drag-handle, .kanban-icon-btn,
  .project-command-fact, .project-command-status,
  .dispatch-day-head, .dispatch-week-head, .calendar-mode-switch, .calendar-nav-button,
  .calendar-event-card, .calendar-sticky-head th, .order-workspace-modal-head, .rp-cashier-foot,
  .erp-intake-footer, .order-client-panel
)${NON_DOCUMENT} {
  background: var(--lg-input);
  border-color: var(--lg-line);
  color: var(--text);
}

/* Owner, 2026-12-20 (screenshot of «Расчёт проекта перед КП»): the head above takes the theme's field colour,
   dark in the dark theme, while the working CRM still paints its title #0f172a and its kicker in the workspace
   colour, so they read dark on dark. The title and the kicker follow the theme's ink here. */
${UI} .order-workspace-modal-head${NON_DOCUMENT} :is(h3, .order-workspace-modal-kicker) {
  color: var(--text);
}
${UI} .order-workspace-modal-head${NON_DOCUMENT} .order-workspace-modal-kicker {
  color: var(--lg-accent);
}

${UI} .project-command-contact {
  min-width: 0;
  max-width: 100%;
  background: var(--lg-input);
  border-color: var(--lg-line);
  color: var(--text);
}

${UI} a.project-command-contact[href^="mailto:"] {
  display: inline-flex;
  white-space: normal;
  overflow-wrap: anywhere;
}

${UI} .project-command-contact.wa {
  color: var(--lg-accent);
}

${UI} .project-command-contact:is(.edit, .muted) {
  color: var(--lg-muted);
}

${UI} :is(.card, .kanban-card, .pulse-metric, .orders-kpi-card) {
  transition: border-color .18s ease, box-shadow .18s ease;
}

${UI} :is(button.card, .kanban-card, .pulse-metric):hover {
  border-color: rgba(32, 133, 117, .45);
  box-shadow: var(--lg-shadow);
}

${OFFICE} :is(.kanban-fullscreen, .ai-agent-panel, .modal-content) {
  background: var(--lg-chrome);
  border-color: var(--lg-line);
  color: var(--text);
  box-shadow: var(--lg-shadow);
}

${OFFICE} .ai-agent-panel { border-color: var(--lg-line) !important; }
${OFFICE} .ai-agent-header {
  background: var(--lg-chrome) !important;
  color: var(--lg-text) !important;
}
${OFFICE} .ai-agent-header .ai-agent-close { color: inherit; }
${OFFICE} .ai-agent-panel .space-y-3 > section[style] {
  background: var(--lg-panel) !important;
  border-inline-start-width: 3px;
}
/* The agent panel stays a light box, but these insight cards are painted dark in the dark theme. */
${EMERALD} ${WORKSPACE} .ai-agent-panel .space-y-3 > section[style],
${EMERALD} ${WORKSPACE} .ai-agent-panel .space-y-3 > section[style] :is(div, span, button, p, b, strong) {
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb !important;
}
${EMBEDDED} .ai-agent-panel { box-shadow: none; }
${OFFICE} .modal-backdrop { background: rgba(4, 16, 12, .66); }
${OFFICE} .modal-content .pdf-document {
  color-scheme: light;
  color: #16212f;
  background: white;
}

${OFFICE} :is(#rolanpro-calculator-panel, #rolanpro-calculator-bar) {
  background: var(--lg-chrome);
  border-color: var(--lg-line);
  color: var(--lg-text);
  font-family: var(--lg-font);
}

${OFFICE} #rolanpro-calculator-close {
  background: var(--lg-input);
  border-color: var(--lg-line);
  border-radius: 10px;
  color: var(--lg-text);
}

${OFFICE} #rolanpro-calculator-frame {
  background: var(--lg-ground);
}

${OFFICE} :is(.app-shell, .modal-content, .ai-agent-panel) ${FORM_FIELD}${NON_DOCUMENT},
${SHELL} .topbar-search input {
  min-width: 0;
  background-color: var(--lg-input);
  color: var(--lg-text);
  border-color: var(--lg-line);
  border-radius: 10px !important;
  box-shadow: none;
}

/* Owner, 2026-12-20: «мы вообще не применяем овальные окна (поля)». The completed-project entry card's fields
   have the stage card's square 4px corners, not the rounded ones of the rest of the layer. */
${OFFICE} :is(.app-shell, .modal-content, .ai-agent-panel) .hist-card ${FORM_FIELD}${NON_DOCUMENT} {
  border-radius: 4px !important;
}

${OFFICE} :is(.app-shell, .modal-content, .ai-agent-panel) ${FORM_FIELD}::placeholder {
  color: var(--lg-muted);
  opacity: .8;
}

${OFFICE} :is(.app-shell, .modal-content, .ai-agent-panel) :focus-visible {
  outline: 2px solid var(--lg-accent);
  outline-offset: 3px;
}

${OFFICE} :is(.app-shell, .modal-content, .ai-agent-panel) ${FORM_FIELD}:focus {
  border-color: var(--lg-accent);
  box-shadow: 0 0 0 2px rgba(32, 133, 117, .25);
}

${OFFICE} :is(.app-shell, .modal-content, .ai-agent-panel) :is(.btn-primary, .pulse-report-link),
${SHELL} :is(.pulse-period, .orders-view-toggle, .orders-period-toggle, .calendar-mode-switch) button.active {
  background: var(--lg-action) !important;
  color: var(--lg-action-text) !important;
  -webkit-text-fill-color: var(--lg-action-text) !important;
  border: 1px solid #8fd0b4 !important;
  box-shadow: inset 0 1px rgba(255,255,255,.4), 0 6px 18px rgba(4, 24, 17, .19);
}
${OFFICE} :is(.app-shell, .modal-content, .ai-agent-panel) .btn-primary:disabled {
  opacity: 1 !important;
  background: #0a2c24 !important;
  color: #d7f3e8 !important;
  -webkit-text-fill-color: #d7f3e8 !important;
  border-color: #8fd0b4 !important;
}

${OFFICE} :is(.app-shell, .modal-content, .ai-agent-panel) .btn-ghost {
  background: var(--rpx-sunk);
  border-color: var(--lg-line);
  color: var(--text);
}
/* The KP cost panel stays light, so its add-cost control keeps dark ink. */
${OFFICE} .modal-content .rp-kpwin-costs [data-kp-add-cost],
${OFFICE} .modal-content .rp-kpwin-costs .rp-kpwin-add :is(input, select) {
  color: #10213b !important;
  -webkit-text-fill-color: #10213b !important;
  background: #fff !important;
  border: 1px solid #64748b !important;
}

${OFFICE} :is(.app-shell, .modal-content, .ai-agent-panel) .btn-ghost:hover {
  background: rgba(32, 133, 117, .16);
  border-color: rgba(32, 133, 117, .42);
}

/* The project's document buttons («КП и документы», «Invoice», «Заказ-наряд», «ТЗ-лист») sit straight on the
   project photo, where the see-through ghost surface left the light theme's dark ink on a grey photo (3.3–4.4:1
   in the contrast crawl). They stand on the theme's solid field surface instead. */
${OFFICE} :is(.app-shell, .modal-content, .ai-agent-panel) :is(.btn-ghost.project-feed-btn, .btn-ghost.project-feed-btn:hover) {
  background: var(--lg-input);
  border-color: var(--lg-line);
  color: var(--text);
}

/* Owner, 2026-12-20: «текст на белом фоне — это не допустимо». On the phone the measurer's and the installer's
   screens lie on a dark photo in every theme, so a see-through ghost button («← Замеры», «Документы») showed the
   light theme's dark ink on dark. There a ghost button stands on the theme's own solid field surface, the same
   as the chips «Звонок», «Почта», «Карточка» beside it. */
@media (max-width: 767px) {
  ${FIELD_SHELL} .app-content :is(.btn-ghost, .btn-ghost:hover)${NON_DOCUMENT} {
    background: var(--lg-input);
    border-color: var(--lg-line);
    color: var(--text);
  }
}

${SHELL} :is(.pulse-period, .orders-view-toggle, .orders-period-toggle, .calendar-mode-switch) button:not(.active) {
  color: var(--text-muted);
}

${UI} :is(.bg-white, .bg-slate-50, .bg-slate-100, .bg-gray-50, .bg-gray-100)${NON_DOCUMENT} {
  background-color: var(--lg-input);
}

${UI} :is(.border, .border-b, .border-t, .border-slate-100, .border-slate-200, .border-gray-100, .border-gray-200)${NON_DOCUMENT} {
  border-color: var(--lg-divider);
}

${UI} :is(.hover\\:bg-slate-50, .hover\\:bg-gray-50, .hover\\:bg-blue-50):hover${NON_DOCUMENT} {
  background-color: rgba(32, 133, 117, .11);
}

${UI} :is(.text-slate-950, .text-slate-900, .text-slate-800, .text-gray-900, .text-gray-800)${NON_DOCUMENT} {
  color: var(--text);
}

${UI} :is(.text-slate-700, .text-slate-600, .text-slate-500, .text-slate-400,
  .text-gray-700, .text-gray-600, .text-gray-500, .text-gray-400)${NON_DOCUMENT} {
  color: var(--text-muted);
}

/* Preserve semantic fills. Neutral descendants inside tinted boxes stay dark. */
${UI} :is(
  .bg-amber-50, .bg-amber-100, .bg-blue-50, .bg-blue-100, .bg-cyan-50, .bg-emerald-50,
  .bg-emerald-100, .bg-green-50, .bg-green-100, .bg-indigo-50, .bg-orange-50, .bg-purple-50,
  .bg-red-50, .bg-red-100, .bg-sky-50, .bg-violet-50, .bg-yellow-50
)${NON_DOCUMENT} {
  --text: #152b24;
  --text-muted: #425a52;
  --lg-info-text: #1d4e7e;
  --lg-success-text: #166343;
  --lg-warning-text: #805012;
  --lg-danger-text: #9a282d;
  background: var(--lg-tint);
}

${UI} :is(.bg-amber-50, .bg-amber-100, .bg-orange-50, .bg-yellow-50) { --lg-tint: #fffbeb; }
${UI} :is(.bg-blue-50, .bg-blue-100, .bg-sky-50, .bg-cyan-50, .bg-indigo-50) { --lg-tint: #eff6ff; }
${UI} :is(.bg-emerald-50, .bg-emerald-100, .bg-green-50, .bg-green-100) { --lg-tint: #d1fae5; }
${UI} :is(.bg-purple-50, .bg-violet-50) { --lg-tint: #f5f3ff; }
${UI} :is(.bg-red-50, .bg-red-100) { --lg-tint: #fef2f2; }

${UI} :is(.text-blue-600, .text-blue-700, .text-sky-600, .text-sky-700)${NON_DOCUMENT} { color: var(--lg-info-text); }
${UI} :is(.text-emerald-600, .text-emerald-700, .text-green-600, .text-green-700)${NON_DOCUMENT} { color: var(--lg-success-text); }
${UI} :is(.text-amber-600, .text-amber-700, .text-orange-600, .text-orange-700)${NON_DOCUMENT} { color: var(--lg-warning-text); }
${UI} :is(.text-red-600, .text-red-700, .text-rose-600, .text-rose-700)${NON_DOCUMENT} { color: var(--lg-danger-text); }

${UI} table${NON_DOCUMENT} {
  border-color: var(--lg-line);
  font-variant-numeric: tabular-nums;
}
${UI} th${NON_DOCUMENT} { color: var(--text-muted); font-weight: 650; }
${UI} :is(th, td)${NON_DOCUMENT} { border-color: var(--lg-divider); }
${UI} :is(.table-row, tr[onclick]):hover${NON_DOCUMENT} { background: rgba(32, 133, 117, .1); }
${UI} :is(.empty-state, .orders-command-subtitle, .orders-kpi-label, .orders-filter-field label, .orders-summary-line,
  .pulse-scope, .pulse-footnote, .pulse-empty, .pulse-bar-col small, .pulse-metric-copy small,
  .project-command-meta, .project-command-fact span, .project-command-card-sub, .project-command-visit-main span) {
  color: var(--text-muted);
}
${UI} :is(.orders-command-title, .orders-kpi-value, .project-command-title, .project-command-fact strong,
  .project-command-card-title, .project-command-status b, .pw-today-head h2, .pulse-heading h2) {
  color: var(--text);
}
${UI} :is(.pw-today-kicker, .pulse-total, .calendar-nav-button, .project-command-kicker) { color: var(--lg-accent); }

${UI} :is(.dispatch-calendar-pane, .dispatch-map-pane, .dispatch-time-grid, .dispatch-day-grid, .calendar-month-cell) {
  background-color: var(--lg-input);
  color: var(--text);
}
${UI} .calendar-month-cell.outside { color: var(--text-muted); }
${UI} .dispatch-day-column {
  background-image: repeating-linear-gradient(to bottom, transparent 0 calc(var(--dispatch-hour-height) - 1px),
    var(--lg-divider) calc(var(--dispatch-hour-height) - 1px) var(--dispatch-hour-height));
}
${UI} :is(.calendar-event-title, .calendar-event-time) { color: var(--text); }
${UI} :is(.calendar-event-meta, .calendar-legend, .dispatch-hour-label) { color: var(--text-muted); }
${UI} :is(.calendar-nav-button, .calendar-month-cell):hover { background: rgba(32, 133, 117, .12); }
${UI} :is(.calendar-month-cell.today, .dispatch-week-head .today) {
  background: rgba(32, 133, 117, .15);
  color: var(--lg-accent);
}
${UI} :is(.dispatch-day-column.today, .calendar-month-cell, .dispatch-day-column) { border-color: var(--lg-divider); }
${UI} .pulse-chart i { background: var(--lg-action); }

${SHELL} .pulse-layout { gap: clamp(12px, 2vw, 26px); }
${SHELL} .pulse-metrics {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-content: start;
  gap: 10px;
}
${SHELL} .pulse-metric {
  display: grid;
  grid-template-columns: 36px minmax(0, 1fr);
  align-content: start;
  gap: 8px;
  min-height: 100%;
  padding: clamp(10px, 1.5vw, 16px);
  border: 1px solid var(--lg-line);
}
${SHELL} .pulse-metric-icon { width: 36px; height: 36px; border-radius: 10px; }
${SHELL} .pulse-metric-copy { grid-column: 1 / -1; grid-row: 2; }
${SHELL} .pulse-metric > strong { justify-self: end; }
${SHELL} .pulse-metric .pulse-arrow { grid-column: 2; grid-row: 3; justify-self: end; line-height: 1; }
${SHELL} .pulse-report-link { grid-column: 1 / -1; margin-top: 0; }
${SHELL} .pulse-operations,
${SHELL} .pulse-bar-track { border-color: var(--lg-line); }

@media (max-width: 760px) {
  ${UI} .card:has(> .overflow-x-auto > table) { padding-inline: 12px; }
  ${SHELL} .pulse-revenue { border: 1px solid var(--lg-line); padding: 14px; }
  ${UI} .finance-primary-kpi { padding: 12px; }
  ${UI} .grid:has(> .finance-primary-kpi) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  ${UI} .finance-primary-kpi .kpi-value { font-size: clamp(1rem, 4.4vw, 1.55rem); }
}

/* Approved customer-card palette. Scope to existing data/field hooks, so this
   changes appearance only and does not put a second card or action path in CRM. */
${UI} .card:has(> div > [data-client-projects]),
${UI}.workspace-modal:has(#client-contact-phone, .client-passport) {
  --client-card-banner: #064e53;
  --client-card-white: #f4ffff;
  --client-card-surface: #edf7f7;
  --client-card-tile: #e2f1f1;
  --client-card-rule: #a8c7c8;
  --client-card-text: #103c42;
  --client-card-muted: #405e63;
  --client-card-action: #14675d;
  min-width: 0;
  background: var(--client-card-surface);
  border-color: var(--client-card-rule);
  color: var(--client-card-text);
}
${EMERALD} ${WORKSPACE} :is(.card:has(> div > [data-client-projects]), .workspace-modal:has(#client-contact-phone, .client-passport)) {
  --client-card-banner: #07504b;
  --client-card-surface: #112f2a;
  --client-card-tile: #1b4239;
  --client-card-rule: #43766f;
  --client-card-text: #f0fbf5;
  --client-card-muted: #b8d8cd;
  --client-card-action: #aaeace;
}
/* The contacts editor body stays dark emerald, with light labels on the fields. */
${UI}.workspace-modal:has(#client-contact-phone) {
  background: #0b2c28 !important;
  color: #f4fff9 !important;
}
${UI}.workspace-modal:has(#client-contact-phone) :is(label, p, .text-gray-500, .text-sm) {
  color: #d5f3e6 !important;
}
${UI}.workspace-modal:has(#client-contact-phone) :is(input, select, textarea) {
  background: #123832 !important;
  color: #f4fff9 !important;
  border-color: #43766f !important;
}

${UI} .grid:has(> .card > div > [data-client-projects]) {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 400px), 1fr));
  align-items: start;
  gap: 14px;
}
${UI} .card:has(> div > [data-client-projects]) {
  padding: 0;
  border-radius: 12px;
  overflow-wrap: anywhere;
}
${UI} .card:has(> div > [data-client-projects]) > div { padding-inline: 14px; }
${UI} .card:has(> div > [data-client-projects]) > .flex:first-child,
${UI}.workspace-modal:has(#client-contact-phone) > .flex:first-child {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 9px;
  padding: 15px 14px 12px;
  color: var(--client-card-white);
  background: var(--client-card-banner);
  border-radius: 11px 11px 0 0;
}
${UI} .card:has(> div > [data-client-projects]) > .flex:first-child > div { min-width: 0; }
${UI} .card:has(> div > [data-client-projects]) > .flex:first-child > .tag {
  flex: none;
  border: 1px solid #8fc9c4;
  border-radius: 3px;
  color: var(--client-card-white);
  background: transparent;
}
${UI} .card:has(> div > [data-client-projects]) > .flex:first-child .font-semibold,
${UI}.workspace-modal:has(#client-contact-phone) > .flex:first-child h3 {
  color: var(--client-card-white);
  font-size: clamp(1.1rem, 2vw, 1.42rem);
  line-height: 1.22;
  letter-spacing: -.025em;
}
${UI} .card:has(> div > [data-client-projects]) > .flex:first-child :is(a, .text-gray-600, .text-gray-700, .text-blue-700),
${UI}.workspace-modal:has(#client-contact-phone) > .flex:first-child :is(p, .text-blue-600) {
  color: #dcf4ef !important;
}
${UI} .card:has(> div > [data-client-projects]) > div:has(> [data-client-projects]) {
  border-color: var(--client-card-rule);
}
${UI} .card:has(> div > [data-client-projects]) > div > .grid {
  /* The older phone stylesheet forces one column and wide spacing. */
  display: grid !important;
  grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
  gap: 1px !important;
  overflow: hidden;
  border: 1px solid var(--client-card-rule);
  border-radius: 6px;
  background: var(--client-card-rule);
}
${UI} .card:has(> div > [data-client-projects]) > div > .grid > div {
  padding: 7px 9px;
  background: var(--client-card-tile);
}
${UI} [data-client-projects] .client-project-row {
  flex-wrap: wrap;
  gap: 3px 9px;
  min-height: 44px;
  border-color: var(--client-card-rule);
  border-radius: 6px;
  color: var(--client-card-text);
  background: var(--client-card-tile);
  overflow-wrap: anywhere;
}
${UI} [data-client-projects] .client-project-row:hover { border-color: var(--client-card-action); }
${UI} .card:has(> div > [data-client-projects]) > .flex:has(> .btn-ghost) > :is(.btn-ghost, a) {
  min-height: 44px;
  white-space: normal;
}
${UI} .card:has(> div > [data-client-projects]) > div:last-child { padding-bottom: 12px; }
${UI} .card:has(> div > [data-client-projects]) > .border-t:last-child {
  border-color: var(--client-card-rule);
  background: var(--client-card-tile);
  border-radius: 0 0 11px 11px;
}
${UI} .card:has(> div > [data-client-projects]) > .border-t:last-child > .flex {
  flex-wrap: wrap;
  gap: 2px 7px;
  padding-block: 5px;
}
${UI} .card:has(> div > [data-client-projects]) > .border-t:last-child > .flex + .flex {
  border-top: 1px solid var(--client-card-rule);
}
${UI} .card:has(> div > [data-client-projects]) > .border-t:last-child .truncate {
  overflow: visible;
  white-space: normal;
}
/* The project title also opens the existing read-only client/contact panel. */
${UI}.order-workspace-modal:has(.client-passport) .order-workspace-modal-head {
  background: var(--client-card-banner);
  color: var(--client-card-white);
}
${UI}.order-workspace-modal:has(.client-passport) .order-workspace-modal-head :is(h3, .order-workspace-modal-kicker, .order-workspace-close) {
  color: var(--client-card-white);
}
${UI}.order-workspace-modal:has(.client-passport) .client-passport-detail {
  min-width: 0;
  border-color: var(--client-card-rule);
  background: var(--client-card-tile);
  color: var(--client-card-text);
  overflow-wrap: anywhere;
}
${UI}.order-workspace-modal:has(.client-passport) .client-passport-meta {
  color: var(--client-card-muted);
  overflow-wrap: anywhere;
}
${UI}.workspace-modal:has(#client-contact-phone) { padding: 0; }
${UI}.workspace-modal:has(#client-contact-phone) > :not(:first-child) { padding-inline: 14px; }
${UI}.workspace-modal:has(#client-contact-phone) > .grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: start;
  gap: 10px 12px;
  margin-block-start: 13px;
}
${UI}.workspace-modal:has(#client-contact-phone) > .grid > :first-child:has(select) {
  grid-column: 1 / -1;
}
${UI}.workspace-modal:has(#client-contact-phone) > .grid > div { min-width: 0; }
${UI}.workspace-modal:has(#client-contact-phone) > .flex:last-child { padding-bottom: 14px; }
${UI}.workspace-modal:has(#client-contact-phone) > .flex:first-child .btn-ghost {
  min-height: 40px;
  border-color: #b5d8d3;
  color: var(--client-card-white);
  background: transparent;
}
@media (max-width: 480px) {
  ${UI}.workspace-modal:has(#client-contact-phone) > .grid { grid-template-columns: minmax(0, 1fr); }
  ${UI} .card:has(> div > [data-client-projects]) > .flex:has(> .btn-ghost) {
    display: grid !important;
    grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
    gap: 6px !important;
  }
  ${UI} .card:has(> div > [data-client-projects]) > .flex:has(> .btn-ghost) > * { min-width: 0; }
}

/* Client card only: original clear ocean, and distinct colours for real channels. */
${UI} .card:has(> div > [data-client-projects]) > .flex:first-child,
${UI}.order-workspace-modal:has(.client-passport) .order-workspace-modal-head,
${UI}.workspace-modal:has(#client-contact-phone) > .flex:first-child {
  min-height: 110px;
  background: linear-gradient(90deg,#062d35fa 0%,#082e35ec 31%,#0a3439aa 48%,transparent 82%),
    url("/brand/crm-client/ocean.webp") center 51% / cover no-repeat var(--client-card-banner);
}
${EMERALD} ${WORKSPACE} :is(
  .app-content .card:has(> div > [data-client-projects]) > .flex:first-child,
  .order-workspace-modal:has(.client-passport) .order-workspace-modal-head,
  .workspace-modal:has(#client-contact-phone) > .flex:first-child
) {
  background: linear-gradient(90deg,#061d29fc 0%,#082734ec 31%,#0b3043b2 48%,transparent 82%),
    url("/brand/crm-client/ocean.webp") center 51% / cover no-repeat var(--client-card-banner);
}
${UI} .card:has(> div > [data-client-projects]) > .flex:first-child > div,
${UI}.order-workspace-modal:has(.client-passport) .order-workspace-modal-heading,
${UI}.workspace-modal:has(#client-contact-phone) > .flex:first-child > div {
  padding: 3px 6px;
  border-radius: 5px;
  background: rgb(5 38 44 / .78);
}
/* Ocean photo headers: a dark scrim and white/mint type, so the title stays readable. */
${UI}.workspace-modal:has(#client-contact-phone) > .flex:first-child,
${UI}.order-workspace-modal:has(.client-passport) .order-workspace-modal-head {
  position: relative;
  isolation: isolate;
}
${UI}.workspace-modal:has(#client-contact-phone) > .flex:first-child::before,
${UI}.order-workspace-modal:has(.client-passport) .order-workspace-modal-head::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: 0;
  background: linear-gradient(180deg, rgb(2 16 18 / .78), rgb(2 12 14 / .88));
  pointer-events: none;
}
${UI}.workspace-modal:has(#client-contact-phone) > .flex:first-child > *,
${UI}.order-workspace-modal:has(.client-passport) .order-workspace-modal-head > * {
  position: relative;
  z-index: 1;
}
${UI}.workspace-modal:has(#client-contact-phone) > .flex:first-child :is(h3, p, .text-blue-600, .text-gray-500, .text-xs),
${UI}.order-workspace-modal:has(.client-passport) .order-workspace-modal-head :is(h3, .order-workspace-modal-kicker, span) {
  color: #f4fff9 !important;
  -webkit-text-fill-color: #f4fff9;
}
${UI}.workspace-modal:has(#client-contact-phone) > .flex:first-child .text-blue-600 {
  color: #8fd0b4 !important;
  -webkit-text-fill-color: #8fd0b4;
}
${UI}.workspace-modal:has(#client-contact-phone) > .flex:first-child .btn-ghost,
${UI}.order-workspace-modal:has(.client-passport) .order-workspace-close {
  background: #0b3844;
}
${UI} .card:has(> div > [data-client-projects]) { border-block-start: 3px solid #0aac7c; }
${UI} .card:has(> div > [data-client-projects]) [data-client-projects] .client-project-row {
  border-inline-start: 3px solid var(--client-card-action);
}
${UI}.order-workspace-modal:has(.client-passport) .client-channel-link {
  --cc-channel: var(--client-card-action);
}
${UI}.order-workspace-modal:has(.client-passport) .client-channel-link.phone { --cc-channel:#00764d; }
${UI}.order-workspace-modal:has(.client-passport) .client-channel-link.sms { --cc-channel:#174bc1; }
${UI}.order-workspace-modal:has(.client-passport) .client-channel-link.email { --cc-channel:#6c36b2; }
${UI}.order-workspace-modal:has(.client-passport) .client-channel-link.telegram { --cc-channel:#00658d; }
${UI}.order-workspace-modal:has(.client-passport) .client-channel-link.instagram { --cc-channel:#a6266d; }
${UI}.order-workspace-modal:has(.client-passport) .client-channel-link.whatsapp { --cc-channel:#008452; }
${UI}.order-workspace-modal:has(.client-passport) .client-channel-link.facebook { --cc-channel:#0866ff; }
${EMERALD} ${WORKSPACE} .order-workspace-modal:has(.client-passport) .client-channel-link.phone { --cc-channel:#74eeb4; }
${EMERALD} ${WORKSPACE} .order-workspace-modal:has(.client-passport) :is(.client-channel-link.sms,.client-channel-link.facebook) { --cc-channel:#93bfff; }
${EMERALD} ${WORKSPACE} .order-workspace-modal:has(.client-passport) .client-channel-link.email { --cc-channel:#d6baff; }
${EMERALD} ${WORKSPACE} .order-workspace-modal:has(.client-passport) .client-channel-link.telegram { --cc-channel:#76d5ff; }
${EMERALD} ${WORKSPACE} .order-workspace-modal:has(.client-passport) .client-channel-link.instagram { --cc-channel:#ffacd2; }
${EMERALD} ${WORKSPACE} .order-workspace-modal:has(.client-passport) .client-channel-link.whatsapp { --cc-channel:#65eea5; }
${UI}.order-workspace-modal:has(.client-passport) .client-channel-link i {
  color: var(--cc-channel);
}
${UI}.order-workspace-modal:has(.client-passport) :is(.client-channel-link.whatsapp,.client-channel-link.facebook) i {
  display: inline-block;
  width: 1em;
  height: 1em;
  flex: none;
  background-color: var(--cc-channel);
  mask: var(--cc-brand) center / contain no-repeat;
}
${UI}.order-workspace-modal:has(.client-passport) :is(.client-channel-link.whatsapp,.client-channel-link.facebook) i::before { content: none; }
${UI}.order-workspace-modal:has(.client-passport) .client-channel-link.whatsapp { --cc-brand:url("/brand/crm-client/whatsapp.svg"); }
${UI}.order-workspace-modal:has(.client-passport) .client-channel-link.facebook { --cc-brand:url("/brand/crm-client/facebook.svg"); }

${UI} .card:has(> div > [data-client-projects]) :is(.cc-call,.cc-whatsapp) { color: #007a50; }
${UI} .card:has(> div > [data-client-projects]) :is(.cc-sms,.cc-pin) { color: #2358cf; }
${UI} .card:has(> div > [data-client-projects]) :is(.cc-edit,.cc-portal) { color: #6c36b2; }
${UI} .card:has(> div > [data-client-projects]) .cc-gift { color: #925400; }
${UI} .card:has(> div > [data-client-projects]) > .flex:first-child .cc-call { color:#87f1b7; }
${EMERALD} ${WORKSPACE} .card:has(> div > [data-client-projects]) :is(.cc-call,.cc-whatsapp) { color:#73ebb2; }
${EMERALD} ${WORKSPACE} .card:has(> div > [data-client-projects]) :is(.cc-sms,.cc-pin) { color:#96c4ff; }
${EMERALD} ${WORKSPACE} .card:has(> div > [data-client-projects]) :is(.cc-edit,.cc-portal) { color:#dbbdff; }
${UI} .card:has(> div > [data-client-projects]) .cc-whatsapp {
  display:inline-block;
  width:1em;
  height:1em;
  vertical-align:-.1em;
  background:currentColor;
  mask:url("/brand/crm-client/whatsapp.svg") center / contain no-repeat;
}
${UI} .card:has(> div > [data-client-projects]) .cc-whatsapp::before { content:none; }

@media (prefers-reduced-motion: reduce) {
  ${OFFICE} :is(.app-shell, .modal-backdrop, .ai-agent-panel),
  ${OFFICE} :is(.app-shell, .modal-backdrop, .ai-agent-panel) * {
    animation: none !important;
    transition: none !important;
  }
}
/* Authenticated chrome only; leave estimate documents and the classic fallback unchanged. */
${OFFICE} {
  --coast-panel: #fff;
  --coast-rule: #079e7e;
  --coast-blue: #245dce;
  --coast-amber: #a05213;
  --coast-shade: linear-gradient(90deg,#063039fc 0%,#063039e8 50%,transparent 96%);
  background: #eff5f6;
}
${EMERALD} ${WORKSPACE} {
  --coast-panel: #142d37;
  --coast-rule: #55dfaf;
  --coast-blue: #8fb6ff;
  --coast-amber: #ffd086;
  --coast-shade: linear-gradient(90deg,#081e2afc 0%,#081e2aec 50%,transparent 96%);
  background: #0a1824;
}
${EMBEDDED}, ${EMERALD}[data-rp-embed="1"] ${WORKSPACE} { background: transparent; }
${UI} .orders-command-head {
  background: var(--coast-shade),url("/brand/crm-client/ocean.webp") center 49% / cover #083540;
  border-block-start-color: #68d9b9;
}
/* Named role dashboards use the same continuous panorama as the office home. */
${FIELD_SHELL} .field-day-hero {
  background-color: #014248 !important;
  background-image: linear-gradient(160deg, #014248, #012428) !important;
  border-block-start-color: #68d9b9;
  border-radius: 2px;
  color: #eaf7f1 !important;
}
${FIELD_SHELL} .field-section-head > :is(h3,button) {
  background: var(--lg-input);
  border-radius: 2px;
  padding: 3px 7px;
}
${UI} .orders-command-head :is(h1,h2,h3,p,small,.orders-command-subtitle,.orders-command-title),
${FIELD_SHELL} .field-day-hero > :is(h2,p,.field-day-overline) {
  color: #eaf7f1 !important;
  -webkit-text-fill-color: #eaf7f1 !important;
}
${FIELD_SHELL} .app-content :is(.field-task-card,.field-metric-strip) {
  background: var(--coast-panel);
  border-block-start: 2px solid var(--coast-rule);
  border-radius: 2px;
}
${FIELD_SHELL} .app-content .field-task-kicker { color: var(--coast-blue); }
${FIELD_SHELL} .app-content .field-task-meta { border-inline-start: 2px solid var(--coast-blue); padding-inline-start: 8px; }
${FIELD_SHELL} .app-content .field-section-head button { color: var(--coast-amber); }
${FIELD_SHELL} .app-content :is(.card,.field-day-next)${NON_DOCUMENT} { border-radius: 2px !important; }
${FIELD_SHELL} .rolanpro-top-user-name { color: var(--lg-text); }
${FIELD_SHELL} :is(.rolanpro-top-user-role,.topbar-subtitle) { color: var(--lg-muted); }
${FIELD_SHELL} .rolanpro-top-user-avatar {
  color: var(--lg-accent);
  background: var(--lg-input);
  border-color: var(--lg-line);
  border-radius: 2px;
}

/* Owner, 2026-12-22: in the dark theme a modal table kept the embed's dark ink, and the payroll
   tiles stayed white under light text. Modal tables and the employee tiles read as light on dark.
   A light sheet inside a window (see ON_DARK_WINDOW) keeps its dark ink: no white text on white. */
${EMERALD} .modal-content {
  color: #E8F5EF !important;
}
${EMERALD} .modal-content :is(h1, h2, h3, h4)${ON_DARK_WINDOW} {
  color: #E8F5EF !important;
  -webkit-text-fill-color: #E8F5EF !important;
}
${EMERALD} .modal-content table${ON_DARK_WINDOW},
${EMERALD} .modal-content table :is(th, td)${ON_DARK_WINDOW} {
  color: #E8F5EF !important;
  -webkit-text-fill-color: #E8F5EF !important;
}
${EMERALD} .modal-content table :is(th, .text-gray-500, .text-slate-500)${ON_DARK_WINDOW} {
  color: #B9D3C8 !important;
  -webkit-text-fill-color: #B9D3C8 !important;
}
${EMERALD} .modal-content table a${ON_DARK_WINDOW} {
  color: #acd9ff !important;
  -webkit-text-fill-color: #acd9ff !important;
}
/* The light fill above is inherited: a tag, a button or a field in the table keeps its own ink on its own ground. */
${EMERALD} .modal-content table :is(.tag, button, .btn-primary, .btn-ghost, input, select, textarea, ${LIGHT_BOX_SELECTOR}) {
  -webkit-text-fill-color: currentColor !important;
}
/* The pay terms window: its field names and hints kept the light theme's grey (1.8:1 on the dark window). */
${EMERALD} .modal-content:has(#pc-type) :is(label, p) {
  color: #D5F3E6 !important;
  -webkit-text-fill-color: #D5F3E6 !important;
}
${EMERALD} .modal-content .emp-tile {
  background: rgb(8 36 32) !important;
  border-color: rgb(185 211 200 / .4) !important;
  color: #E8F5EF !important;
}
${EMERALD} .modal-content .emp-tile :is(b) {
  color: #E8F5EF !important;
  -webkit-text-fill-color: #E8F5EF !important;
}
${EMERALD} .modal-content .emp-tile :is(small, span) {
  color: #B9D3C8 !important;
  -webkit-text-fill-color: #B9D3C8 !important;
}
/* Owner, 2026-12-23: the after-the-fact project card was pale mint on the photo. It uses the same dark emerald cards as /crm. */
${EMERALD} .hist-card,
${EMERALD} .hist-page {
  color: #E8F5EF;
}
${EMERALD} .hist-card :is(.hist-sec, .hist-hero, .hist-svc, .hist-todo, .project-command-hero, .installer-adjust) {
  background: #12352c !important;
  color: #E8F5EF !important;
  border-color: rgb(185 211 200 / .45) !important;
  box-shadow: none !important;
}
${EMERALD} .hist-card :is(h1, h4, b, strong, label, .hist-f, .hist-muted, .project-command-kicker, .project-command-meta) {
  color: #E8F5EF !important;
  -webkit-text-fill-color: #E8F5EF !important;
}
${EMERALD} .hist-card :is(input, select, textarea) {
  background: #0d2821 !important;
  color: #E8F5EF !important;
  -webkit-text-fill-color: #E8F5EF !important;
  border: 1px solid rgb(185 211 200 / .55) !important;
}
${EMERALD} .hist-card .hist-chip {
  background: #0d2821 !important;
  color: #E8F5EF !important;
  border-color: rgb(185 211 200 / .45) !important;
}
@media (max-width: 720px) {
  ${EMERALD} .hist-card .hist-g2 { grid-template-columns: 1fr; }
}
/* Owner extra installer pay sits on the same dark card as the rest of the project. */
${EMERALD} .installer-adjust,
${EMERALD} .modal-content.installer-adjust-modal,
${EMERALD} .installer-pay-breakdown {
  background: #0f3d30 !important;
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb !important;
}
${EMERALD} .installer-adjust :is(b, span, div, label),
${EMERALD} .modal-content.installer-adjust-modal :is(h3, label, span),
${EMERALD} .installer-pay-breakdown :is(summary, div) {
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb !important;
}
${EMERALD} .installer-adjust .btn-primary,
${EMERALD} .modal-content.installer-adjust-modal .btn-primary {
  background: #0f3d30 !important;
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb !important;
  border: 1px solid #8fd0b4 !important;
}
${EMERALD} .installer-adjust .btn-primary:disabled,
${EMERALD} .modal-content.installer-adjust-modal .btn-primary:disabled {
  opacity: 1 !important;
  background: #0a2c24 !important;
  color: #d7f3e8 !important;
  -webkit-text-fill-color: #d7f3e8 !important;
}
${EMERALD} .installer-adjust-person input[type="checkbox"],
${EMERALD} .modal-content.installer-adjust-modal input[type="checkbox"] {
  width: 1.25rem !important;
  height: 1.25rem !important;
  min-width: 1.25rem !important;
  max-width: 1.25rem !important;
  padding: 0 !important;
  flex: 0 0 auto;
}
${EMERALD} .modal-content.installer-adjust-modal :is(input[type="number"], input[type="date"], input[type="text"], input[type="search"]) {
  background: #0a2c24 !important;
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb !important;
  border: 1px solid #8fd0b4 !important;
}

/* Owner, 2026-12-23: the project overview uses the same dark emerald cards in the dark theme. Light ink stays on those cards.
   Owner, 2026-12-26: in the light theme it is light, like the normal project card (rules below). */
${EMERALD} .rpc,
${EMERALD} .rpc-card {
  color: #E8F5EF !important;
}
${EMERALD} .rpc :is(h1, h2, b, span, small, p, .rpc-note, .rpc-chip) {
  color: #E8F5EF !important;
  -webkit-text-fill-color: #E8F5EF !important;
}
${EMERALD} .rpc .order-clean-stage-btn:not(.current) {
  background: #0d2821 !important;
  border-color: rgb(143 208 180 / .45) !important;
  color: #E8F5EF !important;
}
${EMERALD} .rpc .order-clean-stage-btn:not(.current),
${EMERALD} .rpc .order-clean-stage-btn:not(.current) :is(span) {
  color: #E8F5EF !important;
  -webkit-text-fill-color: #E8F5EF !important;
}
${EMERALD} .rpc .order-clean-stage-btn:not(.current) .order-clean-stage-btn-hint {
  color: #8fd0b4 !important;
  -webkit-text-fill-color: #8fd0b4 !important;
}
${EMERALD} .rpc .project-tag-edit {
  background: #0d2821 !important;
  color: #8fd0b4 !important;
  -webkit-text-fill-color: #8fd0b4 !important;
  border-color: #8fd0b4 !important;
}
/* The project total on these cards: its amber marks keep dark ink, its label and link stay light. */
${EMERALD} .rpc .project-total-edit :is(.tag, .rp-price-manual) {
  background: #FEF3C7 !important;
  color: #78350F !important;
  -webkit-text-fill-color: #78350F !important;
}
${EMERALD} .rpc .project-total-edit label {
  color: #E8F5EF !important;
  -webkit-text-fill-color: #E8F5EF !important;
}
/* The light theme gives fields a mint ground: on these cards that hid the light sum in the field. */
${EMERALD} .rpc ${FORM_FIELD} {
  background: #0d2821 !important;
  border-color: rgb(143 208 180 / .45) !important;
  color: #E8F5EF !important;
  -webkit-text-fill-color: #E8F5EF !important;
}
${EMERALD} .rpc .project-total-edit .rp-price-reset {
  color: #8fd0b4 !important;
  -webkit-text-fill-color: #8fd0b4 !important;
}
${EMERALD} .rpc .order-clean-stage-btn.current,
${EMERALD} .rpc .order-clean-stage-btn.current :is(span) {
  color: #fff !important;
  -webkit-text-fill-color: #fff !important;
}

/* Owner, 2026-12-26, light theme, «Обзор проекта»: «в светлой теме обзор тёмный, что за бред». In the light theme the
   overview takes the normal project card's look: white cards, dark ink, the stage line in its own light tints.
   The dark theme above stays as it was. project-cabinet.js paints the dark look without !important, so these win. */
${LIGHT_THEME} .rpc {
  --ink: #153339;
  --muted: #405f65;
  --line: rgb(38 98 104 / .27);
  --acc: #14675d;
  --acc2: #19796d;
  --warn: #805012;
  --info: #205c8d;
  --sunk: #eef8f6;
  color: #153339 !important;
}
${LIGHT_THEME} .rpc .rpc-card {
  background: #ffffff !important;
  border-color: var(--line) !important;
  box-shadow: 0 8px 22px rgb(16 66 80 / .08) !important;
  color: #153339 !important;
}
${LIGHT_THEME} .rpc :is(h1, .rpc-top h1, .rpc-ring b, .rpc-ring-w i, .rpc-next b, .rpc-row b, .rpc-st b, .rpc-num, .order-clean-progress-summary, .order-clean-progress-summary b) {
  color: #153339 !important;
  -webkit-text-fill-color: #153339 !important;
}
${LIGHT_THEME} .rpc :is(h2, h1 small, .rpc-ring span, .rpc-ring small, .rpc-next span, .rpc-row small, .rpc-st em, .rpc-win small, .rpc-note, .order-clean-progress-summary-step) {
  color: #405f65 !important;
  -webkit-text-fill-color: #405f65 !important;
}
/* The heading sits on the white card, so it needs no plate of its own. */
${LIGHT_THEME} .rpc .rpc-top h1 {
  background: transparent !important;
  padding: 0 !important;
}
${LIGHT_THEME} .rpc .rpc-ring-w circle:first-child { stroke: rgb(38 98 104 / .16); }
${LIGHT_THEME} .rpc .rpc-measure { color: #805012 !important; -webkit-text-fill-color: #805012 !important; }
${LIGHT_THEME} .rpc .rpc-pill.wait { color: #50605a !important; -webkit-text-fill-color: #50605a !important; }
${LIGHT_THEME} .rpc .rpc-btn.ghost {
  background: #eef8f6 !important;
  border-color: var(--line) !important;
  color: #153339 !important;
  -webkit-text-fill-color: #153339 !important;
}
${LIGHT_THEME} .rpc .rpc-photo { background: #eef4f2 !important; }
/* The closing line of the overview sits on the sea-view photograph, not on a card, so it gets a light plate of its own. */
${LIGHT_THEME} .rpc > .rpc-note {
  justify-self: center;
  background: rgb(255 255 255 / .92) !important;
  border-radius: 10px;
  padding: 6px 12px !important;
  color: #153339 !important;
  -webkit-text-fill-color: #153339 !important;
}
/* The stage line: the normal project card's light tints (rolanpro-crm-cloud.html .order-clean-stage-btn). */
${LIGHT_THEME} .rpc .order-clean-stage-btn:not(.current) {
  background: color-mix(in srgb, var(--stage, #64748b) 10%, #fff) !important;
  border-color: color-mix(in srgb, var(--stage, #64748b) 38%, #fff) !important;
}
${LIGHT_THEME} .rpc .order-clean-stage-btn:not(.current),
${LIGHT_THEME} .rpc .order-clean-stage-btn:not(.current) :is(span, .order-clean-stage-btn-label) {
  color: #141A26 !important;
  -webkit-text-fill-color: #141A26 !important;
}
${LIGHT_THEME} .rpc .order-clean-stage-btn:not(.current) .order-clean-stage-btn-hint,
${LIGHT_THEME} .rpc .order-clean-stage-btn.skipped :is(.order-clean-stage-btn-label, .order-clean-stage-btn-hint) {
  color: #405f65 !important;
  -webkit-text-fill-color: #405f65 !important;
}
${LIGHT_THEME} .rpc .order-clean-stage-btn.skipped {
  background: #f3f6f5 !important;
  border-color: rgb(38 98 104 / .2) !important;
}
/* Tags at the top of the overview («Повторный» and the rest) keep their own colour: a pale tint of it with dark letters of it. */
${LIGHT_THEME} .rpc .project-tag {
  background: color-mix(in srgb, var(--tag, #14675d) 14%, #ffffff) !important;
  color: color-mix(in srgb, var(--tag, #14675d) 55%, #06120f) !important;
  -webkit-text-fill-color: color-mix(in srgb, var(--tag, #14675d) 55%, #06120f) !important;
  border-color: var(--tag, #14675d) !important;
}
${LIGHT_THEME} .rpc .project-tag-edit {
  background: #eef8f6 !important;
  color: #14675d !important;
  -webkit-text-fill-color: #14675d !important;
  border-color: rgb(20 103 93 / .45) !important;
}
${LIGHT_THEME} .rpc ${FORM_FIELD} {
  background: #ffffff !important;
  border-color: rgb(38 98 104 / .42) !important;
  color: #153339 !important;
  -webkit-text-fill-color: #153339 !important;
}
${LIGHT_THEME} .rpc .project-total-edit label {
  color: #405f65 !important;
  -webkit-text-fill-color: #405f65 !important;
}
${LIGHT_THEME} .rpc .project-total-edit .rp-price-reset {
  color: #14675d !important;
  -webkit-text-fill-color: #14675d !important;
}

/* Light payroll cards keep dark muted labels. Tailwind gray-500 on the mint card is under 4.5:1. */
${EMERALD}[data-rp-embed="1"] ${WORKSPACE} .card :is(.text-gray-500, .text-slate-500) {
  color: #405f65 !important;
  -webkit-text-fill-color: #405f65 !important;
}

/* Owner, 2026-12-23: the new-employee window is dark emerald, but the form labels
   and role names stayed slate #475569. The owner could not read «Монтажник». */
${EMERALD} .modal-content.team-member-modal {
  background: #12362b !important;
  color: #E8F5EF !important;
}
${EMERALD} .modal-content.team-member-modal :is(h3, label, p, span, .text-sm, .text-xs) {
  color: #E8F5EF !important;
  -webkit-text-fill-color: #E8F5EF !important;
}
@media (max-width: 640px) {
  ${EMERALD} .modal-content.team-member-modal {
    padding-bottom: 96px !important;
  }
}
${EMERALD} .modal-content.team-member-modal :is(.text-gray-500, .text-gray-400) {
  color: #B9D3C8 !important;
  -webkit-text-fill-color: #B9D3C8 !important;
}
${EMERALD} .modal-content.team-member-modal label:has(.tm-role) {
  background: #0d2821 !important;
  border-color: rgb(143 208 180 / .55) !important;
}

/* Owner, 2026-12-23: a selected film chip was light mint with light letters.
   Selected and idle chips are dark emerald, light text, mint edge. The parent
   field must not repaint the button letters. */
${EMERALD} .film-brand-picker .btn-primary,
${EMERALD} .film-brand-picker .btn-ghost,
${EMERALD} .hist-chip,
${EMERALD} .hist-pill {
  background: #145a4c !important;
  background-image: none !important;
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb !important;
  border: 1px solid #8fd0b4 !important;
  box-shadow: none !important;
}
${EMERALD} .film-brand-picker .btn-primary,
${EMERALD} .hist-chip.on {
  background: #0f3d30 !important;
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb !important;
  border-color: #8fd0b4 !important;
  box-shadow: 0 0 0 1px #8fd0b4, 0 0 12px rgb(143 208 180 / .45) !important;
}
${EMERALD} .film-brand-picker .btn-primary::before,
${EMERALD} .hist-chip.on::before {
  content: "✓ ";
  color: #8fd0b4;
  -webkit-text-fill-color: #8fd0b4;
  font-weight: 800;
}
${EMERALD} .hist-card .hist-f .film-brand-picker :is(button, .text-xs, .text-gray-500) {
  -webkit-text-fill-color: currentColor;
}
${EMERALD} .hist-card .film-brand-picker .text-xs,
${EMERALD} .hist-card .film-brand-picker .text-gray-500,
${EMERALD} .hist-pill.man {
  color: #d7f3e8 !important;
  -webkit-text-fill-color: #d7f3e8 !important;
}
${EMERALD} .hist-pill.man {
  background: #0f3d30 !important;
  border: 1px solid #8fd0b4 !important;
}
${EMERALD} .hist-card .btn-ghost,
${EMERALD} .order-clean-topbar .btn-ghost,
${EMERALD} .project-entry-bar .btn-ghost {
  background: #145a4c !important;
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb !important;
  border-color: #8fd0b4 !important;
}
${EMERALD} .btn-primary {
  background: #0f3d30 !important;
  background-image: none !important;
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb !important;
  border: 1px solid #8fd0b4 !important;
}
/* The project's main buttons are filled in the dark theme too, so they differ from the plain ones next to them. */
${EMERALD}:not(#_#_#_) .btn-primary:is(.project-pass-order, [data-work-order-pdf]):not(:disabled) { background: #0b6b4e !important; }
/* 2026-12-29: «Следующий шаг» stayed a white box in the dark theme. */
${EMERALD}:not(#_#_#_) .project-feed-next { background: #0f3d30 !important; border-color: #8fd0b4 !important; }
${EMERALD}:not(#_#_#_) .project-feed-next .project-feed-next-kicker { color: #ffe08a !important; -webkit-text-fill-color: #ffe08a !important; }
${EMERALD}:not(#_#_#_) .project-feed-next .order-action-card { background: #145a4c !important; border-color: #8fd0b4 !important; }
${EMERALD}:not(#_#_#_) .project-feed-next .order-action-card :is(.order-action-title, .order-action-sub) { color: #f7fffb !important; -webkit-text-fill-color: #f7fffb !important; opacity: 1 !important; }
/* The buttons above the project card lie on the photo: a white sheet under the words in the light theme. */
${LIGHT_THEME}:not(#_#_#_) :is(.order-clean-topbar, .project-entry-bar) .btn-ghost { background: #ffffff !important; color: #17211f !important; -webkit-text-fill-color: #17211f !important; border-color: #3f4f4b !important; }
/* White letters on the light green of the overview's buttons did not read (DESIGN.md: main button #0b6b4e). */
${EMERALD} .rpc .rpc-btn:not(.ghost) { background: #0b6b4e !important; }
/* Owner, 2026-12-25: he opens the measurer's and the installer's cabinets from «Команда». In the dark theme the
   employee's name was dark ink on the dark top bar; on a phone the task card keeps its light ground, so its number and
   address need dark ink, and the bottom bar keeps its dark ground, so its captions need light ink. */
@media (min-width: 768px) {
  ${EMERALD} ${WORKSPACE} .app-shell:is(.role-measurer, .role-installer) .topbar-user-pill :is(.rolanpro-top-user-name, .rolanpro-top-user-role) {
    color: #E8F5EF !important;
    -webkit-text-fill-color: #E8F5EF !important;
  }
}
@media (max-width: 767px) {
  ${SHELL}.role-measurer .app-content .field-task-card :is(.field-task-kicker, .field-task-meta, .field-task-meta a) {
    color: #14506b !important;
    -webkit-text-fill-color: #14506b !important;
  }
  ${EMERALD} body:has(> #app > .app-shell.role-measurer) .app-shell.role-measurer .app-content .field-task-card :is(.field-task-kicker, .field-task-meta, .field-task-meta a) {
    color: #f4fff9 !important;
    -webkit-text-fill-color: #f4fff9 !important;
  }
  ${SHELL}.role-measurer .app-content .field-task-card .field-task-meta { border-inline-start-color: #14506b; }
  ${EMERALD} ${SHELL}.role-measurer .mobile-primary-nav button { color: #d7f3e8 !important; }
  ${EMERALD} ${SHELL}.role-measurer .mobile-primary-nav button.active { color: #8fd0b4 !important; }
}

/* Light theme: the measurer and installer phone chrome stays light, with dark letters.
   The dark theme keeps the ocean photograph and the light letters from the working CRM. */
@media (max-width: 767px) {
  ${THEME}:not([data-rp-crm-theme="emerald"]) .app-shell:is(.role-measurer, .role-installer) {
    background: #f7f8f9 !important;
    color: #002e32 !important;
  }
  ${THEME}:not([data-rp-crm-theme="emerald"]) .app-shell:is(.role-measurer, .role-installer) .app-topbar {
    background: #ffffff !important;
    color: #002e32 !important;
    border-bottom-color: #d2e3da !important;
  }
  ${THEME}:not([data-rp-crm-theme="emerald"]) .app-shell:is(.role-measurer, .role-installer) .topbar-title {
    background-image: url("/brand/rolan-pro-logo-dark.svg") !important;
  }
  ${THEME}:not([data-rp-crm-theme="emerald"]) .app-shell:is(.role-measurer, .role-installer) :is(.topbar-user-pill, .topbar-user-lines b) {
    color: #002e32 !important;
    -webkit-text-fill-color: #002e32 !important;
  }
  ${THEME}:not([data-rp-crm-theme="emerald"]) .app-shell:is(.role-measurer, .role-installer) .topbar-user-lines small {
    color: #004d4f !important;
    -webkit-text-fill-color: #004d4f !important;
  }
  ${THEME}:not([data-rp-crm-theme="emerald"]) .app-shell:is(.role-measurer, .role-installer) .mobile-primary-nav {
    background: #ffffff !important;
    border-top-color: #d2e3da !important;
  }
  ${THEME}:not([data-rp-crm-theme="emerald"]) .app-shell:is(.role-measurer, .role-installer) .mobile-primary-nav button {
    color: #004d4f !important;
    -webkit-text-fill-color: #004d4f !important;
  }
  ${THEME}:not([data-rp-crm-theme="emerald"]) .app-shell:is(.role-measurer, .role-installer) .field-section-head h3,
  ${THEME}:not([data-rp-crm-theme="emerald"]) .app-shell:is(.role-measurer, .role-installer) .field-section-head > span,
  ${THEME}:not([data-rp-crm-theme="emerald"]) .app-shell:is(.role-measurer, .role-installer) .installer-work-group > h3 {
    color: #002e32 !important;
    -webkit-text-fill-color: #002e32 !important;
    background: #ffffff !important;
    padding: 2px 8px !important;
    border-radius: 4px !important;
  }
  ${THEME}[data-rp-crm-theme="emerald"] .app-shell:is(.role-measurer, .role-installer) .field-section-head h3,
  ${THEME}[data-rp-crm-theme="emerald"] .app-shell:is(.role-measurer, .role-installer) .field-section-head > span,
  ${THEME}[data-rp-crm-theme="emerald"] .app-shell:is(.role-measurer, .role-installer) .field-section-head button {
    color: #f4fff9 !important;
    -webkit-text-fill-color: #f4fff9 !important;
    background: #0f3d30 !important;
    padding: 2px 8px !important;
    border-radius: 4px !important;
  }
  ${THEME}:not([data-rp-crm-theme="emerald"]) .app-shell:is(.role-measurer, .role-installer) .field-section-head button {
    color: #004d4f !important;
    -webkit-text-fill-color: #004d4f !important;
    background: #ffffff !important;
  }
  ${THEME} .app-shell:is(.role-measurer, .role-installer) .field-section-head > span,
  ${THEME} .app-shell:is(.role-measurer, .role-installer) .installer-work-group > h3 {
    background: #ffffff !important;
    color: #002e32 !important;
    -webkit-text-fill-color: #002e32 !important;
    padding: 2px 8px !important;
    border-radius: 4px !important;
  }
  ${THEME}[data-rp-crm-theme="emerald"] .app-shell:is(.role-measurer, .role-installer) .field-section-head > span,
  ${THEME}[data-rp-crm-theme="emerald"] .app-shell:is(.role-measurer, .role-installer) .installer-work-group > h3 {
    background: #0f3d30 !important;
    color: #f4fff9 !important;
    -webkit-text-fill-color: #f4fff9 !important;
  }
  ${THEME}:not([data-rp-crm-theme="emerald"]) .app-shell:is(.role-measurer, .role-installer) .field-metric-strip small {
    color: #002e32 !important;
    -webkit-text-fill-color: #002e32 !important;
  }
  ${THEME}:not([data-rp-crm-theme="emerald"]) .app-shell:is(.role-measurer, .role-installer) .field-day-next,
  ${THEME}:not([data-rp-crm-theme="emerald"]) .app-shell:is(.role-measurer, .role-installer) .field-day-next :is(strong, span, small) {
    background: #ffffff !important;
    color: #002e32 !important;
    -webkit-text-fill-color: #002e32 !important;
  }
  ${THEME}:not([data-rp-crm-theme="emerald"]) .app-shell:is(.role-measurer, .role-installer) :is(.field-primary-action, .field-day-next button) {
    color: #f7f8f9 !important;
    -webkit-text-fill-color: #f7f8f9 !important;
  }
  ${THEME} .app-shell:is(.role-measurer, .role-installer) .field-task-card .field-task-kicker,
  ${THEME} .app-shell:is(.role-measurer, .role-installer) .field-task-card .field-task-meta,
  ${THEME} .app-shell:is(.role-measurer, .role-installer) .field-task-card .field-task-meta a {
    color: #004d4f !important;
    -webkit-text-fill-color: #004d4f !important;
  }
}

/* Counts and job headings stand on the photograph on a computer too. */
${THEME}:not([data-rp-crm-theme="emerald"]) .app-shell:is(.role-measurer, .role-installer) :is(.field-section-head > span, .installer-work-group > h3, .field-section-head button) {
  background: #ffffff !important;
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32 !important;
  padding: 2px 8px !important;
  border-radius: 4px !important;
}
${THEME}[data-rp-crm-theme="emerald"] .app-shell:is(.role-measurer, .role-installer) :is(.field-section-head > span, .field-section-head h3, .field-section-head button, .installer-work-group > h3) {
  background: #0f3d30 !important;
  color: #f4fff9 !important;
  -webkit-text-fill-color: #f4fff9 !important;
  padding: 2px 8px !important;
  border-radius: 4px !important;
}

/* Phone measurer cards stay light mint in the dark theme. Their labels stay dark.
   The next-visit plate stays dark, so its letters stay light. */
@media (max-width: 767px) {
  ${EMERALD} .app-shell:is(.role-measurer, .role-installer) .field-metric-strip small {
    color: #14362f !important;
    -webkit-text-fill-color: #14362f !important;
  }
  ${EMERALD} .app-shell:is(.role-measurer, .role-installer) .field-day-next,
  ${EMERALD} .app-shell:is(.role-measurer, .role-installer) .field-day-next :is(strong, span, small) {
    color: #eaf7f1 !important;
    -webkit-text-fill-color: #eaf7f1 !important;
  }
  /* The visit mark («Скоро замер — ещё не выехал») is a light pill on that dark plate: its letters are dark. */
  ${EMERALD} .app-shell:is(.role-measurer, .role-installer) .field-day-next .measure-arrival-badge {
    color: #14362f !important;
    -webkit-text-fill-color: #14362f !important;
  }
}
/* Owner, 2026-12-25 «тёмным по тёмному» and «белый текст на белом недопустим»: the measurer's own pay screen
   (his dock «Зарплата»). Its cards are light mint in both themes, so every word on them is dark ink; the heading
   under them sits on the page ground, which is light in the light theme. */
${THEME} .app-shell.role-measurer:not(#_#_) :is([data-measurer-pay-terms], [data-measurer-pay] .card, [data-measurer-pay-list] .card) {
  --ink: #10312b; --ink-muted: #35544e; --ink-ok: #17583f;
  --lg-text: #10312b; --lg-muted: #35544e; --lg-success-text: #17583f; --text: #10312b; --text-muted: #35544e;
  background: #e8f6f0 !important;
  background-image: none !important;
  border-color: #8fd0b4 !important;
}
${THEME} .app-shell.role-measurer:not(#_#_) :is([data-measurer-pay-terms], [data-measurer-pay] .card, [data-measurer-pay-list] .card) :is(div, span, b, strong) {
  color: #0c2e28 !important;
  -webkit-text-fill-color: #0c2e28 !important;
}
${THEME} .app-shell.role-measurer:not(#_#_) :is([data-measurer-pay], [data-measurer-pay-list]) .card .text-emerald-700 {
  color: #0a5242 !important;
  -webkit-text-fill-color: #0a5242 !important;
}
${THEME}:not([data-rp-crm-theme="emerald"]) .app-shell.role-measurer:not(#_#_) [data-measurer-pay-head] {
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32 !important;
}

/* KP window follows DESIGN.md: theme header, brand-green tabs and primary, no leftover blue. */
${THEME} ${WORKSPACE} .modal-content.rp-kpwin {
  --workspace-color: #004d4f;
  --dir-color: #004d4f;
  --dir-tint: #d2e3da;
  --dir-deep: #002e32;
  border-top-color: #004d4f !important;
}
${LIGHT_THEME} ${WORKSPACE} .modal-content.rp-kpwin {
  background: #ffffff !important;
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32;
}
${LIGHT_THEME} ${WORKSPACE} .modal-content.rp-kpwin .order-workspace-modal-head,
${LIGHT_THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-dirwin-steps,
${LIGHT_THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-dirwin-foot {
  background: #f7f8f9 !important;
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32;
  border-color: #d2e3da !important;
}
${LIGHT_THEME} ${WORKSPACE} .modal-content.rp-kpwin .order-workspace-modal-head :is(h3, .order-workspace-modal-kicker, .rp-dirwin-sum, .workspace-back) {
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32 !important;
}
${LIGHT_THEME} ${WORKSPACE} .modal-content.rp-kpwin .workspace-back {
  background: #ffffff !important;
  border: 1px solid #3f4f4b !important;
  border-radius: 8px !important;
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32 !important;
}
${LIGHT_THEME} ${WORKSPACE} .modal-content.rp-kpwin .order-workspace-modal-kicker {
  color: #004d4f !important;
  -webkit-text-fill-color: #004d4f !important;
}
${LIGHT_THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-dirwin-icon {
  background: #d2e3da !important;
  color: #004d4f !important;
}
${LIGHT_THEME} ${WORKSPACE} .modal-content.rp-kpwin .order-workspace-modal-body {
  background: #ffffff !important;
  color: #002e32 !important;
}
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-dirwin-step.current {
  background: #004d4f !important;
  border-color: #004d4f !important;
  color: #f7f8f9 !important;
  -webkit-text-fill-color: #f7f8f9 !important;
}
${LIGHT_THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-dirwin-step:not(.current) {
  background: #ffffff !important;
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32 !important;
  border-color: #d2e3da !important;
}
${LIGHT_THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-dirwin-step.done {
  background: #d2e3da !important;
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32 !important;
}
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-dirwin-next,
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .btn-primary.rp-dirwin-next {
  background: #004d4f !important;
  border-color: #004d4f !important;
  color: #f7f8f9 !important;
  -webkit-text-fill-color: #f7f8f9 !important;
}
${LIGHT_THEME} ${WORKSPACE} .modal-content.rp-kpwin :is(.rp-kpwin-dir, .rp-kpwin-total > div, .rp-kpwin-costs, .rp-kpwin-to, .rp-dirwin-empty) {
  background: #ffffff !important;
  color: #002e32 !important;
  border-color: #d2e3da !important;
}
${LIGHT_THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kpwin-total > div {
  background: #d2e3da !important;
  color: #004d4f !important;
}
${LIGHT_THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kpwin-total b {
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32 !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin {
  --workspace-color: #0b6b4e;
  --dir-color: #0b6b4e;
  --dir-tint: #1c4236;
  --dir-deep: #a0ecd0;
  background: #0f3d30 !important;
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb;
  border-top-color: #8fd0b4 !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin .order-workspace-modal-head,
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin .rp-dirwin-steps,
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin .rp-dirwin-foot {
  background: #1c4236 !important;
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb;
  border-color: rgb(179 235 215 / .38) !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin .order-workspace-modal-head :is(h3, .order-workspace-modal-kicker, .rp-dirwin-sum, .workspace-back) {
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin .order-workspace-modal-kicker {
  color: #a0ecd0 !important;
  -webkit-text-fill-color: #a0ecd0 !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin .rp-dirwin-icon {
  background: #204d40 !important;
  color: #a0ecd0 !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin .order-workspace-modal-body,
${EMERALD}[data-rp-embed="1"] ${WORKSPACE} .modal-content.rp-kpwin .order-workspace-modal-body {
  --lg-text: #f7fffb;
  --lg-muted: #bad8ce;
  --text: #f7fffb;
  --text-muted: #bad8ce;
  background: #0f3d30 !important;
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin .rp-dirwin-step.current {
  background: #0b6b4e !important;
  border-color: #0b6b4e !important;
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin .rp-dirwin-step:not(.current) {
  background: #204d40 !important;
  color: #effbf5 !important;
  -webkit-text-fill-color: #effbf5 !important;
  border-color: rgb(179 235 215 / .38) !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin .rp-dirwin-next,
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin .btn-primary.rp-dirwin-next,
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin button.btn-primary.rp-dirwin-next {
  background: #0b6b4e !important;
  background-color: #0b6b4e !important;
  background-image: none !important;
  border-color: #0b6b4e !important;
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin .workspace-back {
  background: #204d40 !important;
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb !important;
  border: 1px solid #d5efe4 !important;
  border-radius: 8px !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin :is(.rp-kpwin-dir, .rp-kpwin-costs, .rp-kpwin-to, .rp-kpwin-line, .rp-dirwin-hint, .rp-dirwin-empty, .rp-kpwin-options, .rp-kpwin-option, .rp-kpwin-options-head) {
  background: #145a4c !important;
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb !important;
  border-color: #8fd0b4 !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin .rp-kpwin-total > div {
  background: #1c4236 !important;
  color: #a0ecd0 !important;
  -webkit-text-fill-color: #a0ecd0 !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin .rp-kpwin-total b,
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin :is(b, strong, label, span, p, small, input, select, h3, h4) {
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin :is(.rp-dirwin-hint, .rp-kpwin-options-head, .rp-kpwin-line, .rp-kpwin-costs-head small) {
  color: #d7f3e8 !important;
  -webkit-text-fill-color: #d7f3e8 !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin :is(input, select, textarea) {
  background: #1c4236 !important;
  border-color: rgb(179 235 215 / .38) !important;
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin .rp-kpwin-edit,
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin .rp-kpwin-more button,
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin .rp-kpwin-variant-actions button {
  color: #a0ecd0 !important;
  -webkit-text-fill-color: #a0ecd0 !important;
}

/* KP «Состав» is one layout in both themes: a card per direction, a tinted header, a sticky total.
   Header text uses the direction deep colour on its tint, which stays at least 4.5:1. */
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin {
  background: #0c3329 !important;
  color: #ffffff !important;
  -webkit-text-fill-color: #ffffff;
  border-color: #5ef0c0 !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin :is(.order-workspace-modal-head, .rp-dirwin-steps, .rp-dirwin-foot) {
  background: #164a3c !important;
  color: #ffffff !important;
  -webkit-text-fill-color: #ffffff;
  border-color: #5ef0c0 !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin .order-workspace-modal-body {
  background: #0c3329 !important;
  color: #ffffff !important;
  -webkit-text-fill-color: #ffffff;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin :is(.rp-kpwin-dir, .rp-kpwin-costs, .rp-kpwin-to, .rp-kpwin-options, .rp-kpwin-option, .rp-dirwin-empty, .rp-kpwin-line, .rp-kpwin-variant, .rp-kpwin-variant-editor, .rp-kpwin-offer) {
  background: #1f6b56 !important;
  color: #ffffff !important;
  -webkit-text-fill-color: #ffffff !important;
  border-color: #5ef0c0 !important;
  box-shadow: 0 8px 18px rgb(0 0 0 / .28) !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin :is(h3, b, strong, label, span, p, small, .rp-dirwin-hint, .rp-kpwin-options-head, .order-workspace-modal-kicker, .rp-dirwin-sum, .workspace-back) {
  color: #ffffff !important;
  -webkit-text-fill-color: #ffffff !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin .rp-kpwin-total > div {
  background: #1f6b56 !important;
  color: #ffffff !important;
  -webkit-text-fill-color: #ffffff !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin .rp-kpwin-total b {
  color: #ffffff !important;
  -webkit-text-fill-color: #ffffff !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin :is(input, select, textarea) {
  background: #0c3329 !important;
  color: #ffffff !important;
  -webkit-text-fill-color: #ffffff !important;
  border-color: #5ef0c0 !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin :is(.btn-primary, .rp-dirwin-next, .rp-kpwin-send, .rp-dirwin-step.current) {
  background: #0b6b4e !important;
  border-color: #5ef0c0 !important;
  color: #ffffff !important;
  -webkit-text-fill-color: #ffffff !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin .rp-dirwin-step:not(.current) {
  background: #164a3c !important;
  color: #ffffff !important;
  -webkit-text-fill-color: #ffffff !important;
  border-color: #5ef0c0 !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin :is(.rp-kpwin-edit, .rp-kpwin-more button) {
  color: #5ef0c0 !important;
  -webkit-text-fill-color: #5ef0c0 !important;
}
${LIGHT_THEME} ${WORKSPACE} .modal-content.rp-kpwin :is(.rp-kpwin-dir, .rp-kpwin-costs, .rp-kpwin-to, .rp-kpwin-options, .rp-kpwin-total > div) {
  background: #ffffff !important;
  color: #002e32 !important;
  border-color: #0b6b4e !important;
  box-shadow: 0 8px 18px rgb(0 46 50 / .12) !important;
}
${LIGHT_THEME} ${WORKSPACE} .modal-content.rp-kpwin :is(.btn-primary, .rp-dirwin-next, .rp-dirwin-step.current) {
  background: #0b6b4e !important;
  border-color: #0b6b4e !important;
  color: #ffffff !important;
  -webkit-text-fill-color: #ffffff !important;
}
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kp-card {
  border: 2px solid #002e32 !important;
  padding: 0 0 10px !important;
  overflow: hidden;
}
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kp-card .rp-kpwin-dir-head {
  background: var(--dir-tint, #f7f8f9) !important;
  color: var(--dir-deep, #002e32) !important;
  -webkit-text-fill-color: var(--dir-deep, #002e32) !important;
  margin: 0 0 8px;
  padding: 10px 12px;
}
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kp-card .rp-kpwin-dir-head :is(b, span) {
  color: var(--dir-deep, #002e32) !important;
  -webkit-text-fill-color: var(--dir-deep, #002e32) !important;
  font-weight: 700 !important;
}
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kp-card .rp-kp-table-wrap {
  margin: 0 10px;
  width: auto;
  max-width: calc(100% - 20px);
}
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kp-card .rp-kpwin-edit {
  margin: 8px 12px 0;
}

/* Состав layouts for the review switch, and the readability floor on every light KP sheet. */
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kp-table-wrap {
  display: block;
  overflow-x: auto !important;
  overflow-y: hidden;
  border: 1px solid #002e32;
  max-width: 100%;
  width: 100%;
}
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kp-invoice {
  max-width: none !important;
}
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kp-invoice {
  width: max-content;
  min-width: 100%;
  border-collapse: collapse;
  font-size: 15px;
  font-weight: 500;
}
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kp-invoice :is(th, td) {
  white-space: nowrap;
}
@media (max-width: 700px) {
  ${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kp-invoice { width: 560px !important; min-width: 560px !important; max-width: none !important; }
  ${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kp-invoice :is(th, td) { white-space: normal; padding: 6px 4px; }
  ${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kpwin-price input { width: 3.6rem; }
}
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kp-invoice td:first-child {
  white-space: normal;
  min-width: 9.5rem;
}
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kpwin-price input {
  width: 4.6rem;
}
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-dirwin-foot:has(.rp-kpwin-total) {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-dirwin-foot .rp-kpwin-total {
  margin: 0;
}
@media (max-width: 768px) {
  html:not(#_#_) body .modal-content.rp-kpwin table.rp-kp-invoice thead { display: table-header-group !important; }
  html:not(#_#_) body .modal-content.rp-kpwin table.rp-kp-invoice tbody { display: table-row-group !important; }
  html:not(#_#_) body .modal-content.rp-kpwin table.rp-kp-invoice tr { display: table-row !important; background: transparent !important; }
  html:not(#_#_) body .modal-content.rp-kpwin table.rp-kp-invoice th,
  html:not(#_#_) body .modal-content.rp-kpwin table.rp-kp-invoice td {
    display: table-cell !important;
  }
  html:not(#_#_) body .modal-content.rp-kpwin table.rp-kp-invoice td::before,
  html:not(#_#_) body .modal-content.rp-kpwin table.rp-kp-invoice td[data-mobile-label]::before {
    content: none !important;
  }
}
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kp-invoice th,
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kp-invoice td {
  border-bottom: 1px solid #002e32;
  padding: 8px 10px;
  text-align: left;
  vertical-align: middle;
  font-size: 15px;
  font-weight: 500;
}
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kp-invoice th {
  font-weight: 700;
}
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kp-invoice td b,
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kp-invoice .rp-kpwin-price b,
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kpwin-price b,
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kpwin-dir-sum,
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kpwin-total b {
  font-weight: 700 !important;
}
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kp-group td {
  border-left: 6px solid var(--dir-color, #004d4f);
  font-weight: 700;
}
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kp-subtotal td,
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kp-grand td {
  font-weight: 700;
  border-top: 2px solid #002e32;
}
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kp-grand td {
  font-size: 16px;
}
${LIGHT_THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kp-invoice tbody tr.rp-kp-line:nth-child(even) td {
  background: #f4efe4 !important;
}
${LIGHT_THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kp-invoice tbody tr.rp-kp-line:nth-child(odd) td {
  background: #ffffff !important;
}
${LIGHT_THEME} ${WORKSPACE} .modal-content.rp-kpwin :is(.rp-kpwin-line, .rp-kpwin-line span, .rp-kp-invoice td, .rp-kp-invoice th, .rp-kpwin-option, .rp-kpwin-option span, .rp-kpwin-dir-head b, .rp-dirwin-hint, .rp-kpwin-options-head, .rp-kpwin-price small, .rp-kpwin-costs, .rp-kpwin-costs label) {
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32 !important;
  font-size: 15px !important;
  font-weight: 500 !important;
  opacity: 1 !important;
}
${LIGHT_THEME} ${WORKSPACE} .modal-content.rp-kpwin :is(.rp-dirwin-hint, .rp-kpwin-options-head, .rp-kpwin-price small, .rp-kpwin-costs-head small) {
  color: #004d4f !important;
  -webkit-text-fill-color: #004d4f !important;
  font-weight: 500 !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin :is(.rp-kp-invoice td, .rp-kp-invoice th, .rp-kpwin-line, .rp-kpwin-option, .rp-kpwin-option span, .rp-dirwin-hint) {
  color: #ffffff !important;
  -webkit-text-fill-color: #ffffff !important;
  font-size: 15px !important;
  font-weight: 500 !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin .rp-kp-card {
  border-color: #5ef0c0 !important;
  background: #1f6b56 !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin .rp-kp-invoice tbody tr.rp-kp-line:nth-child(even) td {
  background: #164a3c !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin .rp-kp-invoice tbody tr.rp-kp-line:nth-child(odd) td {
  background: #0f3d30 !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin .rp-kp-table-wrap {
  border-color: #ffffff !important;
  background: #0f3d30 !important;
}
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kp-card .rp-kpwin-dir-head {
  background: var(--dir-tint, #f7f8f9) !important;
  color: var(--dir-deep, #002e32) !important;
  -webkit-text-fill-color: var(--dir-deep, #002e32) !important;
}
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kp-card .rp-kpwin-dir-head :is(b, span) {
  color: var(--dir-deep, #002e32) !important;
  -webkit-text-fill-color: var(--dir-deep, #002e32) !important;
  font-size: 15px !important;
  font-weight: 700 !important;
}
/* Owner field standard, applied here to the KP window. DESIGN.md is the rule for every CRM form. */
${THEME} ${WORKSPACE} .modal-content.rp-kpwin :is(input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]), select, textarea) {
  box-sizing: border-box !important;
  min-height: 46px !important;
  height: 46px !important;
  padding: 8px 12px !important;
  border: 1px solid #3f4f4b !important;
  border-radius: 8px !important;
  background: #ffffff !important;
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32 !important;
  font-size: 15px !important;
  font-weight: 700 !important;
  box-shadow: none !important;
}
${THEME} ${WORKSPACE} .modal-content.rp-kpwin textarea {
  height: auto !important;
  min-height: 46px !important;
}
${THEME} ${WORKSPACE} .modal-content.rp-kpwin select {
  appearance: none !important;
  -webkit-appearance: none !important;
  padding-right: 36px !important;
  background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 16 16'><path fill='none' stroke='%23002e32' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' d='M3 6l5 5 5-5'/></svg>") !important;
  background-repeat: no-repeat !important;
  background-position: right 10px center !important;
  background-size: 16px 16px !important;
}
${THEME} ${WORKSPACE} .modal-content.rp-kpwin :is(label, .rp-kpwin-variant-field > span, .rp-kpwin-costs label, .rp-kp-invoice th) {
  font-weight: 700 !important;
}
${THEME} ${WORKSPACE} .modal-content.rp-kpwin :is(.workspace-back, .rp-kpwin-edit, .rp-kpwin-more button, .btn-ghost, .rp-kpwin-variant-add) {
  min-height: 44px !important;
  padding: 8px 14px !important;
  border: 1px solid #3f4f4b !important;
  border-radius: 8px !important;
  background: #ffffff !important;
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32 !important;
  font-weight: 700 !important;
  text-decoration: none !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin :is(input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]), select, textarea) {
  background: #0c3329 !important;
  border-color: #d5efe4 !important;
  color: #ffffff !important;
  -webkit-text-fill-color: #ffffff !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin select {
  background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 16 16'><path fill='none' stroke='%23ffffff' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' d='M3 6l5 5 5-5'/></svg>") !important;
}
${EMERALD} ${WORKSPACE} .modal-content.rp-kpwin :is(.workspace-back, .rp-kpwin-edit, .rp-kpwin-more button, .btn-ghost, .rp-kpwin-variant-add) {
  background: #0c3329 !important;
  border-color: #d5efe4 !important;
  color: #ffffff !important;
  -webkit-text-fill-color: #ffffff !important;
}
${THEME} ${WORKSPACE} .modal-content.rp-kpwin .rp-kpwin-price input {
  width: 5.4rem !important;
  min-height: 46px !important;
  height: 46px !important;
  text-align: center;
}

/* Owner, 2026-12-29: the status on «Сегодня» is a small pill, like the chips of «Пульт владельца».
   Time is the large line; the client, the address and the service follow. A missing name is never «-». */
${THEME} .app-shell:is(.role-measurer, .role-installer) :is(.field-task-card, .field-metric-strip, .field-route-strip, .iday-visit-card) {
  border-radius: 16px !important;
  overflow: hidden;
}
${THEME} .app-shell:is(.role-measurer, .role-installer) .field-task-card {
  margin-bottom: 12px;
  border: 1px solid #c5d9d0 !important;
  background: #ffffff !important;
  box-shadow: none !important;
}
${EMERALD} .app-shell:is(.role-measurer, .role-installer) .field-task-card {
  border-color: #3d6b5c !important;
  background: #0d2c28 !important;
}
${THEME} .app-shell:is(.role-measurer, .role-installer) .field-task-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
${THEME} .app-shell:is(.role-measurer, .role-installer) .field-task-time {
  font-size: 1.45rem !important;
  line-height: 1.15 !important;
  font-weight: 750 !important;
  letter-spacing: -0.02em;
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32 !important;
}
${EMERALD} .app-shell:is(.role-measurer, .role-installer) .field-task-time {
  color: #f4fff9 !important;
  -webkit-text-fill-color: #f4fff9 !important;
}
${THEME} .app-shell:is(.role-measurer, .role-installer) .field-task-status {
  display: inline-flex !important;
  align-items: center;
  align-self: flex-start;
  flex: none;
  height: auto !important;
  min-height: 0 !important;
  padding: 1px 8px !important;
  border-radius: 999px !important;
  border: 1px solid !important;
  font-size: 12px !important;
  font-weight: 650 !important;
  line-height: 1.4 !important;
  white-space: nowrap;
}
${THEME} .app-shell:is(.role-measurer, .role-installer) .field-task-status.is-accepted,
${THEME} .app-shell:is(.role-measurer, .role-installer) .field-task-status.is-done {
  background: #d5f0df !important;
  border-color: #2f8f5b !important;
  color: #0f5a34 !important;
  -webkit-text-fill-color: #0f5a34 !important;
}
${THEME} .app-shell:is(.role-measurer, .role-installer) .field-task-status.is-waiting {
  background: #fff1cc !important;
  border-color: #d29a1f !important;
  color: #6b4300 !important;
  -webkit-text-fill-color: #6b4300 !important;
}
${THEME} .app-shell:is(.role-measurer, .role-installer) .field-task-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 8px;
  border: 1px solid #c5d9d0;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 650;
  line-height: 1.4;
}
${THEME} .app-shell:is(.role-measurer, .role-installer) .field-metric-strip,
${THEME} .app-shell:is(.role-measurer, .role-installer) .field-route-strip {
  display: flex;
  gap: 8px;
  margin: 0 0 12px;
  padding: 10px 12px;
  border: 1px solid #c5d9d0;
  background: #ffffff;
}
${EMERALD} .app-shell:is(.role-measurer, .role-installer) :is(.field-metric-strip, .field-route-strip) {
  border-color: #3d6b5c;
  background: #0d2c28;
  color: #f4fff9;
}
${THEME} .app-shell:is(.role-measurer, .role-installer) .field-metric-strip { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
${THEME} .app-shell:is(.role-measurer, .role-installer) .field-route-strip { align-items: center; justify-content: space-between; flex-wrap: wrap; }
${THEME} .app-shell:is(.role-measurer, .role-installer) .field-route-go {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: 0 12px;
  border-radius: 999px;
  background: #004d4f;
  color: #f7f8f9 !important;
  -webkit-text-fill-color: #f7f8f9 !important;
  font-weight: 700;
  text-decoration: none;
}
${EMERALD} .app-shell:is(.role-measurer, .role-installer) .field-route-go { background: #0b6b4e; }
${THEME} .app-shell:is(.role-measurer, .role-installer) .field-task-actions {
  display: grid;
  grid-template-columns: 1.4fr 0.8fr 0.9fr 0.9fr;
  border-top: 1px solid #d2e3da;
  background: #f7fbf9;
}
${EMERALD} .app-shell:is(.role-measurer, .role-installer) .field-task-actions { border-top-color: #3d6b5c; background: #0a2421; }
${THEME} .app-shell:is(.role-measurer, .role-installer) .field-task-actions > * {
  min-height: 44px;
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32 !important;
  background: transparent !important;
}
${EMERALD} .app-shell:is(.role-measurer, .role-installer) .field-task-actions > * {
  color: #f4fff9 !important;
  -webkit-text-fill-color: #f4fff9 !important;
}
${THEME} .app-shell:is(.role-measurer, .role-installer) .field-task-actions .field-primary-action {
  background: #004d4f !important;
  color: #f7f8f9 !important;
  -webkit-text-fill-color: #f7f8f9 !important;
}
${EMERALD} .app-shell:is(.role-measurer, .role-installer) .field-task-actions .field-primary-action { background: #0b6b4e !important; }
${THEME} .app-shell:is(.role-measurer, .role-installer) .field-task-card h3,
${THEME} .app-shell:is(.role-measurer, .role-installer) .field-task-kicker,
${THEME} .app-shell:is(.role-measurer, .role-installer) .field-task-meta,
${THEME} .app-shell:is(.role-measurer, .role-installer) .field-route-title,
${THEME} .app-shell:is(.role-measurer, .role-installer) .field-route-line,
${THEME} .app-shell:is(.role-measurer, .role-installer) .field-metric-strip :is(small, strong) {
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32 !important;
}
${EMERALD} .app-shell:is(.role-measurer, .role-installer) .field-task-card h3,
${EMERALD} .app-shell:is(.role-measurer, .role-installer) .field-task-kicker,
${EMERALD} body:has(> #app > .app-shell.role-measurer) .app-shell.role-measurer .app-content .field-task-card :is(.field-task-kicker, .field-task-meta, .field-task-meta a),
${EMERALD} .app-shell.role-installer .app-content .field-task-card .field-task-meta,
${EMERALD} .app-shell:is(.role-measurer, .role-installer) .field-task-size,
${EMERALD} .app-shell:is(.role-measurer, .role-installer) .field-task-size b,
${EMERALD} .app-shell:is(.role-measurer, .role-installer) .field-route-title,
${EMERALD} .app-shell:is(.role-measurer, .role-installer) .field-route-line,
${EMERALD} .app-shell:is(.role-measurer, .role-installer) .field-metric-strip :is(small, strong) {
  color: #f4fff9 !important;
  -webkit-text-fill-color: #f4fff9 !important;
}
${EMERALD} .app-shell:is(.role-measurer, .role-installer) .field-metric-strip,
${EMERALD} .app-shell:is(.role-measurer, .role-installer) .field-metric-strip > div,
${EMERALD} .app-shell:is(.role-measurer, .role-installer) .field-route-strip {
  background: #0d2c28 !important;
  background-image: none !important;
  border-color: #3d6b5c !important;
}
${EMERALD} .app-shell:is(.role-measurer, .role-installer) .field-task-actions {
  background: #0a2421 !important;
}
${EMERALD} .app-shell:is(.role-measurer, .role-installer) .field-task-actions > * {
  background: #0a2421 !important;
  color: #f4fff9 !important;
  -webkit-text-fill-color: #f4fff9 !important;
  border-right-color: #3d6b5c !important;
}
${EMERALD} .app-shell:is(.role-measurer, .role-installer) .field-task-actions .field-primary-action {
  background: #0b6b4e !important;
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb !important;
}
${THEME} .app-shell:is(.role-measurer, .role-installer) .field-task-size {
  margin-top: 8px;
  color: #002e32 !important;
  -webkit-text-fill-color: #002e32 !important;
  font-size: 13px;
}
`;

export const LIVING_GLASS_HTML = `<style id="rolanpro-living-glass" media="screen">${LIVING_GLASS_CSS}</style>`;
