/**
 * Dark-theme information card. Owner, 2026-12-27: the «Всё в порядке» tile on
 * /crm/section/installerOps is the standard. Solid deep-green surface, bright
 * 1px rim, soft glow, white title, light label. Warnings and errors keep the
 * same structure in amber and red. Light theme is unchanged.
 *
 * installerOps itself stays the reference: #iday tiles are not restyled here.
 */
import { LIGHT_BOXES } from "../legacy-crm/living-glass";

export const DARK_INFO_BASE = "#082024";

export const DARK_INFO_TONES = {
  ok: "#22c55e",
  warn: "#fb923c",
  bad: "#ef4444",
} as const;

export type DarkInfoTone = keyof typeof DARK_INFO_TONES;

export const DARK_INFO_INK = {
  title: "#f4fff9",
  label: "#b7e6d6",
} as const;

/** `share` of the colour over the base, as one solid colour. Same mix as the installerOps tile. */
export function mixDarkInfo(colour: string, base: string, share: number) {
  const parts = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  const over = parts(base);
  return `#${parts(colour).map((value, index) => Math.round(value * share + over[index] * (1 - share)).toString(16).padStart(2, "0")).join("")}`;
}

export function darkInfoSurface(tone: DarkInfoTone) {
  const colour = DARK_INFO_TONES[tone];
  const base = DARK_INFO_BASE;
  return {
    colour,
    back: mixDarkInfo(colour, base, 0.2),
    from: mixDarkInfo(colour, base, 0.34),
    to: mixDarkInfo(colour, base, 0.1),
    edge: mixDarkInfo(colour, base, 0.85),
    glow: colour,
  };
}

const OFFICE = 'html[data-rp-crm-theme="emerald"]';

function toneBlock(scope: string, selector: string, tone: DarkInfoTone) {
  const s = darkInfoSurface(tone);
  return `${scope} ${selector}{
  --rp-info-tone:${s.colour};
  --rp-info-back:${s.back};
  --rp-info-from:${s.from};
  --rp-info-to:${s.to};
  --rp-info-edge:${s.edge};
  background-color:${s.back}!important;
  background-image:linear-gradient(145deg,${s.from},${s.to} 85%)!important;
  border:1px solid ${s.edge}!important;
  color:${DARK_INFO_INK.title}!important;
  box-shadow:0 0 16px color-mix(in srgb, ${s.colour} 38%, transparent), 0 10px 22px rgb(0 20 12 / .32)!important;
  backdrop-filter:none!important;
  -webkit-backdrop-filter:none!important;
}`;
}

const SHELL_CARD = `:is(
  [data-slot="card"],
  .rp-crm-surface,
  .rp-info-card,
  .crm-m-card,
  .crm-m-tile,
  .crm-overview-panel,
  .crm-priority-card,
  .crm-owner-tile,
  .crm-cal-day,
  article.bg-card,
  li.bg-card,
  a.bg-card.block,
  div.bg-card.rounded-lg,
  div.bg-card.rounded-xl,
  div.bg-card.overflow-x-auto,
  p.border-dashed,
  [data-client-card]
):not(.crm-cal-event):not(.crm-wk-card):not(.rp-kanban-card):not(.rp-kanban-col):not(.crm-source-stage):not(.crm-overview-stage):not(input):not(button):not(select):not(textarea):not([data-project-tags-editor])`;

const SHELL_SCOPE = `${OFFICE} .rp-crm:not([data-rp-crm-look="installer"]):not([data-rp-crm-look="measurer"])`;

