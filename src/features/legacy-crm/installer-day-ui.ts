/**
 * How the installer's cabinet looks (private/legacy/installer-day.js): the neon tiles of the working CRM,
 * the same colours as the shared calendar (film green, driving cyan, other work violet, rest pink).
 * Every mixed colour is counted here, so text is always dark on light or light on dark in both themes.
 */
export const DAY_COLOURS = {
  film: "#22c55e", drive: "#22d3ee", other: "#c084fc", rest: "#f472b6", meal: "#94a3b8",
  warn: "#fb923c", bad: "#ef4444", money: "#5dffc3", hours: "#818cf8", rating: "#e2fff3",
} as const;

const THEMES = {
  dark: { ink: "#f4fff9", muted: "#b7e6d6", value: "#8fd0b4", base: "#082024", card: "#08282c", cardImage: "linear-gradient(165deg,#103f3a,#051d21)", line: "#5f9484", separator: "#2f5b52", control: "#0d3a32", button: "#0b6b4e", buttonText: "#ffffff", buttonLine: "#d7ffec", track: "#1d443e", on: "#0f5a44", lift: 1 },
  light: { ink: "#002e32", muted: "#004d4f", value: "#004d4f", base: "#ffffff", card: "#ffffff", cardImage: "none", line: "#b9d3c7", separator: "#d2e3da", control: "#ffffff", button: "#004d4f", buttonText: "#f7f8f9", buttonLine: "#004d4f", track: "#dfe9e4", on: "#e3f2ea", lift: 0.7 },
} as const;

/** `share` of the colour over the base, as one solid colour. */
export function mix(colour: string, base: string, share: number) {
  const parts = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  const over = parts(base);
  return `#${parts(colour).map((value, index) => Math.round(value * share + over[index] * (1 - share)).toString(16).padStart(2, "0")).join("")}`;
}

export function installerDayTileColours(theme: keyof typeof THEMES, tone: keyof typeof DAY_COLOURS) {
  const { base, card, lift, ink } = THEMES[theme];
  const soft = tone === "money" || tone === "rating" ? 0.62 : 1;
  const colour = DAY_COLOURS[tone];
  return { ink, back: mix(colour, base, 0.2 * soft * lift), from: mix(colour, base, 0.34 * soft * lift), to: mix(colour, base, 0.1 * lift), edge: mix(colour, base, 0.85), quiet: mix(colour, card, 0.6) };
}

function themeCss(theme: keyof typeof THEMES) {
  const scope = `html${theme === "dark" ? '[data-rp-crm-theme="emerald"]' : ':not([data-rp-crm-theme="emerald"])'} #iday`;
  const c = THEMES[theme];
  const text = (colour: string) => `color:${colour}!important;-webkit-text-fill-color:${colour}!important`;
  return [
    // The CRM's period bar brings its own colours, so the words inside it are left to it.
    `${scope}.iday,${scope} :is(h1,h2,h3,b,span,div,label,li,summary,button,a):not(.rp-period *){${text(c.ink)}}`,
    `${scope} :is(small,.iday-muted,.iday-muted *,li){${text(c.muted)}}`,
    `${scope} .iday-line>b{${text(c.value)}}`,
    `${scope} .iday-card{background:${c.card} ${c.cardImage}!important;border:1px solid ${c.line}!important}`,
    // The status pill keeps its own ink. The day stylesheet otherwise paints every span with the card ink.
    `${scope} .field-task-status.is-accepted,${scope} .field-task-status.is-done{background:#d5f0df!important;border-color:#2f8f5b!important;${text("#0f5a34")}}`,
    `${scope} .field-task-status.is-waiting{background:#fff1cc!important;border-color:#d29a1f!important;${text("#6b4300")}}`,
    `${scope} .iday-visit-card{background:${c.card} ${c.cardImage}!important;border:1px solid ${c.line}!important}`,
    // Words that stand on the photo, not on a card, get a plate of their own.
    `${scope} :is(.iday-head h2,.iday-title,.iday-over){background:${c.card}!important;border:1px solid ${c.line}!important}`,
    `${scope} .iday-line+.iday-line{border-top:1px solid ${c.separator}!important}`,
    `${scope} :is(.iday-gh,input:not([type=checkbox]),textarea){background:${c.control}!important;border:1px solid ${c.line}!important;${text(c.ink)}}`,
    `${scope} .iday-ask input{background:${c.control}!important;background-color:${c.control}!important;${text(c.ink)}}`,
    `html${theme === "dark" ? '[data-rp-crm-theme="emerald"]' : ':not([data-rp-crm-theme="emerald"])'} .iday :is(input,textarea)::placeholder{${text(c.muted)};opacity:1!important}`,
    `${scope} .iday-gh.iday-on{background:${c.on}!important;border-color:${DAY_COLOURS.film}!important}`,
    `${scope} .iday-gh.iday-alarm{border-color:${DAY_COLOURS.bad}!important}`,
    `${scope} :is(.iday-btn,.iday-btn small){background:${c.button}!important;${text(c.buttonText)}}`,
    `${scope} .iday-btn{border:2px solid ${c.buttonLine}!important}`,
    `${scope} :is(.iday-ring-track){stroke:${c.track}!important}`,
    `${scope} .iday-bar{background:${c.track}!important}`,
    `${scope} .iday-say{background:${c.control}!important;border:1px solid ${c.line}!important}`,
    `${scope} .iday-say.iday-mine{background:${c.on}!important}`,
    ...(Object.keys(DAY_COLOURS) as (keyof typeof DAY_COLOURS)[]).flatMap((tone) => {
      const tile = installerDayTileColours(theme, tone);
      return [
        `${scope} .iday-tile.iday-${tone}{background:${tile.back} linear-gradient(145deg,${tile.from},${tile.to} 85%)!important;border:1px solid ${tile.edge}!important}`,
        `${scope} .iday-tile.iday-${tone}.iday-unlit{background:${c.card} ${c.cardImage}!important;border-color:${tile.quiet}!important}`,
        `${scope} .iday-tile.iday-${tone} small{${text(c.ink)}}`,
      ];
    }),
  ].join("\n");
}

