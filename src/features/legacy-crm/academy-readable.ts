/**
 * Readable Academy for the field roles. Owner, 2026-12-25: «опять тёмный текст на тёмном». The ink layer (ink.ts)
 * covers the office inside /crm; an installer, a measurer and a CRM opened by itself are outside it, and there the
 * Academy had dark letters on dark green and white ones on white. Same rule as in ink.ts, "the box decides": this
 * sheet gives every box of the Academy its ground and every text the ink of that ground. Owner, 2026-12-26: no dark
 * screens in the light theme, so there every role's Academy is light, the installer's and the page header included.
 * Colours are those of the ink layer and of the cabinet.
 */
const WEIGHT = "html:not(#_#_#_#_#_)";
/** Everything the ink layer does not cover. */
const PAGE = `${WEIGHT}:is(:not([data-rp-embed="1"]), :has(.app-shell:is(.role-installer, .role-measurer))) .academy-ui`;
/** Dark ground: the dark theme only. */
const DARK = `${WEIGHT}:is([data-rp-crm-theme="emerald"]:not([data-rp-embed="1"]), [data-rp-crm-theme="emerald"]:has(.app-shell:is(.role-installer, .role-measurer))) .academy-ui`;
/** The light theme for every role, the office inside /crm too. */
const LIGHT = `${WEIGHT}:not([data-rp-crm-theme="emerald"]) .academy-ui`;
const hue = (names: string) => names.split(" ").flatMap((name) => [600, 700, 800, 900].map((shade) => `.text-${name}-${shade}`)).join(", ");

export const ACADEMY_READABLE_CSS = `
${PAGE} {
  --ac-box: #ffffff; --ac-inner: #eef7f2; --ac-line: #9fc9b6; --ac-control: #ffffff;
  --ac-on: #0b6b4e; --ac-on-ink: #f7fffb;
  --ac-ink: #10312b; --ac-muted: #35544e; --ac-info: #1d4e7e; --ac-ok: #17583f; --ac-warn: #74400a; --ac-danger: #8f2027;
}
${DARK} {
  --ac-box: #0f3d30; --ac-inner: #145a4c; --ac-line: #8fd0b4; --ac-control: #145a4c;
  --ac-on: #8fd0b4; --ac-on-ink: #06231d;
  --ac-ink: #f7fffb; --ac-muted: #d7f3e8; --ac-info: #acd9ff; --ac-ok: #9ff0c6; --ac-warn: #ffdc9f; --ac-danger: #ffc2c6;
}
/* The page header and the empty video frame: their own dark ground in the dark theme, a light card in the light one. */
${LIGHT} .ops-hero { background: #ffffff !important; border: 1px solid #9fc9b6 !important; }
${LIGHT} :is(.ops-video-box, .ops-hero [class~="bg-white/10"]) { background: #eef7f2 !important; border: 1px solid #9fc9b6 !important; }
${LIGHT} :is(.ops-hero, .ops-hero *, .ops-video-box, .ops-video-box *) { color: #10312b !important; -webkit-text-fill-color: currentcolor !important; }

/* The boxes. */
${PAGE}.modal-content,
${PAGE} :is(.card, .ops-card, .ops-stage-card, .ops-lane) {
  background: var(--ac-box) !important;
  border-color: var(--ac-line) !important;
}
${PAGE} :is(.card, .ops-card) :is(.ops-stage-card, .ops-lane, [class*="bg-"][class*="-50"]:not(.ops-chip), .bg-slate-100),
${PAGE} :is([class*="bg-"][class*="-50"]:not(.ops-chip), .bg-slate-100, .ops-exam-result) {
  background: var(--ac-inner) !important;
  border-color: var(--ac-line) !important;
}
${PAGE} :is(.ops-chip, .ops-tab, .tag, .btn-ghost, input:not([type="radio"], [type="checkbox"])) {
  background: var(--ac-control) !important;
  border: 1px solid var(--ac-line) !important;
}

/* On a phone a table turns into cards, and that layer paints them white. */
${PAGE} table tbody > tr { background: transparent !important; border-color: var(--ac-line) !important; }
${PAGE} table[data-rolanpro-mobile-generic="1"] tbody > tr { background: var(--ac-inner) !important; }
${PAGE} td[data-mobile-label]::before { color: var(--ac-muted) !important; -webkit-text-fill-color: currentcolor !important; }

/* The letters take the ink of the box. */
${PAGE} :not(.btn-primary, .btn-primary *) {
  color: var(--ac-ink) !important;
  -webkit-text-fill-color: currentcolor !important;
}
${PAGE} :is(label, .text-slate-400, .text-slate-500, .text-slate-600):not(label:has(input)) { color: var(--ac-muted) !important; }
${PAGE} :is(${hue("blue indigo sky")}) { color: var(--ac-info) !important; }
${PAGE} :is(${hue("emerald green teal")}) { color: var(--ac-ok) !important; }
${PAGE} :is(${hue("amber orange yellow")}) { color: var(--ac-warn) !important; }
${PAGE} :is(${hue("red rose")}) { color: var(--ac-danger) !important; }
${PAGE} input::placeholder { color: var(--ac-muted) !important; -webkit-text-fill-color: var(--ac-muted) !important; opacity: 1 !important; }
${PAGE} :is(.ops-chip, .ops-tab).active {
  --ac-ink: var(--ac-on-ink);
  background: var(--ac-on) !important;
  border-color: var(--ac-on) !important;
}
/* The header stands on its own ground: no plate under its title, and its three figures stay in one row on a phone. */
${PAGE} .ops-hero h2 { background: none !important; padding: 0 !important; border: 0 !important; box-shadow: none !important; }
${WEIGHT} .academy-ui .ops-hero .grid { grid-template-columns: repeat(3, minmax(0, 1fr)) !important; }
${WEIGHT} .academy-ui .ops-card input:not([type="radio"], [type="checkbox"]) { padding-inline: 12px !important; }
${PAGE} .ops-hero .opacity-75, ${PAGE} .ops-hero .opacity-80, ${PAGE} .ops-hero .opacity-90 { opacity: 1 !important; }
`;

export const ACADEMY_READABLE_HTML = `<style id="rolanpro-academy-readable" media="screen">${ACADEMY_READABLE_CSS}</style>`;
