import { LIGHT_BOXES } from "./living-glass";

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

/** Owner, 2026-12-26: no white boxes in the dark theme. The project card, its windows and the academy lanes were
 *  pale in both themes; in the dark theme they are emerald too (e2e/crm-contrast-crawl.browser.ts checks it).
 *  Their own rules colour the letters inside (slate, navy, violet), so those letters take the ink of the box. */
const NEWLY_DARK = [
  ".project-feed-gate", ".project-past", ".project-feed-check", ".project-direction-tile", ".project-cashier-map",
  ".project-service-list", ".project-service-row", ".project-service-footer", ".project-expenses", ".order-clean-note",
  ".rp-dirwin-body", ".rp-dirwin-steps", ".rp-dirwin-step:not(.done, .current)", ".rp-dirwin-foot", ".rp-dirwin-warn",
  ".install-row", ".install-hint", ".install-travel",
  ".rp-kpwin-costs", ".rp-kpwin-dir", ".rp-kpwin-total > div", ".project-service-arrow", ".project-service-status", ".install-state",
  ".service-directory-head", ".service-directory-body", ".service-directory-row", ".ops-lane",
  '.modal-content [style*="background:#EEF2F8" i]', '.modal-content [style*="background: #EEF2F8" i]',
  // «Как клиент заплатит» in the invoice window takes the direction's pale tint inline.
  '.rounded-lg.mt-3.p-3[style*="background:"]',
];
const DARK_BOX_LIST = [...DARK_BOXES, ...NEWLY_DARK];

/** Pale, but known here only: they are painted by a parent, an inline style or a script. In the dark theme some of
 *  them are emerald (DARK_BOXES), the rule for those comes later and wins. */
const MORE_LIGHT_BOXES = [
  // The sheet of «Расчёт проекта» and of the other workspace windows is pale in both themes.
  ".order-workspace-modal-body:not(.hist-page)",
  ".rp-dirwin-body", ".rp-cashier-crumb:not(.current)", ".rp-kpwin-costs", ".install-travel", ".manager-room-tab", ".catalog-roll-widths label", ".rpe-measure",
  '.modal-content [style*="background:#EEF2F8" i]', '.modal-content [style*="background: #EEF2F8" i]',
];

/** Dark in both themes: their own rules paint them so. */
const ALWAYS_DARK = [
  ".rp-cashier-crumb.current",
  ".hist-num",
];

/** Owner, 2026-12-26: no dark screens in the light theme. These were dark in both themes (the working CRM paints them
 *  so); now they are dark in the dark theme only, and white with dark letters in the light one. */