/**
 * The other sections of the cabinet (works, tasks, analytics, profile, the project card) keep the look of the working CRM
 * the owner's sections have, in both themes. Only their layout is the installer's own; the dark layer that used to repaint
 * them (installer-cabinet.ts) is gone (Owner, 2026-12-28: one cabinet, nothing laid on top).
 */
const SHELL = "#app > .app-shell:is(.role-installer, .role-measurer)";
export const INSTALLER_LAYOUT_CSS = `
${SHELL} .app-content{max-width:100%;overflow-x:hidden}
${SHELL} .installer-pay-breakdown{margin-top:8px}
${SHELL} .installer-window-check{display:flex;align-items:center;gap:10px;min-height:52px;margin-top:8px;padding:10px 12px;border:1px solid currentColor;border-radius:4px}
${SHELL} .installer-window-check input{width:22px;height:22px}
${SHELL} .installer-doc-actions{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;margin-top:10px}
${SHELL} .installer-doc-actions>*{min-height:44px;white-space:normal}
@media (max-width:767px){${SHELL} :is(input:not([type=checkbox]):not([type=radio]),select,textarea){font-size:16px;min-height:44px;max-width:100%}}
`;

/** The CRM's looks are counted with an id, so these rules weigh more. */
const HEAVY = "#iday:not(#_#_#_)";

