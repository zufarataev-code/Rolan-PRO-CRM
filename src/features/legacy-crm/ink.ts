import { LIGHT_BOXES } from "./living-glass";
import { stageNeon } from "../crm-shell/stage-neon";

/**
 * Ink of the working CRM inside /crm.
 *
 * Owner, 2026-12-23: «во многих местах на светлом фоне светлые буквы». The same trouble came back several times
 * because each fix painted the TEXT («every .text-gray-500 is light now») while the boxes under it are of both
 * kinds, so every fix broke the boxes of the other kind.
 *
 * Here the BOX decides. A box names its ink once (dark letters or light letters), and any text inside takes the
 * ink of the nearest box. A new light box goes to LIGHT_BOXES (living-glass.ts), a new dark one to DARK_BOXES.
 * Do not add colours to text classes. e2e/crm-contrast-crawl.browser.ts measures the result in CI.
 */

/** `:not(#_#_)` only adds weight: this layer is the last word on ink over the older per-screen rules. */
const FRAME = 'html[data-rp-embed="1"]:not(#_#_)';
const BODY = "body:has(> #app > .app-shell:is(.role-owner, .role-manager))";
const ANY = `${FRAME} ${BODY}`;
const EMERALD = `${FRAME}[data-rp-crm-theme="emerald"] ${BODY}`;
const LIGHT = `${FRAME}:not([data-rp-crm-theme="emerald"]) ${BODY}`;
/** Client documents keep their own colours. */
const NOT_DOCUMENT = ":not(.pdf-document, .pdf-document *, .gm-style, .gm-style *)";

const DARK_INK = `--ink: #10312b; --ink-muted: #35544e; --ink-accent: #0b5a4a; --ink-info: #1d4e7e; --ink-ok: #17583f;
  --ink-warn: #74400a; --ink-danger: #8f2027; --ink-violet: #5b21b6;`;
const LIGHT_INK = `--ink: #f7fffb; --ink-muted: #d7f3e8; --ink-accent: #a0ecd0; --ink-info: #acd9ff; --ink-ok: #9ff0c6;
  --ink-warn: #ffdc9f; --ink-danger: #ffc2c6; --ink-violet: #dccbff;`;
/** The older layers read these names. */
const ALIASES = `--text: var(--ink); --text-muted: var(--ink-muted); --lg-text: var(--ink); --lg-muted: var(--ink-muted);
  --lg-accent: var(--ink-accent); --lg-info-text: var(--ink-info); --lg-success-text: var(--ink-ok);
  --lg-warning-text: var(--ink-warn); --lg-danger-text: var(--ink-danger); color: var(--ink) !important;`;

/** Cards and controls that are dark emerald in the dark theme. */
export const DARK_BOXES = [
  ".card", ".bg-white", ".bg-slate-50", ".bg-slate-100", ".bg-slate-200", ".bg-gray-50", ".bg-gray-100",
  ".erp-intake-card", ".erp-intake-footer", ".field-task-card", ".field-metric-strip", ".field-metric-strip > div", ".field-task-compose",
  ".rates-tile", ".service-direction-card", ".service-direction-intro", ".service-editor-panel", ".ops-tab",
  ".hist-stat", ".settings-hub-item", ".settings-hub-icon", ".empty-state", ".btn-ghost", ".btn-primary", ".tag",
  ".project-film-bar", ".order-clean-topbar", ".project-feed-deposit",
] as const;

/** Dark work surfaces audited against the home screen. Keep technical drawings, printable
 * documents and semantic warning pills out of this list. A background and its ink change together.
 * Light theme still uses the established light-box treatment. */