const DARK_IN_EMERALD = [
  ".rates-hero", ".ops-hero",
  // Extra payments to installers: the panel, its window and the «Из чего сумма» list.
  ".installer-adjust", ".installer-adjust-modal", ".installer-pay-breakdown",
];
/** Dark in the dark theme only; in the light theme living-glass.ts paints them pale and the default dark ink holds. */
const DARK_ONLY_IN_EMERALD = [
  // «Контакты и каналы связи» (client passport editor): its body and fields.
  ".modal-content.workspace-modal:has(#client-contact-phone)",
  ".modal-content.workspace-modal:has(#client-contact-phone) :is(input, select, textarea)",
  // The sea photo headers: the night photo with light letters in the dark theme, the daylight photo under a white veil
  // with dark letters in the light theme (owner, 2026-12-26: no dark panels in the light theme).
  ".modal-content.workspace-modal:has(#client-contact-phone) > .flex:first-child",
  ".order-workspace-modal:has(.client-passport) .order-workspace-modal-head",
  ".card:has(> div > [data-client-projects]) > .flex:first-child", ".orders-command-head",
  // «Клиент и связь»: its sheet is the dark client-card sheet in the dark theme (living-glass.ts).
  ".order-workspace-modal:has(.client-passport) .order-workspace-modal-body",
];
/** Tailwind's own colours, for a dark tint of a pale utility box in the dark theme. */
const TINTS: Record<string, string> = {
  amber: "#f59e0b", blue: "#3b82f6", cyan: "#06b6d4", emerald: "#10b981", green: "#22c55e", indigo: "#6366f1", orange: "#f97316",
  purple: "#a855f7", red: "#ef4444", rose: "#f43f5e", teal: "#14b8a6", violet: "#8b5cf6", yellow: "#eab308", sky: "#0ea5e9",
};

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
${EMERALD} :where(${DARK_BOX_LIST.join(", ")})${NOT_DOCUMENT} {
  ${LIGHT_INK} ${ALIASES}
  background: #0f3d30 !important;
  border-color: #8fd0b4 !important;
}
${EMERALD} :where(.btn-ghost, .tag) { background: #145a4c !important; }
${EMERALD} :where(${NEWLY_DARK.join(", ")}) :where(b, strong, span, div, p, summary, h3, h4, button:not(.btn-primary, .btn-ghost, .rp-dirwin-step.done, .rp-dirwin-step.current))${NOT_DOCUMENT} { color: var(--ink) !important; }
${EMERALD} :where(${NEWLY_DARK.join(", ")}) :where(summary, small, [class*="-meta"], [class*="-kicker"], .rp-dirwin-empty, .install-travel-pay, .rp-kpwin-dir span)${NOT_DOCUMENT} { color: var(--ink-muted) !important; }
${EMERALD} :where(${NEWLY_DARK.join(", ")}) :where(.project-cashier-add-toggle, .install-row-go)${NOT_DOCUMENT} { color: var(--ink-info) !important; }
${EMERALD} :where(${NEWLY_DARK.join(", ")}) :where(.rp-kpwin-edit, .text-amber-800, .text-amber-700)${NOT_DOCUMENT} { color: var(--ink-warn) !important; }
/* A pale tinted box (bg-amber-50 and the like) keeps its hue in the dark theme, as a dark tint. */
${Object.entries(TINTS).map(([hue, colour]) => `${EMERALD} :where(.bg-${hue}-50, .bg-${hue}-100)${NOT_DOCUMENT} { ${LIGHT_INK} ${ALIASES} background: color-mix(in srgb, ${colour} 24%, #0b2f27) !important; border-color: color-mix(in srgb, ${colour} 55%, #8fd0b4) !important; }`).join("\n")}
${ANY} :where(${ALWAYS_DARK.join(", ")}) { ${LIGHT_INK} ${ALIASES} }
${EMERALD} :where(${DARK_IN_EMERALD.join(", ")}) { ${LIGHT_INK} ${ALIASES} }
${EMERALD} :where(${DARK_ONLY_IN_EMERALD.join(", ")}) { ${LIGHT_INK} ${ALIASES} }
/* The light theme: the same boxes are white, and the letters the working CRM forces light take the dark ink. */
${LIGHT} :where(${DARK_IN_EMERALD.join(", ")})${NOT_DOCUMENT} {
  ${DARK_INK} ${ALIASES}
  background: linear-gradient(135deg, #ffffff 0%, #eef7f3 100%) !important;
  border: 1px solid rgb(38 98 104 / .28) !important;
}
${LIGHT} :where(${DARK_IN_EMERALD.join(", ")}) :where(b, strong, span, div, label, h2, h3, p, .btn-ghost)${NOT_DOCUMENT} { color: var(--ink) !important; }
${LIGHT} :where(${DARK_IN_EMERALD.join(", ")}) :where(small, .installer-adjust-preview, .opacity-75, .opacity-80, .opacity-90, .rates-hero > span)${NOT_DOCUMENT} { color: var(--ink-muted) !important; }
${LIGHT} :where(${DARK_IN_EMERALD.join(", ")}) :where(.opacity-75, .opacity-80, .opacity-90)${NOT_DOCUMENT} { opacity: 1 !important; }
${LIGHT} :where(.installer-adjust-modal) :where(${FIELD})${NOT_DOCUMENT} {
  background: #ffffff !important;
  border-color: rgb(38 98 104 / .42) !important;
}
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
${EMERALD} :where(.card, .modal-content) :where(table, tbody, thead, tr, td, th):not([class*="bg-"]) { background: transparent !important; }

/* 2. Fields: a field is a box too. */
${LIGHT} :where(${FIELD})${NOT_DOCUMENT} { ${DARK_INK} ${ALIASES} }
${EMERALD} :where(${FIELD})${NOT_DOCUMENT} {
  ${LIGHT_INK} ${ALIASES}
  background-color: #0f3d30 !important;
  border-color: #8fd0b4 !important;
}
/* The claim window is white in the light theme, so its fields keep the dark letters of that theme.
   The document exception stays here too: it adds weight, without it the general rule above wins. */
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
  .hist-stat b, .rates-tile b, .rpe b, .project-command-hero b, .modal-content [style*="color:#0F2440" i],
  ${HUES(NEUTRAL, "950 900 800")})${NOT_DOCUMENT} { color: var(--ink) !important; }
${ANY} :where(label:not(.claim-file-btn, [class*="chip"], [class*="card"], [class*="option"]), th, .hist-muted, .hist-use, .hist-list-when, .rates-note, .qe-muted, .qe-kicker,
  .settings-hub-description, .rp-dirwin-hint, .rp-dirwin-sub, .rp-dirwin-step.locked, .project-feed-deposit-label, .project-service-meta,
  .project-feed-doc.muted, .project-feed-gate-cnt, .manager-room-tab-meta, .order-workspace-modal-kicker, .order-clean-progress-summary-step, .rpe small, .rpe h4,
  .rpe-field, .rpe-field > span, .project-command-meta, .project-command-fact span, .rp-kpwin-price small, .rp-kpwin-sizes small,
  .rp-dirwin-pick span, .rp-dirwin-who span, .hist-list-row small, small, .hist-stat span, .service-direction-card p, .settings-hub p, .project-command-hero span:not([class]),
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
