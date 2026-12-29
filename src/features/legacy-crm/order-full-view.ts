/**
 * Full view of a project (the owner's «Все поля») on a computer: as many fields as possible on one screen.
 *
 * Owner, 2026-12-26, on a picture of this view: «Вот по компактности меня смущает: не вмещаются все поля».
 * The view stood in two columns with the paddings of a phone card, so a wide monitor showed the passport, the
 * route and the first room only.
 *
 * Layout and spacing only. Colours, borders and letters stay with the live design (living-glass.ts, ink.ts), and
 * no field or button is hidden: e2e/project-full-view.browser.ts counts the controls. Everything is inside one
 * query for a computer, so phones and tablets keep their large fields.
 * The order-full-* names are given in renderOrderDetails (private/legacy/rolanpro-crm-cloud.html).
 */
const VIEW = "html:not(#_#_) .order-full-view";

export const ORDER_FULL_VIEW_CSS = `
@media (min-width: 1101px) {
  /* 0. The room for the phone's bottom bar (72px) stood empty on a computer, on both pages of a project. */
  html:not(#_#_)[data-rp-embed="1"] .app-main:has(.order-full-view, .order-clean-topbar) { padding-bottom: 0; }

  /* 1. The columns. The left wrapper steps aside, so its parts stand on one grid. */
  ${VIEW} .order-full-tools { margin-bottom: 6px; gap: 6px; }
  ${VIEW} .order-full-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.7fr) minmax(0, 1fr);
    grid-template-areas: "pass pass" "flow flow" "work side" "extra side";
    grid-template-rows: auto auto auto 1fr;
    gap: 8px;
    align-items: start;
  }
  ${VIEW} .order-full-main { display: contents; }
  ${VIEW} .order-full-side { grid-area: side; display: grid; gap: 8px; min-width: 0; align-items: start; }
  ${VIEW} .order-passport { grid-area: pass; }
  ${VIEW} .service-workflow-card { grid-area: flow; }
  ${VIEW} .order-full-work { grid-area: work; }
  ${VIEW} .order-full-extra { grid-area: extra; }
  ${VIEW} :is(.order-full-main, .order-full-side, .order-full-work, .order-full-extra, .order-full-talk, .order-full-control) > * { margin-top: 0 !important; margin-bottom: 0 !important; }
  ${VIEW} :is(.order-full-work, .order-full-extra, .order-full-talk, .order-full-control) { display: grid; gap: 8px; min-width: 0; align-items: start; }
  ${VIEW} :is(.order-full-work, .order-full-extra) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  ${VIEW} :is(.order-full-sizes, .order-full-params, .order-full-film) { grid-column: 1 / -1; }
  /* Filled services and expenses take the whole width: in half of it their type and comment were cut. */
  ${VIEW} .order-full-work:has(.order-full-half table) .order-full-half { grid-column: 1 / -1; }
  ${VIEW} .order-full-half td:first-child > select { min-width: 150px; }

  /* 2. Cards, buttons and fields of one density. */
  ${VIEW} .card:not(.order-passport) { padding: 8px 10px; min-width: 0; }
  ${VIEW} .card h3 { font-size: 13px; line-height: 1.25; margin-bottom: 0; }
  ${VIEW} .card > h3:first-child { margin-bottom: 4px; }
  ${VIEW} .card > :is(.mb-2, .mb-3) { margin-bottom: 5px; }
  ${VIEW} .card > p { line-height: 1.3; }
  ${VIEW} .card :is(.mt-3, .mt-4) { margin-top: 6px; }
  ${VIEW} .card .pt-3 { padding-top: 6px; }
  ${VIEW} .card .p-3 { padding: 6px 8px; }
  ${VIEW} .card .gap-3 { gap: 8px; }
  ${VIEW} .card .gap-2 { gap: 6px; }
  ${VIEW} .card :is(.text-sm, td) { font-size: 12.5px; line-height: 1.3; }
  ${VIEW} .card :is(.text-xs, th) { font-size: 11px; line-height: 1.3; }
  ${VIEW} :is(.btn-ghost, .btn-primary) { min-height: 28px !important; padding: 3px 9px; font-size: 12px; line-height: 1.25; }
  ${VIEW} .card label { margin-bottom: 1px; font-size: 11px; line-height: 1.25; }
  ${VIEW} .card :is(input:not([type="checkbox"]), select) { min-height: 28px; height: 28px; padding: 2px 7px; font-size: 13px !important; }
  ${VIEW} .card select { padding-right: 20px; }
  ${VIEW} .card textarea { padding: 5px 7px; font-size: 13px !important; line-height: 1.35; }
  ${VIEW} .card .tag { padding: 1px 7px; font-size: 11px; }
  ${VIEW} .card table :is(.p-1, .p-2) { padding: 1px 4px; }
  ${VIEW} .card table input[type="number"] { min-width: 56px; }
  /* The little arrows stood over the numbers in Safari; the keys up and down still change them. */
  ${VIEW} .card input[type="number"] { appearance: textfield; -moz-appearance: textfield; }
  ${VIEW} .card input[type="number"]::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
  ${VIEW} .card table :is(th, td) { overflow-wrap: normal; word-break: normal; }
  ${VIEW} .order-full-sizes table:has(select) th, ${VIEW} .order-full-sizes td:first-child { white-space: nowrap; }
  ${VIEW} .order-full-sizes table:has(select) td:first-child { min-width: 78px; }
  ${VIEW} .order-full-sizes td:nth-child(2) select { min-width: 88px; }
  ${VIEW} .order-full-sizes td:nth-child(7) select { min-width: 118px; }
  ${VIEW} .order-full-sizes td:has(> input[type="number"]) { width: 68px; }
  ${VIEW} .order-full-sizes td:nth-child(5):has(> input[type="number"]) { width: 54px; }
  ${VIEW} .order-full-sizes td:nth-child(8):has(> input[type="number"]) { width: 60px; }
  ${VIEW} .order-full-sizes td:is(:nth-child(5), :nth-child(8)) > input[type="number"] { min-width: 44px; }
  ${VIEW} .card table .btn-ghost { min-height: 24px !important; padding: 1px 7px; }

  /* 3. The passport: number, address and facts in one band, all the actions in one row. */
  ${VIEW} .order-passport-hero {
    display: grid;
    grid-template-columns: minmax(0, auto) minmax(0, 1fr);
    grid-template-areas: "eyebrow eyebrow" "title facts" "address facts";
    align-items: center;
    gap: 2px 16px;
    padding: 7px 10px;
  }
  ${VIEW} .order-passport-eyebrow { grid-area: eyebrow; gap: 6px; font-size: 11px; line-height: 1.3; }
  ${VIEW} .order-passport-title { grid-area: title; margin: 0; gap: 8px; }
  ${VIEW} .order-passport-title h2 { font-size: 16px; line-height: 1.2; }
  ${VIEW} .order-passport-address { grid-area: address; margin: 0; font-size: 12px; line-height: 1.3; }
  ${VIEW} .order-passport-facts { grid-area: facts; margin: 0; gap: 6px; grid-template-columns: repeat(4, minmax(0, 1fr)); }
  ${VIEW} .order-passport-fact { padding: 3px 8px; }
  ${VIEW} .order-passport-fact span { font-size: 10.5px; line-height: 1.25; }
  ${VIEW} .order-passport-fact strong { margin-top: 0; font-size: 12.5px; line-height: 1.25; }
  ${VIEW} .order-passport-side {
    grid-template-columns: minmax(0, 1fr) minmax(300px, 34%);
    grid-template-areas: "name money" "acts acts";
    align-items: center;
    gap: 5px 10px;
    padding: 6px 10px 8px;
  }
  ${VIEW} .order-passport-side-title { grid-area: name; font-size: 12.5px; line-height: 1.25; }
  ${VIEW} .order-passport-action-grid { grid-area: acts; grid-template-columns: none; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 6px; align-items: stretch; }
  ${VIEW} .order-passport-action { grid-template-columns: auto minmax(0, 1fr); align-content: center; align-items: center; gap: 0 7px; min-height: 42px; padding: 3px 7px; }
  ${VIEW} .order-passport-action > span { grid-row: span 2; font-size: 16px; line-height: 1; }
  ${VIEW} .order-passport-action b { font-size: 12.5px; line-height: 1.2; overflow-wrap: anywhere; }
  ${VIEW} .order-passport-action small { font-size: 11px; line-height: 1.2; overflow-wrap: anywhere; }
  ${VIEW} .order-passport-money { grid-area: money; gap: 6px; padding: 0; border-top: 0; }
  ${VIEW} .order-passport-money div { display: flex; align-items: baseline; justify-content: space-between; gap: 6px; padding: 3px 8px; }
  ${VIEW} .order-passport-money span { font-size: 11px; }
  ${VIEW} .order-passport-money strong { margin: 0; font-size: 13px; }
  ${VIEW} .order-passport-money :is(span, strong) { white-space: nowrap; overflow-wrap: normal; }

  /* 4. The route: its name on the left, all the steps beside it. */
  ${VIEW} .service-workflow-card { display: grid; grid-template-columns: 170px minmax(0, 1fr); align-items: center; gap: 10px; padding: 6px 10px; }
  ${VIEW} .service-workflow-card > .flex { flex-wrap: wrap; gap: 2px 8px; margin: 0; }
  ${VIEW} .service-workflow-card > .flex .mt-1 { margin-top: 0; }
  ${VIEW} .service-workflow-card > .grid { grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); }
  ${VIEW} .service-workflow-card > .grid > div { height: 100%; padding: 3px 8px; font-size: 12px; line-height: 1.25; }

  /* 5. Sizes: the room's name and its buttons on one line, the table under them. */
  ${VIEW} .order-full-sizes > .border { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 3px 10px; margin-bottom: 6px; padding: 5px 7px; }
  ${VIEW} .order-full-sizes > .border > * { margin: 0; }
  ${VIEW} .order-full-sizes > .border > .overflow-x-auto { grid-column: 1 / -1; }
  ${VIEW} .order-full-sizes > .border > .justify-between { flex-wrap: nowrap; }
  ${VIEW} .order-full-sizes > .border > .justify-between > input { flex: 1 1 140px; width: auto; min-width: 90px; }
  ${VIEW} .order-full-sizes > .border > .justify-between > div { flex-wrap: nowrap; white-space: nowrap; }
  ${VIEW} .order-full-sizes > .border > .justify-between:has(+ .overflow-x-auto) { grid-column: 1 / -1; }
  ${VIEW} .order-full-sizes > .text-right { margin-top: 0; padding-top: 4px; font-size: 12.5px; }
  ${VIEW} .order-full-params > .grid { grid-template-columns: repeat(3, minmax(0, 1fr)); align-items: end; gap: 5px 8px; }
  ${VIEW} .order-full-params .flex-col > label { display: none; }

  /* 6. Control centre: action cards two in a row. */
  ${VIEW} .order-full-control .status-badge { flex: none; white-space: nowrap; }
  ${VIEW} .order-command-center { gap: 6px; }
  ${VIEW} .order-next-step { padding: 6px 8px; }
  ${VIEW} .order-next-step > .mt-2 { margin-top: 4px; }
  ${VIEW} .order-command-section-head { padding: 3px 8px; }
  ${VIEW} .order-command-section-title { font-size: 11px; }
  ${VIEW} .order-command-body { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5px; padding: 5px; }
  ${VIEW} .order-command-body > :not(.order-action-card) { grid-column: 1 / -1; margin: 0; }
  ${VIEW} .order-command-body > .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5px; }
  ${VIEW} .order-action-card { grid-template-columns: 22px minmax(0, 1fr); gap: 7px; align-items: center; min-height: 38px; padding: 3px 7px; }
  ${VIEW} .order-action-icon { width: 22px; height: 22px; font-size: 13px; }
  ${VIEW} .order-action-title { font-size: 12.5px; line-height: 1.2; }
  ${VIEW} .order-action-sub { margin-top: 0; font-size: 11px; line-height: 1.2; }

  /* 7. «Автосвязь»: the text of the message keeps four lines. */
  ${VIEW} .order-full-talk textarea[id^="comm-text-"] { height: 84px; }
  ${VIEW} .order-full-talk .tag { flex: none; white-space: nowrap; }
}
@media (min-width: 1400px) {
  ${VIEW} .order-full-side { display: contents; }
  ${VIEW} .order-full-talk { grid-area: talk; }
  ${VIEW} .order-full-control { grid-area: control; }
  ${VIEW} .order-full-grid {
    grid-template-columns: minmax(0, 1.85fr) minmax(0, .95fr) minmax(0, 1.05fr);
    grid-template-areas: "pass pass pass" "flow flow flow" "work talk control" "extra talk control";
    grid-template-rows: auto auto auto 1fr;
  }
  /* A long cutting plan: photos and history stand under the client's and the control column, not below the plan. */
  ${VIEW} .order-full-grid:has(.order-full-film table) {
    grid-template-areas: "pass pass pass" "flow flow flow" "work talk control" "work extra extra";
  }
  ${VIEW} .order-passport-side { grid-template-columns: 96px minmax(0, 1fr) minmax(330px, 22%); grid-template-areas: "name acts money"; }
  ${VIEW} .order-full-params > .grid { grid-template-columns: minmax(0, 1.35fr) minmax(0, 1.1fr) minmax(0, 1fr) minmax(0, .9fr) minmax(0, 1fr) minmax(0, 1.5fr); }
}
`;

export const ORDER_FULL_VIEW_HTML = `<style id="rolanpro-order-full-view" media="screen">${ORDER_FULL_VIEW_CSS}</style>`;