export const UNIFIED_EMERALD_PANELS = [
  ".crm-notes", ".project-feed-services", ".project-feed-section", ".project-feed-gate",
  ".project-feed-next", ".project-feed-check", ".project-service-list", ".project-service-footer",
  ".project-service-fact", ".project-service-ledger", ".project-past-projects", ".project-direction-card",
  ".order-workspace-modal-body:not(.hist-page)", ".rp-dirwin-body", ".rp-dirwin-foot", ".rp-dirwin-steps",
  ".rp-dirwin-row", ".rp-dirwin-pick", ".install-chip", ".install-progress", ".install-quick",
  ".install-travel", ".service-directory-body", ".service-directory-head", ".service-directory-row",
  ".service-pricing-metric", ".service-pricing-costs", ".service-editor-panel",
  ".ops-hero", ".ops-card", ".ops-lane", ".ops-stage-card", ".rates-hero",
  ".work-item-card", ".phone-user-menu", ".rp-invoice-modal", ".rp-invoice-pay",
  ".project-cashier-add-toggle", ".rp-dir-pos-card",
] as const;
const UNIFIED_PANEL_PAINT = `background: linear-gradient(150deg, #17483c, #0f362e) !important;
  border-color: #52947c !important; ${LIGHT_INK} ${ALIASES}`;
const STAGE_PICKER_RULES = ["lead", "consult", "measure", "proposal", "install", "payment", "done"].map((key) =>
  `${EMERALD} [data-rp-stage-picker="${key}"] { --stage-picker-color: ${stageNeon(key, "#52947c")}; }`).join("\n");
/** Pale in both themes, but known here only: they are painted by a parent, an inline style or a script. */
const MORE_LIGHT_BOXES = [
  // The sheet of «Расчёт проекта» and of the other workspace windows is pale in both themes.
  ".order-workspace-modal-body:not(.hist-page)",
  ".rp-dirwin-body", ".rp-cashier-crumb:not(.current)", ".rp-kpwin-costs", ".install-travel", ".manager-room-tab", ".catalog-roll-widths label", ".rpe-measure",
  '.modal-content [style*="background:#EEF2F8" i]', '.modal-content [style*="background: #EEF2F8" i]',
];

/** Dark in both themes: their own rules paint them so. */
const ALWAYS_DARK = [
  ".rates-hero", ".ops-hero", ".rp-cashier-crumb.current",
  ".hist-num", ".modal-content.workspace-modal:has(#client-contact-phone)",
  ".modal-content.workspace-modal:has(#client-contact-phone) :is(input, select, textarea)",
  ".order-workspace-modal:has(.client-passport) .order-workspace-modal-head",
  ".card:has(> div > [data-client-projects]) > .flex:first-child", ".orders-command-head",
  // Extra payments to installers: the panel, its window and the «Из чего сумма» list.
  ".installer-adjust", ".installer-adjust-modal", ".installer-pay-breakdown",
];

/** Text that stood straight on the photo: it gets a plate, light or dark with the theme. */
const PLATES = [
  ".app-content h1", ".app-content > div > h2", ".settings-hub > p", ".rates-note", ".hist-foot", ".service-direction-page > p", ".settings-hub > div > p", ".service-direction-intro", ".app-content [data-hist-live-edit]", ".app-content .project-feed-deposit",
  ".app-content h3.font-bold.text-slate-900.mb-3",
  ".app-content .hist-link", ".app-content .hist-page > .hist-muted",
];

const FIELD = ':is(input:not([type="checkbox"], [type="radio"], [type="range"], [type="color"], [type="hidden"]), select, textarea)';
const HUES = (names: string, shades: string) => names.split(" ").flatMap((hue) => shades.split(" ").map((shade) => `.text-${hue}-${shade}`)).join(", ");
const NEUTRAL = "slate gray";