export const INSTALLER_DAY_CSS = `
#iday{display:block!important;max-width:560px!important;margin:0 auto!important;padding:0 0 24px!important;font-family:"Wix Madefor Display",system-ui,sans-serif!important;font-size:16px!important;line-height:1.35!important;font-variant-numeric:tabular-nums!important}
#iday *{box-sizing:border-box!important;letter-spacing:0!important;text-transform:none!important}
#iday :is(h1,h2,h3){font-family:Unbounded,sans-serif!important;width:auto!important;margin:0!important;padding:0!important;background:transparent!important;border:0!important;box-shadow:none!important;text-shadow:none!important;line-height:1.25!important;overflow-wrap:anywhere!important}
#iday h1{font-size:26px!important;font-weight:500!important}
#iday h2{font-size:19px!important;font-weight:500!important}
#iday h3{font-size:15px!important;font-weight:500!important;margin:0 0 8px!important}
#iday small{display:block!important;font-size:13px!important;font-weight:500!important;line-height:1.35!important}
#iday button:not(.rp-period *){font-family:inherit!important;cursor:pointer!important;text-align:left!important;min-height:0!important;box-shadow:none!important}
#iday button:disabled:not(.rp-period *){opacity:1!important;cursor:default!important}
#iday :is(button,a,input,textarea,summary):focus-visible{outline:3px solid ${DAY_COLOURS.drive}!important;outline-offset:2px!important}
#iday .iday-card{display:block!important;width:100%!important;border-radius:4px!important;padding:14px!important;margin:0 0 14px!important;box-shadow:none!important;font-size:16px!important}
#iday .iday-tile{display:block!important;position:relative!important;width:100%!important;border-radius:4px!important;padding:14px 14px 20px!important;margin:0 0 14px!important;font-size:16px!important}
#iday .iday-tile>*+*{margin-top:6px!important}
#iday .iday-tile::after{content:""!important;position:absolute!important;left:8px!important;right:8px!important;bottom:6px!important;height:4px!important;border-radius:2px!important}
#iday .iday-tile.iday-small{padding:12px 4px 18px!important;text-align:center!important;font-size:14px!important;font-weight:600!important}
#iday .iday-k{font-size:14px!important;font-weight:600!important}
#iday :is(.iday-head h2,.iday-title,.iday-over){width:fit-content!important;max-width:100%!important;padding:8px 12px!important;border-radius:4px!important}
#iday .iday-over{margin:0 0 8px!important}
#iday :is(.iday-big,.iday-mid,.iday-num){font-family:Unbounded,sans-serif!important;font-weight:500!important;line-height:1.15!important}
#iday .iday-big{font-size:clamp(30px,10vw,42px)!important}
#iday .iday-mid{font-size:clamp(19px,6.2vw,25px)!important}
#iday .iday-num{display:block!important;font-size:18px!important}
#iday .iday-row{display:flex!important;gap:10px!important;margin:0 0 14px!important}
#iday .iday-row>*{flex:1 1 0!important;min-width:0!important;margin:0!important}
#iday .iday-tight{margin-bottom:10px!important}
#iday .iday-gh{display:flex!important;align-items:center!important;justify-content:center!important;gap:6px!important;width:100%!important;min-height:48px!important;border-radius:6px!important;padding:12px 6px!important;font-size:15px!important;font-weight:600!important;text-align:center!important;text-decoration:none!important}
#iday>.iday-gh{margin:0 0 14px!important}
#iday .iday-tile .iday-gh{margin-top:10px!important}
#iday .iday-btn{display:block!important;width:100%!important;border-radius:6px!important;padding:16px 8px!important;font-size:18px!important;font-weight:700!important;line-height:1.25!important;text-align:center!important}
#iday .iday-btn small{font-size:14px!important;margin-top:3px!important}
#iday .iday-foot{position:sticky!important;bottom:4px!important;z-index:5!important;margin:4px 0 14px!important}
#iday .iday-link{display:inline-block!important;background:transparent!important;border:0!important;padding:10px 0 4px!important;font-size:15px!important;font-weight:600!important;text-decoration:underline!important}
#iday .iday-line{display:flex!important;align-items:center!important;gap:10px!important;width:100%!important;min-height:44px!important;padding:9px 0!important;margin:0!important;background:transparent!important;border:0;border-radius:0!important;font-size:16px!important}
#iday .iday-line-main{flex:1 1 auto!important;min-width:0!important;overflow-wrap:anywhere!important}
#iday .iday-line>b{flex:0 0 auto!important;max-width:46%!important;text-align:right!important;font-weight:700!important}
#iday .iday-at{display:inline-block!important;min-width:46px!important}
#iday .iday-line input[type=checkbox]{appearance:auto!important;flex:0 0 26px!important;width:26px!important;height:26px!important;margin:0!important;accent-color:${DAY_COLOURS.film}!important}
#iday .iday-dot{display:inline-block!important;flex:0 0 9px!important;width:9px!important;height:9px!important;border-radius:50%!important;margin-right:7px!important;vertical-align:1px!important}
#iday .iday-line>.iday-dot{margin-right:0!important}
#iday .iday-side{display:flex!important;align-items:center!important;gap:14px!important;width:100%!important;font-size:16px!important}
#iday .iday-card>.iday-side{background:transparent!important;border:0!important;padding:0!important}
#iday .iday-side>span:last-child{min-width:0!important}
#iday .iday-ring{position:relative!important;flex:0 0 64px!important;width:64px!important;height:64px!important;display:grid!important;place-items:center!important}
#iday .iday-ring svg{position:absolute!important;inset:0!important;width:64px!important;height:64px!important;transform:rotate(-90deg)!important}
#iday .iday-ring rect{fill:none!important;stroke-width:5!important}
#iday .iday-ring>span{position:relative!important;font-size:14px!important;font-weight:700!important}
#iday .iday-chips{display:flex!important;flex-wrap:wrap!important;gap:6px 14px!important;margin-top:12px!important;font-size:14px!important}
#iday .iday-bar{display:flex!important;gap:2px!important;height:8px!important;margin:12px 0!important;border-radius:4px!important;overflow:hidden!important}
#iday .iday-bars{display:flex!important;align-items:flex-end!important;gap:8px!important;height:112px!important}
#iday .iday-bars>div{flex:1 1 0!important;min-width:0!important;text-align:center!important}
#iday .iday-bars>div>span{display:flex!important;flex-direction:column!important;gap:2px!important}
#iday .iday-bars i{display:block!important;border-radius:2px!important}
#iday .iday-bars small{margin-top:4px!important;font-size:12px!important;white-space:nowrap!important}
#iday .iday-head{display:flex!important;align-items:center!important;gap:12px!important;margin:0 0 14px!important}
#iday .iday-back{flex:0 0 48px!important;width:48px!important;font-size:24px!important;padding:0!important}
#iday .iday-field{display:block!important;font-size:14px!important;font-weight:600!important;margin-top:10px!important}
#iday :is(input:not([type=checkbox]),textarea){display:block!important;width:100%!important;min-height:48px!important;margin-top:6px!important;padding:10px 12px!important;border-radius:6px!important;font:500 16px "Wix Madefor Display",system-ui,sans-serif!important}
#iday .iday-lesson summary{cursor:pointer!important;min-height:44px!important;font-size:16px!important}
#iday .iday-lesson summary>span{display:inline-block!important;max-width:calc(100% - 24px)!important;vertical-align:top!important}
#iday .iday-lesson ul{margin:10px 0!important;padding-left:20px!important;list-style:disc!important}
#iday .iday-lesson li{margin:0 0 8px!important;font-size:15px!important}
#iday .iday-lesson .iday-gh{margin-top:10px!important}
#iday .iday-gena{flex:0 0 64px!important;width:64px!important;height:64px!important;object-fit:contain!important;border-radius:4px!important}
#iday .iday-chat{display:flex!important;flex-direction:column!important;gap:10px!important;margin:0 0 14px!important}
#iday .iday-say{align-self:flex-start!important;max-width:88%!important;padding:10px 12px!important;border-radius:6px!important;overflow-wrap:anywhere!important}
#iday .iday-mine{align-self:flex-end!important}
#iday .iday-start .iday-gh{margin:0 0 10px!important}
#iday .iday-ask{display:flex!important;flex-direction:column!important;gap:10px!important}
#iday.iday-wide{max-width:1120px!important}
#iday .iday-title{margin:6px 0 12px!important}
#iday .iday-grid{display:grid!important;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr))!important;gap:0 14px!important;align-items:start!important}
#iday .iday-line>.iday-at,#iday b.iday-at{font-weight:700!important}
#iday .iday-date{margin:12px 0 2px!important;font-weight:700!important}
#iday label.iday-line{cursor:pointer!important}
#iday label.iday-line>input{width:26px!important;height:26px!important;flex:none!important;accent-color:#22c55e!important}
@media (min-width:901px){#iday .iday-foot{bottom:16px!important}}
${(Object.entries(DAY_COLOURS)).map(([tone, colour]) => `#iday :is(.iday-dot,.iday-bar i,.iday-bars i).iday-${tone},#iday .iday-tile.iday-${tone}::after{background:${colour}!important}
#iday .iday-tile.iday-${tone}.iday-unlit::after{background:transparent!important}
#iday .iday-ring.iday-${tone} .iday-ring-fill{stroke:${colour}!important}`).join("\n")}
${themeCss("light")}
${themeCss("dark")}
.app-shell.role-installer .app-content:not(#_#_#_):has(#iday){padding-bottom:16px!important}
`.replaceAll("#iday", HEAVY) + INSTALLER_LAYOUT_CSS;

export const INSTALLER_DAY_HTML = `<style id="rolanpro-installer-day">${INSTALLER_DAY_CSS}</style>`;
