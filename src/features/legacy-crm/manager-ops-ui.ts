/**
 * «Менеджеры сейчас»: the same card language as the owner's installer board.
 * Dark theme: every info card is a solid deep-green plate, not see-through,
 * with a soft glow, a thin bright-green border, a white bold title and a
 * small light label with a coloured dot — the «Всё в порядке» card.
 */

const DARK = 'html[data-rp-crm-theme="emerald"]';
const LIGHT = 'html:not([data-rp-crm-theme="emerald"])';

export const MANAGER_OPS_CSS = `
#mops{display:block!important;max-width:1120px!important;margin:0 auto!important;padding:0 0 96px!important;font-family:"Wix Madefor Display",Manrope,system-ui,sans-serif!important;font-size:16px!important;line-height:1.35!important;font-variant-numeric:tabular-nums!important}
#mops *{box-sizing:border-box!important}
#mops h2,#mops h3{font-family:Unbounded,Montserrat,sans-serif!important;margin:0!important;line-height:1.25!important}
#mops .mops-grid{display:grid!important;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr))!important;gap:14px!important;align-items:start!important;margin:0 0 14px!important}
#mops .mops-card,#mops .mops-tile{display:block!important;position:relative!important;width:100%!important;border-radius:4px!important;padding:14px 14px 20px!important;margin:0!important;text-align:left!important}
#mops .mops-tile{cursor:pointer!important}
#mops .mops-k{display:flex!important;align-items:center!important;gap:7px!important;font-size:14px!important;font-weight:600!important}
#mops .mops-dot{display:inline-block!important;flex:0 0 9px!important;width:9px!important;height:9px!important;border-radius:50%!important}
#mops .mops-title{font-size:19px!important;font-weight:700!important;margin-top:6px!important}
#mops .mops-mid{font-size:clamp(19px,4vw,25px)!important;font-weight:700!important;margin-top:6px!important}
#mops .mops-sub{display:block!important;margin-top:6px!important;font-size:14px!important;font-weight:500!important}
#mops .mops-line{display:flex!important;align-items:center!important;gap:10px!important;width:100%!important;min-height:44px!important;padding:9px 0!important;background:transparent!important;border:0!important;font-size:16px!important}
#mops .mops-line+.mops-line{border-top:1px solid currentColor!important;border-top-color:color-mix(in srgb, currentColor 22%, transparent)!important}
#mops .mops-line span{flex:1 1 auto!important;min-width:0!important}
#mops .mops-line b{flex:0 0 auto!important;font-weight:700!important}
#mops .mops-units{display:flex!important;flex-wrap:wrap!important;gap:8px!important;margin:0 0 14px!important}
#mops .mops-step{display:flex!important;align-items:center!important;gap:10px!important;margin:0 0 8px!important}
#mops .mops-step .mops-gh{flex:0 0 48px!important;width:48px!important;padding:0!important;font-size:24px!important}
#mops .mops-step .mops-mid{flex:1 1 auto!important;text-align:center!important}
#mops .mops-chip,#mops .mops-gh{display:inline-flex!important;align-items:center!important;justify-content:center!important;min-height:44px!important;padding:10px 12px!important;border-radius:8px!important;font-size:15px!important;font-weight:700!important;cursor:pointer!important}
#mops .mops-field{display:block!important;font-size:14px!important;font-weight:700!important;margin:0 0 10px!important}
#mops .mops-field input{display:block!important;width:100%!important;min-height:46px!important;margin-top:6px!important;padding:10px 12px!important;border-radius:8px!important;font:700 16px Manrope,system-ui,sans-serif!important}
#mops .mops-bar{height:8px!important;border-radius:99px!important;margin-top:10px!important;background:#22c55e!important;box-shadow:0 0 7px 1px #22c55e!important}
#mops .mops-head{display:flex!important;align-items:center!important;gap:12px!important;margin:0 0 14px!important}
#mops a.mops-line{text-decoration:none!important}

${LIGHT} #mops .mops-card,${LIGHT} #mops .mops-tile{background:#ffffff!important;border:1px solid #d2e3da!important;color:#002e32!important;-webkit-text-fill-color:#002e32!important;box-shadow:0 1px 2px rgb(0 46 50 / .06)!important}
${LIGHT} #mops .mops-k,${LIGHT} #mops .mops-sub{color:#004d4f!important;-webkit-text-fill-color:#004d4f!important}
${LIGHT} #mops .mops-title,${LIGHT} #mops .mops-mid,${LIGHT} #mops .mops-line,${LIGHT} #mops .mops-line b{color:#002e32!important;-webkit-text-fill-color:#002e32!important}
${LIGHT} #mops .mops-chip,${LIGHT} #mops .mops-gh{background:#ffffff!important;border:1px solid #3f4f4b!important;color:#002e32!important;-webkit-text-fill-color:#002e32!important}
${LIGHT} #mops .mops-chip[aria-pressed="true"]{background:#004d4f!important;border-color:#004d4f!important;color:#f7f8f9!important;-webkit-text-fill-color:#f7f8f9!important}
${LIGHT} #mops .mops-field,${LIGHT} #mops .mops-field input{color:#002e32!important;-webkit-text-fill-color:#002e32!important}
${LIGHT} #mops .mops-field input{background:#ffffff!important;border:1px solid #3f4f4b!important}

${DARK} #mops .mops-card,${DARK} #mops .mops-tile{
  background:#0b3a30!important;
  background-image:none!important;
  border:1px solid #3dff8a!important;
  color:#f4fff9!important;
  -webkit-text-fill-color:#f4fff9!important;
  box-shadow:0 0 16px 1px rgb(61 255 138 / .28), 0 0 2px rgb(61 255 138 / .55)!important;
  opacity:1!important;
}
${DARK} #mops .mops-k,${DARK} #mops .mops-sub{color:#d7ffe9!important;-webkit-text-fill-color:#d7ffe9!important}
${DARK} #mops .mops-title,${DARK} #mops .mops-mid,${DARK} #mops .mops-line,${DARK} #mops .mops-line b{color:#ffffff!important;-webkit-text-fill-color:#ffffff!important;font-weight:700!important}
${DARK} #mops .mops-chip,${DARK} #mops .mops-gh{background:#0b3a30!important;border:1px solid #3dff8a!important;color:#ffffff!important;-webkit-text-fill-color:#ffffff!important}
${DARK} #mops .mops-chip[aria-pressed="true"]{background:#0f5a44!important}
${DARK} #mops .mops-field,${DARK} #mops .mops-field input{color:#ffffff!important;-webkit-text-fill-color:#ffffff!important}
${DARK} #mops .mops-field input{background:#0b3a30!important;border:1px solid #d5efe4!important}

#mops .mops-dot.mops-ok{background:#22c55e!important}
#mops .mops-dot.mops-work{background:#22d3ee!important}
#mops .mops-dot.mops-off{background:#f472b6!important}
#mops .mops-dot.mops-warn{background:#fb923c!important}
#mops .mops-dot.mops-money{background:#5dffc3!important}
#mops .mops-dot.mops-lead{background:#1f4bff!important}
#mops .mops-tile::after{content:""!important;position:absolute!important;left:8px!important;right:8px!important;bottom:6px!important;height:4px!important;border-radius:2px!important;background:#22c55e!important}
#mops .mops-tile.mops-warn::after{background:#fb923c!important}
#mops .mops-tile.mops-off::after{background:#f472b6!important}
`;

export const MANAGER_OPS_HTML = `<style id="rolanpro-manager-ops">${MANAGER_OPS_CSS}</style>`;
