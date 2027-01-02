/**
 * The look of the one period bar of the CRM (Owner, 2026-12-26: «должен быть стандарт день неделя месяц год все,
 * через стрелки, и такая логика на всех уровнях кроме воронки»): a caption with the date it counts by, the arrows
 * around the current range, and one row of units.
 *
 * The same text goes into the new screens (app/crm/layout.tsx) and the working CRM (app/legacy-crm/route.ts), so the
 * two cannot drift apart. The colours are the ones of the CRM's buttons in each theme.
 *
 * The working CRM's theme layers paint every button and span through #app with !important. The :not(#…) pairs match
 * everything and only lift the weight of these rules above those layers.
 */
const LIFT = ":not(#rp-pb-a):not(#rp-pb-b):not(#rp-pb-c)";
const BAR = `html body .rp-period${LIFT}`;
const TILES = `html body .rp-status-tiles${LIFT}`;
const DARK = `html[data-rp-crm-theme="emerald"] body`;

export const PERIOD_BAR_CSS = `
${BAR}, ${TILES} {
  --rpb-ink: #12302a;
  --rpb-soft: #35564c;
  --rpb-line: #a9c5bb;
  --rpb-track: #d7e8e0;
  --rpb-face: #f4faf7;
  --rpb-on: #2d684e;
  --rpb-on-ink: #ffffff;
}
${DARK} .rp-period${LIFT}, ${DARK} .rp-status-tiles${LIFT} {
  --rpb-ink: #e7f6ef;
  --rpb-soft: #c4e4d7;
  --rpb-line: #3f7566;
  --rpb-track: #06231f;
  --rpb-face: #0c322b;
  --rpb-on: #8fd0b4;
  --rpb-on-ink: #0c362f;
}
/* Project and calendar skin paints its buttons inside the utilities layer.
   Put the shared control in that same layer, not in a competing unlayered rule. */
@layer utilities.utilities {
${BAR} {
  display: flex !important;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  width: 100%;
  min-width: 0;
  /* The room under the bar is its own: the sections put cards, tiles or tables right below it. */
  margin: 0 0 12px;
  padding: 0;
  border: 0 !important;
  background: none !important;
  box-shadow: none !important;
}
${BAR} .rp-period-label {
  margin: 0 !important;
  font-size: 12px !important;
  font-weight: 600 !important;
  line-height: 1.3 !important;
  color: var(--rpb-soft) !important;
  -webkit-text-fill-color: var(--rpb-soft) !important;
  /* Its own ground: on the desktop the dark theme shows a photograph behind the page. */
  display: flex !important;
  align-items: center;
  min-height: 28px;
  padding: 5px 9px !important;
  border-radius: 0 !important;
  background: var(--rpb-face) !important;
}
${BAR} .rp-period-step {
  display: flex !important;
  align-items: stretch;
  min-width: 0;
  height: 40px;
  border: 1px solid var(--rpb-line) !important;
  border-radius: 0 !important;
  background: var(--rpb-face) !important;
  overflow: hidden;
}
${BAR} button {
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  width: auto !important;
  min-width: 0 !important;
  min-height: 0 !important;
  margin: 0 !important;
  border: 0 !important;
  border-radius: 0 !important;
  background: transparent !important;
  box-shadow: none !important;
  transform: none !important;
  color: var(--rpb-ink) !important;
  -webkit-text-fill-color: var(--rpb-ink) !important;
  font-family: inherit !important;
  font-weight: 600 !important;
  line-height: 1.2 !important;
  letter-spacing: 0 !important;
  text-transform: none !important;
  white-space: nowrap !important;
  cursor: pointer;
}
${BAR} button::before, ${BAR} button::after { content: none !important; }
${BAR} button:focus-visible, ${TILES} button:focus-visible { outline: 2px solid var(--rpb-on) !important; outline-offset: -2px !important; }
${BAR} .rp-period-arrow { flex: 0 0 38px !important; padding: 0 !important; }
${BAR} .rp-period-arrow svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }
${BAR} .rp-period-arrow:hover:not(:disabled), ${BAR} .rp-period-units button:hover:not([aria-pressed="true"]) { background: var(--rpb-track) !important; }
${BAR} .rp-period-arrow:disabled { opacity: .35 !important; cursor: default; }
${BAR} .rp-period-range {
  display: flex !important;
  flex: 1 1 auto;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-width: 170px;
  padding: 0 4px;
  color: var(--rpb-ink) !important;
  background: transparent !important;
}
${BAR} .rp-period-range b {
  font-family: inherit !important;
  font-size: 15px !important;
  font-weight: 700 !important;
  white-space: nowrap;
  color: var(--rpb-ink) !important;
  -webkit-text-fill-color: var(--rpb-ink) !important;
  background: none !important;
}
${BAR} .rp-period-range i {
  min-width: 24px;
  padding: 2px 7px;
  border-radius: 0 !important;
  font-size: 12px !important;
  font-style: normal !important;
  font-weight: 700 !important;
  line-height: 1.3 !important;
  text-align: center;
  font-variant-numeric: tabular-nums;
  color: var(--rpb-ink) !important;
  -webkit-text-fill-color: var(--rpb-ink) !important;
  background: var(--rpb-track) !important;
}
${BAR} .rp-period-today {
  height: 40px !important;
  width: 90px !important;
  flex: 0 0 90px !important;
  padding: 0 10px !important;
  border: 1px solid var(--rpb-line) !important;
  border-radius: 0 !important;
  font-size: 13px !important;
  background: var(--rpb-face) !important;
  text-decoration: none !important;
}
${BAR} .rp-period-today[data-off] { visibility: hidden !important; }
${BAR} .rp-period-units {
  display: flex !important;
  gap: 0;
  height: 40px;
  margin-left: 0;
  padding: 0;
  border-radius: 0 !important;
  border: 1px solid var(--rpb-line) !important;
  background: var(--rpb-track) !important;
}
${BAR} .rp-period-units button { height: auto !important; flex: 0 0 76px !important; padding: 0 6px !important; border-radius: 0 !important; font-size: 14px !important; }
${BAR} .rp-period-units button + button { border-left: 1px solid var(--rpb-line) !important; }
${BAR} .rp-period-units button[aria-pressed="true"], ${BAR} .rp-period-units button[aria-pressed="true"]:hover {
  background: var(--rpb-on) !important;
  color: var(--rpb-on-ink) !important;
  -webkit-text-fill-color: var(--rpb-on-ink) !important;
}
@media (min-width: 1024px) {
  /* A fixed caption slot aligns the range and Today across sections even
     when fonts load or the caption has a longer date basis. Wrap long labels. */
  ${BAR} .rp-period-label { flex: 0 0 136px; width: 136px; min-width: 0; overflow-wrap: anywhere; }
  ${BAR} .rp-period-step { width: 290px; flex: 0 0 290px; }
  ${BAR} .rp-period-range { min-width: 0; }
  ${BAR} .rp-period-range b { white-space: normal; text-align: center; }
}
} /* utilities: period bar */
${TILES} { display: grid !important; grid-template-columns: repeat(auto-fit, minmax(96px, 1fr)); gap: 6px; margin: 0; }
${TILES} button {
  display: flex !important;
  flex-direction: column !important;
  align-items: center !important;
  justify-content: center !important;
  gap: 1px !important;
  width: 100% !important;
  min-width: 0 !important;
  min-height: 46px !important;
  margin: 0 !important;
  padding: 4px 2px !important;
  border: 1px solid var(--rpb-line) !important;
  border-radius: 10px !important;
  background: var(--rpb-face) !important;
  box-shadow: none !important;
  transform: none !important;
  color: var(--rpb-ink) !important;
  -webkit-text-fill-color: var(--rpb-ink) !important;
  font-size: 12.5px !important;
  font-weight: 600 !important;
  line-height: 1.2 !important;
  letter-spacing: 0 !important;
  white-space: nowrap !important;
}
${TILES} button::before, ${TILES} button::after { content: none !important; }
${TILES} button b { font-size: 16px !important; font-weight: 700 !important; line-height: 1.15 !important; color: inherit !important; -webkit-text-fill-color: inherit !important; background: none !important; }
${TILES} button[aria-pressed="true"] {
  background: var(--rpb-on) !important;
  border-color: var(--rpb-on) !important;
  color: var(--rpb-on-ink) !important;
  -webkit-text-fill-color: var(--rpb-on-ink) !important;
}
@media (max-width: 640px) {
@layer utilities.utilities {
  ${BAR} { display: grid !important; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 8px; }
  ${BAR} .rp-period-label { grid-column: 1; grid-row: 1; justify-self: start; }
  ${BAR} .rp-period-today { grid-column: 2; }
  ${BAR} .rp-period-step { grid-column: 1; grid-row: 2; }
  ${BAR} .rp-period-today { grid-row: 2; align-self: center; height: 40px !important; }
  ${BAR} .rp-period-arrow { flex-basis: 38px !important; }
  ${BAR} .rp-period-range { min-width: 0; gap: 4px; }
  ${BAR} .rp-period-range b { white-space: normal; text-align: center; font-size: 13px !important; }
  ${BAR} .rp-period-units { grid-column: 1 / -1; grid-row: 3; margin-left: 0; margin-top: 4px; }
  ${BAR} .rp-period-units button { flex: 1 1 0 !important; padding: 0 4px !important; font-size: 13.5px !important; }
} /* utilities: phone period bar */
  ${TILES} { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
`;