/** /crm shell: dark theme only. Lives in @layer utilities so it beats Tailwind's important bg-card and shadow-sm. */
export const DARK_INFO_CARD_SHELL_CSS = `
@layer utilities {
${SHELL_SCOPE}{
  --rp-info-title:${DARK_INFO_INK.title};
  --rp-info-label:${DARK_INFO_INK.label};
  --rp-info-ok:${DARK_INFO_TONES.ok};
  --rp-info-warn:${DARK_INFO_TONES.warn};
  --rp-info-bad:${DARK_INFO_TONES.bad};
}
${toneBlock(SHELL_SCOPE, SHELL_CARD, "ok")}
${toneBlock(SHELL_SCOPE, `${SHELL_CARD}:is(.is-warn, [data-tone="warn"], [class*="border-warning"])`, "warn")}
${toneBlock(SHELL_SCOPE, `${SHELL_CARD}:is(.is-bad, [data-tone="bad"], [class*="border-destructive"])`, "bad")}
${SHELL_SCOPE} ${SHELL_CARD}{
  position:relative;
}
${SHELL_SCOPE} ${SHELL_CARD}::after{
  content:"";
  position:absolute;
  left:8px;
  right:8px;
  bottom:6px;
  height:4px;
  border-radius:2px;
  background:var(--rp-info-tone, ${DARK_INFO_TONES.ok});
  pointer-events:none;
}
${SHELL_SCOPE} ${SHELL_CARD}.is-plain::after{
  content:none;
}
${SHELL_SCOPE} ${SHELL_CARD} :is(h2, h3, .crm-m-head h2, .rp-info-title){
  color:${DARK_INFO_INK.title}!important;
  -webkit-text-fill-color:${DARK_INFO_INK.title}!important;
  font-weight:700;
}
${SHELL_SCOPE} ${SHELL_CARD} :is(.text-muted-foreground, .crm-m-note, .crm-m-tile-title, .rp-info-label, small){
  color:${DARK_INFO_INK.label}!important;
  -webkit-text-fill-color:${DARK_INFO_INK.label}!important;
}
${SHELL_SCOPE} .rp-info-label{display:flex;align-items:center;gap:7px;font-size:14px;font-weight:600;color:${DARK_INFO_INK.label}}
${SHELL_SCOPE} .rp-info-dot{display:inline-block;width:9px;height:9px;border-radius:50%;background:var(--rp-info-tone, ${DARK_INFO_TONES.ok});flex:0 0 9px}
${SHELL_SCOPE} .rp-info-title{margin:0;font-size:1.25rem;font-weight:700;line-height:1.25;color:${DARK_INFO_INK.title}}
${SHELL_SCOPE} ${SHELL_CARD}[data-today],
${SHELL_SCOPE} ${SHELL_CARD}.ring-2{
  box-shadow:inset 0 0 0 2px ${DARK_INFO_INK.title}, 0 0 16px color-mix(in srgb, ${DARK_INFO_TONES.ok} 38%, transparent), 0 10px 22px rgb(0 20 12 / .32)!important;
}
}
`;

const LIGHT_BOX_NOT = LIGHT_BOXES.map((name) => `:not(.${name})`).join("");
const LEGACY_CARD = `:is(.card, .pulse-metric, .orders-kpi-card, .pw-panel, .pw-funnel, .orders-command-panel, .pulse-revenue, .project-command-card, .project-command-hero, .erp-intake-card, .kanban-column, .calendar-month-workspace, .dispatch-workspace):not(.rp-kpwin):not(.rp-kpwin *):not(#iday):not(#iday *):not(.iday-tile):not(.iday-card)${LIGHT_BOX_NOT}`;

/** `:not(#_#_)` matches the ink layer, which otherwise stays the last word on card fill. */
const LEGACY_SCOPE = `${OFFICE}:not(#_#_) body .app-shell:is(.role-owner, .role-manager)`;

/** Working CRM inside /crm and /legacy-crm. Office roles only. */
export const DARK_INFO_CARD_LEGACY_CSS = `
${toneBlock(LEGACY_SCOPE, LEGACY_CARD, "ok")}
${toneBlock(LEGACY_SCOPE, `${LEGACY_CARD}:is(.border-amber-500, .border-amber-300, .border-amber-200, [class*="border-amber"], [class*="border-warning"])`, "warn")}
${toneBlock(LEGACY_SCOPE, `${LEGACY_CARD}:is(.border-red-500, .border-red-200, [class*="border-red"], [class*="border-destructive"])`, "bad")}
${LEGACY_SCOPE} ${LEGACY_CARD}{
  position:relative;
}
${LEGACY_SCOPE} ${LEGACY_CARD}::after{
  content:"";
  position:absolute;
  left:8px;
  right:8px;
  bottom:6px;
  height:4px;
  border-radius:2px;
  background:var(--rp-info-tone, ${DARK_INFO_TONES.ok});
  pointer-events:none;
}
`;

export const DARK_INFO_CARD_LEGACY_HTML = `<style id="rolanpro-dark-info-card">${DARK_INFO_CARD_LEGACY_CSS}</style>`;