export const INK_CSS = `
/* 1. The boxes. */
${ANY} { ${DARK_INK} ${ALIASES} }
${EMERALD} { ${LIGHT_INK} ${ALIASES} }
${EMERALD} :where(.modal-content, .modal-content .emp-tile, .hist-card, .hist-sec, .hist-svc, .hist-chip, .hist-pill) { ${LIGHT_INK} ${ALIASES} }
${ANY} :where(${LIGHT_BOXES.map((name) => `.${name}`).join(", ")}, ${MORE_LIGHT_BOXES.join(", ")},
  ${["amber", "blue", "cyan", "emerald", "green", "indigo", "orange", "purple", "red", "rose", "teal", "violet", "yellow", "sky"].flatMap((hue) => [`.bg-${hue}-50`, `.bg-${hue}-100`]).join(", ")})${NOT_DOCUMENT} { ${DARK_INK} ${ALIASES} }
${EMERALD} :where(${DARK_BOXES.join(", ")})${NOT_DOCUMENT} {
  ${LIGHT_INK} ${ALIASES}
  background: #0f3d30 !important;
  border-color: #8fd0b4 !important;
}
${EMERALD} :where(.btn-ghost, .tag) { background: #145a4c !important; }
/* One window or room opened beside the list of sizes: its light boxes stand on the panel's own dark ground. */
${EMERALD} .mm-cs-panel :is(.manager-window-card, .manager-window-card-head, .manager-window-service-bar, .manager-room-focus-head, .manager-measure-services, .manager-size-placeholder) { ${LIGHT_INK} ${ALIASES} }
${ANY} :where(${ALWAYS_DARK.join(", ")}) { ${LIGHT_INK} ${ALIASES} }
/* Measurement v2 stays a dark emerald sheet in the light theme too. Its body and footer are light boxes, so they need light letters here. */
${ANY} :where(.manager-measure-modal.mm-v2-on, .manager-measure-modal.mm-v2-on .manager-measure-body, .manager-measure-modal.mm-v2-on .manager-measure-footer) { ${LIGHT_INK} ${ALIASES} }
/* Owner, 2026-12-26: the project overview is dark only in the dark theme. In the light theme its cards are white
   (living-glass.ts), so its letters take the dark ink of that theme, and its heading needs no plate. */
${EMERALD} :where(.rpc) { ${LIGHT_INK} ${ALIASES} }
${LIGHT} .rpc .rpc-top h1 { background: transparent !important; padding: 0 !important; }
/* Claim cards stay dark only in the dark theme. In the light theme they are white, so their letters stay dark. */
${EMERALD} :where(.claim-card, .claim-dialog) { ${LIGHT_INK} ${ALIASES} }
${ANY} :where(${PLATES.join(", ")}) {
  ${DARK_INK} ${ALIASES}
  background: rgb(232 246 240 / .96) !important;
  border-radius: 4px;
  padding: 2px 8px;
}
${EMERALD} :where(${PLATES.join(", ")}) { ${LIGHT_INK} ${ALIASES} background: #0f3d30 !important; }

/* A table shows the box it stands in; the phone layer paints its rows white. Tinted rows keep their tint. */
${EMERALD} :where(.card, .ops-card, .modal-content) :where(table, tbody, thead, tr, td, th):not([class*="bg-"]) { background: transparent !important; }
${EMERALD} :where(.ops-card) td[data-mobile-label]::before { color: var(--ink-muted) !important; }

/* 2. Fields: a field is a box too. */
${LIGHT} :where(${FIELD})${NOT_DOCUMENT} { ${DARK_INK} ${ALIASES} }
${EMERALD} :where(${FIELD})${NOT_DOCUMENT} {
  ${LIGHT_INK} ${ALIASES}
  background-color: #0f3d30 !important;
  border-color: #8fd0b4 !important;
}
/* The window of an extra payment stays dark in both themes, and so do its fields.
   The claim window is white in the light theme, so its fields keep the dark letters of that theme.
   The document exception stays here too: it adds weight, without it the general rule above wins. */
${LIGHT} :where(.installer-adjust-modal) :where(${FIELD})${NOT_DOCUMENT} { ${LIGHT_INK} ${ALIASES} }
${LIGHT} :where(.claim-dialog) :where(${FIELD})${NOT_DOCUMENT} { ${DARK_INK} ${ALIASES} }
${LIGHT} :where(.manager-measure-modal.mm-v2-on) :where(${FIELD})${NOT_DOCUMENT},
${EMERALD} :where(.manager-measure-modal.mm-v2-on) :where(${FIELD})${NOT_DOCUMENT} {
  ${LIGHT_INK} ${ALIASES}
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb !important;
  background-color: #0a221c !important;
  border-color: #8fd0b4 !important;
}
${ANY} :where(.manager-measure-modal.mm-v2-on .mm-v2-kp) { color: #0b3d30 !important; }
${ANY} :where(.manager-measure-modal.mm-v2-on .mm-v2-badge.warn, .manager-measure-modal.mm-v2-on .mm-v2-film.is-warn, .manager-measure-modal.mm-v2-on .mm-v2-ready.warn, .manager-measure-modal.mm-v2-on .mm-v2-waste.warn, .manager-measure-modal.mm-v2-on .mm-v2-kp-warn) { color: #fff6e8 !important; -webkit-text-fill-color: #fff6e8 !important; background: #8a4b08 !important; }
${ANY} :where(.manager-measure-modal.mm-v2-on .mm-v2-badge.bad, .manager-measure-modal.mm-v2-on .mm-v2-ready.bad, .manager-measure-modal.mm-v2-on .mm-v2-waste.bad) { color: #fff5f5 !important; -webkit-text-fill-color: #fff5f5 !important; background: #8f2424 !important; }
${ANY} :where(.manager-measure-modal.mm-v2-on .mm-v2-pad .frac) { color: #fff6d8 !important; -webkit-text-fill-color: #fff6d8 !important; background: #6a4a12 !important; }
${ANY} :where(.manager-measure-modal.mm-v2-on .mm-v2-pad .back) { color: #fff5f5 !important; -webkit-text-fill-color: #fff5f5 !important; background: #7a3030 !important; }
${ANY} :where(.manager-measure-modal.mm-v2-on .mm-v2-pad .go) { color: #04241c !important; -webkit-text-fill-color: #04241c !important; background: #9ef0c4 !important; }
${ANY} :where(.manager-measure-modal.mm-v2-on .mm-v2-field.empty) { border-color: #f0c27a !important; }
${ANY} :where(.manager-measure-modal.mm-v2-on .mm-v2-field.filled, .manager-measure-modal.mm-v2-on .mm-v2-field.active) { border-color: #9ef0c4 !important; }
${ANY} :where(.manager-measure-modal.mm-v2-on .mm-v2-dim-label) { fill: #111 !important; color: #111 !important; -webkit-text-fill-color: #111 !important; }
${EMERALD} :where(.addr-search-input) { background: #0f3d30 !important; }
${ANY} :where(input, textarea)${NOT_DOCUMENT}::placeholder {
  color: var(--ink-muted) !important;
  -webkit-text-fill-color: var(--ink-muted) !important;
  opacity: 1 !important;
}

/* 3. The text takes the ink of its box. The fill colour follows the colour, it never sets its own. */
${ANY} *${NOT_DOCUMENT} { -webkit-text-fill-color: currentcolor !important; }
${ANY} :where(h1, h2, h3, h4, td, .kpi-value, .rates-tile-title, .erp-intake-card-title, .order-clean-heading, .project-command-title,
  .project-command-fact strong, .project-command-metric strong, .manager-measure-title, .rp-dirwin-sum, .rp-kpwin-options-head,
  .hist-stat b, .rates-tile b, .rpe b, .project-command-hero b:not(.project-pass-notices b), .modal-content [style*="color:#0F2440" i],
  ${HUES(NEUTRAL, "950 900 800")})${NOT_DOCUMENT} { color: var(--ink) !important; }
${ANY} :where(label:not(.claim-file-btn, [class*="chip"], [class*="card"], [class*="option"]), th, .hist-muted, .hist-use, .hist-list-when, .rates-note, .qe-muted, .qe-kicker,
  .settings-hub-description, .rp-dirwin-hint, .rp-dirwin-sub, .rp-dirwin-step.locked, .project-feed-deposit-label, .project-service-meta,
  .project-feed-doc.muted, .project-feed-gate-cnt, .manager-room-tab-meta, .order-workspace-modal-kicker, .order-clean-progress-summary-step, .rpe small, .rpe h4,
  .rpe-field, .rpe-field > span, .project-command-meta, .project-command-fact span, .rp-kpwin-price small, .rp-kpwin-sizes small,
  .rp-dirwin-pick span, .rp-dirwin-who span, .hist-list-row small, small, .hist-stat span, .service-direction-card p, .settings-hub p, .project-command-hero span:not([class], .project-pass-notices span),
  .rp-dirwin-toggle, .catalog-roll-widths label, .install-travel-edit,
  ${HUES(NEUTRAL, "700 600 500 400")})${NOT_DOCUMENT} { color: var(--ink-muted) !important; }
/* On a phone each table cell writes its column name itself (td::before): one grey for both themes was dark on dark. */
${ANY} :where(td:is([data-label], [data-mobile-label]))${NOT_DOCUMENT}::before { color: var(--ink-muted) !important; }
${ANY} :where(${HUES("blue sky cyan indigo", "500 600 700 800 900")}, .rp-cashier-kicker, .rpe-measure)${NOT_DOCUMENT} { color: var(--ink-info) !important; }
${ANY} :where(${HUES("emerald green teal", "500 600 700 800 900")}, .hist-ok, .hist-sec-sum, .hist-left, .hist-pill.ok, .rpe-link)${NOT_DOCUMENT} { color: var(--ink-ok) !important; }
${ANY} :where(${HUES("amber orange yellow", "500 600 700 800 900")}, .hist-warn, .hist-left.due, .hist-pill.man, .project-feed-next-kicker)${NOT_DOCUMENT} { color: var(--ink-warn) !important; }
${ANY} :where(${HUES("red rose", "500 600 700 800 900")}, .hist-danger)${NOT_DOCUMENT} { color: var(--ink-danger) !important; }
${ANY} :where(${HUES("purple violet", "500 600 700 800 900")})${NOT_DOCUMENT} { color: var(--ink-violet) !important; }

${ANY} :where(.btn-ghost[style*="#b91c1c"], .btn-ghost[style*="#dc2626"]) { color: var(--ink-danger) !important; }
${ANY} :where(.card svg text) { fill: var(--ink) !important; }

/* Faded controls and rows: less pale, so the letters stay readable. */
${ANY} :where(button:disabled, .opacity-50, .rp-dirwin-step.locked) { opacity: .8 !important; }

/* The funnel bar in the reports lies under its own label. */
${LIGHT} :where(.bg-gray-100.rounded-full > .bg-purple-600) { background: #d9c2fb !important; }
${LIGHT} :where(.bg-gray-100.rounded-full > .bg-blue-500) { background: #a9cdf8 !important; }
${EMERALD} :where(.bg-gray-100.rounded-full > .bg-blue-500) { background: #1c4a80 !important; }
/* The load bars stay pale indigo and purple. In the dark theme their labels are light, so the fill is darkened under them. */
${EMERALD} :where(.bg-gray-100.rounded-full > .bg-indigo-300) { background: #3d4c8a !important; }
${EMERALD} :where(.bg-gray-100.rounded-full > .bg-purple-300) { background: #5b3d86 !important; }
${EMERALD} :where(.hist-list-tag) { background: #0f3d30 !important; color: #d7f3e8 !important; }
${EMERALD} :where(.hist-list-tag.draft, .hist-list-tag.costs) { background: #3d2a12 !important; color: #ffdc9f !important; }

${ANY} :where(.rp-cashier-crumb, .rp-cashier-crumb-n) { color: var(--ink) !important; opacity: 1 !important; }
${ANY} :where(.rp-cashier-crumb-n) { background: transparent !important; }

/* The film chips are wider than half a phone: the next field used to lie over the chosen film. */
@media (max-width: 767px) { ${ANY} .hist-f:has(.film-brand-picker, .film-chosen) { grid-column: 1 / -1; } }

/* 4. Filled controls: the letters belong to the fill. */
${LIGHT} :where(.btn-primary)${NOT_DOCUMENT} { background: #0b6b4e !important; color: #f7fffb !important; }
${ANY} :where(.order-clean-stage-btn.current) { background: color-mix(in srgb, var(--stage) 55%, #06231d) !important; }
${ANY} :where(.order-clean-stage-btn.current, .order-clean-stage-btn.current *) { color: #fff !important; }
/* Work types and client tags keep their hue on the frame; the letters are mixed towards the ink. */
${ANY} :where(.work-type-chip) { color: var(--ink) !important; }
${ANY} :where(.project-tag:not(.is-on)) { color: color-mix(in srgb, var(--tag) 40%, #06120f) !important; }
${EMERALD} :where(.project-tag:not(.is-on)) { color: color-mix(in srgb, var(--tag) 30%, #fff) !important; }
${ANY} :where(button.project-tag.is-on) { background: color-mix(in srgb, var(--tag) 60%, #06120f) !important; color: #fff !important; }

/* The KP window is theme-aware (DESIGN.md). In the dark theme its body is dark, so its letters are light.
   The shared rule that keeps workspace bodies pale would otherwise put dark ink on that dark sheet. */
${EMERALD}:not(#_#_) .modal-content.rp-kpwin,
${EMERALD}:not(#_#_) .modal-content.rp-kpwin :where(.order-workspace-modal-body, .rp-dirwin-body, .rp-dirwin-steps, .rp-dirwin-foot, .rp-dirwin-hint, .rp-kpwin-dir, .rp-kpwin-costs, .rp-kpwin-options, .rp-kpwin-option, .rp-kpwin-options-head, .rp-kpwin-line, .rp-kpwin-to, .rp-dirwin-empty) {
  ${LIGHT_INK} ${ALIASES}
}
${EMERALD}:not(#_#_) .modal-content.rp-kpwin :where(.rp-dirwin-hint, .rp-kpwin-options-head, .order-workspace-modal-kicker, small) {
  color: #d7f3e8 !important;
  -webkit-text-fill-color: #d7f3e8 !important;
}
${EMERALD}:not(#_#_) .modal-content.rp-kpwin :where(.btn-primary, .rp-dirwin-next) {
  background: #0b6b4e !important;
  background-color: #0b6b4e !important;
  color: #f7fffb !important;
  -webkit-text-fill-color: #f7fffb !important;
  border-color: #0b6b4e !important;
}
${LIGHT}:not(#_#_) .modal-content.rp-kpwin :where(.btn-primary, .rp-dirwin-next) {
  background: #004d4f !important;
  background-color: #004d4f !important;
  color: #f7f8f9 !important;
  -webkit-text-fill-color: #f7f8f9 !important;
}

/* The direction header is a light tint in both themes, so its letters stay the direction deep colour. */
${EMERALD}:not(#_#_) .modal-content.rp-kpwin .rp-kp-card .rp-kpwin-dir-head,
${EMERALD}:not(#_#_) .modal-content.rp-kpwin .rp-kp-card .rp-kpwin-dir-head :where(b, span),
${LIGHT}:not(#_#_) .modal-content.rp-kpwin .rp-kp-card .rp-kpwin-dir-head,
${LIGHT}:not(#_#_) .modal-content.rp-kpwin .rp-kp-card .rp-kpwin-dir-head :where(b, span) {
  color: var(--dir-deep, #002e32) !important;
  -webkit-text-fill-color: var(--dir-deep, #002e32) !important;
}

/* 2026-12-30 owner standard: the same emerald ground and ink in every internal work window.
   Rules follow the previous box palette, so only these known work surfaces change. */
${EMERALD}:not(#_#_#_) :where(${UNIFIED_EMERALD_PANELS.join(", ")})${NOT_DOCUMENT} {
  ${UNIFIED_PANEL_PAINT}
}
${EMERALD}:not(#_#_#_) :where(.crm-notes, .project-feed-check, .project-service-fact, .rp-dirwin-pick, .rp-dirwin-row, .service-pricing-metric, .phone-user-menu, .rp-invoice-modal) :where(h3,b,strong,button:not(.btn-primary,.btn-ghost),.crm-notes-title,.crm-note p,.project-feed-check-total,.rp-dirwin-sum)${NOT_DOCUMENT} { color: var(--ink) !important; -webkit-text-fill-color: currentColor !important; }
${EMERALD}:not(#_#_#_) :where(.crm-notes,.project-feed-check,.project-service-fact,.rp-dirwin-pick,.service-pricing-metric) :where(small,span,.crm-note-meta,.project-feed-check-kicker,.crm-notes-more)${NOT_DOCUMENT} { color: var(--ink-muted) !important; -webkit-text-fill-color: currentColor !important; }
${EMERALD}:not(#_#_#_) :where(.project-direction-tile,.project-service-row,.rp-kp-card .rp-kpwin-dir-head)${NOT_DOCUMENT} {
  ${LIGHT_INK} ${ALIASES}
  background: color-mix(in srgb, var(--direction-color, var(--dir-color, #16a36a)) 22%, #10342d) !important;
  border-color: var(--direction-color, var(--dir-color, #52947c)) !important;
}
${EMERALD}:not(#_#_#_) :where(.project-direction-tile,.project-service-row,.rp-kp-card .rp-kpwin-dir-head) :where(b,strong,span,small)${NOT_DOCUMENT} {
  color: var(--ink) !important; -webkit-text-fill-color: currentColor !important;
}
${EMERALD}:not(#_#_#_) :where(.work-type-chip) {
  ${LIGHT_INK} ${ALIASES}
  background: color-mix(in srgb,var(--work-color,#16a36a) 20%,#10342d) !important;
  border-color: var(--work-color,#52947c) !important;
}
${STAGE_PICKER_RULES}
${EMERALD}:not(#_#_#_) [data-rp-stage-picker] {
  ${LIGHT_INK} ${ALIASES}
  background: color-mix(in srgb,var(--stage-picker-color,#52947c) 23%,#10342d) !important;
  border-color: var(--stage-picker-color,#52947c) !important;
  border-inline-start: 4px solid var(--stage-picker-color,#52947c) !important;
}
${EMERALD}:not(#_#_#_) [data-rp-stage-picker]:disabled { opacity: .8; }
${EMERALD}:not(#_#_#_) .rp-invoice-modal .rp-invoice-issue {
  background: #0b6b4e !important; border-color: #8fd0b4 !important; color: #f7fffb !important;
}
/* Keep nested controls paired with their actual surfaces; these legacy labels otherwise
   retain their old pale-sheet colours after the panel is repainted. */
${EMERALD}:not(#_#_#_) :where(.project-feed-gate-head,.project-feed-gate-head > span:not(.project-feed-gate-cnt),.project-feed-gate-head b,.service-directory-row-title,.service-directory-row-price)${NOT_DOCUMENT} {
  color: var(--ink) !important; -webkit-text-fill-color: currentColor !important;
}
${EMERALD}:not(#_#_#_) :where(.project-past-summary,.rp-dirwin-body .rp-dirwin-empty,.rp-dirwin-body .rp-dirwin-move > summary,.install-travel-pay,.service-directory-row-meta)${NOT_DOCUMENT} {
  color: var(--ink-muted) !important; -webkit-text-fill-color: currentColor !important;
}
${EMERALD}:not(#_#_#_) .service-directory-head .service-directory-kicker${NOT_DOCUMENT} {
  color: color-mix(in srgb, var(--svc-color,#8fd0b4) 25%, #fff) !important; -webkit-text-fill-color: currentColor !important;
}
/* The project service status is still a pale neutral pill: preserve the pill's dark text. */
${EMERALD}:not(#_#_#_) .project-service-row .project-service-status${NOT_DOCUMENT} {
  background: #eef2f7 !important; ${DARK_INK} ${ALIASES}
  -webkit-text-fill-color: currentColor !important;
}
/* These buttons have their own white backgrounds, not the emerald parent's background. */
${EMERALD}:not(#_#_#_) :is(.rp-invoice-modal .workspace-back,.install-row.open[data-install-whole])${NOT_DOCUMENT} {
  ${UNIFIED_PANEL_PAINT}
  -webkit-text-fill-color: currentColor !important;
}
${EMERALD}:not(#_#_#_) .install-row.open[data-install-whole] :is(.install-row-top b,.install-row-meta,.install-row-go)${NOT_DOCUMENT} {
  color: var(--ink) !important; -webkit-text-fill-color: currentColor !important;
}
/* The service catalog and individual installation cards keep their direction
   accent border on a dark work surface. Photos and semantic status pills stay intact. */
${EMERALD}:not(#_#_#_) :where(.rp-cashier-card,.install-row)${NOT_DOCUMENT} {
  ${UNIFIED_PANEL_PAINT}
  border-inline-start-color: var(--work-color,var(--svc-color,var(--dir-color,#52947c))) !important;
}
${EMERALD}:not(#_#_#_) :where(.rp-cashier-card .rp-cashier-title,.rp-cashier-card .rp-cashier-meta,.rp-cashier-card .rp-cashier-kind,.install-row .install-row-top b,.install-row .install-row-meta,.install-row .install-row-when,.install-row .install-row-who,.install-row .install-row-go)${NOT_DOCUMENT} {
  color: var(--ink) !important; -webkit-text-fill-color: currentColor !important;
}
${EMERALD}:not(#_#_#_) :where(.rp-cashier-card.selected,.rp-cashier-card[aria-pressed="true"])${NOT_DOCUMENT} {
  outline:2px solid #94e8bc; outline-offset:-2px;
}
/* Estimate workspace: the cost rows are on an emerald section; the sticky
   footer had its own opaque white background. Pair both with their actual ink. */
${EMERALD}:not(#_#_#_) .project-estimate-section .order-clean-list-row :is(span,b)${NOT_DOCUMENT} {
  color: var(--ink) !important; -webkit-text-fill-color: currentColor !important;
}
${EMERALD}:not(#_#_#_) .order-workspace-modal-body .project-estimate-footer${NOT_DOCUMENT} {
  ${UNIFIED_PANEL_PAINT}
}
${EMERALD}:not(#_#_#_) .order-workspace-modal-body .project-estimate-footer :is(.project-estimate-total label,.text-gray-500)${NOT_DOCUMENT} {
  color: var(--ink-muted) !important; -webkit-text-fill-color: currentColor !important;
}
/* Invoice form is an internal editor, not the printable invoice. Keep it readable on every phone. */
@media(max-width: 767px) {
  ${ANY} .rp-invoice-modal > .rp-invoice-grid { grid-template-columns: minmax(0,1fr) !important; }
  ${ANY} .rp-invoice-modal > .rp-invoice-grid > label { grid-column: 1 / -1 !important; display:flex !important; flex-direction:column; min-width:0 !important; width:100% !important; word-break:normal !important; overflow-wrap:normal !important; }
  ${ANY} .rp-invoice-modal > .rp-invoice-grid > label :is(input,select) { width:100% !important; min-width:0 !important; }
}
/* 5. The installer's cabinet is dark on the bright photo: its loose headings get the plate of its own cards. */
html:not(#_#_) body:has(> #app > .app-shell.role-installer) .app-content :is(h1, h2, h3):not(.card *, .field-task-card *, [class*="card"] *) {
  width: fit-content;
  padding: 2px 8px;
  border-radius: 4px;
  background: #0f3d30 !important;
  color: #f7fffb !important;
  -webkit-text-fill-color: currentcolor !important;
}
`;

export const INK_HTML = `<style id="rolanpro-ink" media="screen">${INK_CSS}</style>`;
