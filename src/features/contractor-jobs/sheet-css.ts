/** The sheet looks the same on the contractor's page and in the CRM preview, so its style travels with the markup. */
export const JOB_SHEET_CSS = `
.cj-sheet { --cj-ink: #002e32; --cj-muted: #004d4f; --cj-line: #d2e3da; --cj-ask-bg: #fdf3dc; --cj-ask-ink: #6b4700; --cj-cable: #a34a00; color: var(--cj-ink); font-size: 16px; line-height: 1.45; }
.cj-sheet h2 { margin: 0 0 8px; font-size: 18px; font-weight: 700; color: var(--cj-ink); }
.cj-sheet h3 { margin: 0 0 6px; font-size: 16px; font-weight: 700; color: var(--cj-ink); }
.cj-sheet p { margin: 8px 0 0; color: var(--cj-ink); }
.cj-sheet > section { padding: 0 0 18px; }
.cj-sheet > section + section { border-top: 1px solid var(--cj-line); padding-top: 16px; }
.cj-sheet ol, .cj-sheet ul { margin: 0; padding-left: 24px; }
.cj-sheet ol { list-style: decimal; }
.cj-sheet ul { list-style: disc; }
.cj-sheet li { padding: 3px 0; color: var(--cj-ink); overflow-wrap: anywhere; }
.cj-sheet .cj-room { margin-top: 14px; padding: 12px; border: 1px solid var(--cj-line); border-radius: 8px; }
.cj-sheet .cj-windows { margin-top: 8px; }
.cj-sheet .cj-size { white-space: nowrap; color: var(--cj-muted); }
.cj-sheet .cj-unknown { padding: 1px 6px; border-radius: 4px; background: var(--cj-ask-bg); color: var(--cj-ask-ink); font-weight: 700; }
.cj-sheet .cj-ask { margin-top: 2px; }
.cj-sheet .cj-legend, .cj-sheet .cj-foot { font-size: 14px; color: var(--cj-muted); }
.cj-sheet .cj-key { display: inline-block; width: 24px; vertical-align: middle; margin-right: 4px; }
.cj-sheet .cj-key-edge { height: 7px; background: var(--cj-ink); }
.cj-sheet .cj-key-cable { margin-left: 12px; border-top: 2px dashed var(--cj-cable); }
.cj-sheet .cj-svg { display: block; width: 100%; max-width: 460px; height: auto; color: var(--cj-ink); }
.cj-sheet .cj-svg text { fill: var(--cj-ink); font-size: 11px; font-family: inherit; }
.cj-sheet .cj-svg text.cj-svg-number { font-size: 18px; font-weight: 700; }
.cj-sheet .cj-svg .cj-svg-edge { fill: none; stroke: var(--cj-ink); stroke-width: 7; }
.cj-sheet .cj-svg .cj-svg-cable { fill: none; stroke: var(--cj-cable); stroke-width: 2; stroke-dasharray: 6 4; }
.cj-sheet .cj-svg .cj-svg-box { fill: var(--cj-ink); }
.cj-sheet .cj-svg text.cj-svg-boxtext { fill: var(--cj-box-ink, #f7f8f9); font-size: 10.5px; font-weight: 700; }
/* The CRM window in the dark theme. The contractor's own page never carries this attribute. */
html[data-rp-crm-theme="emerald"] .cj-sheet { --cj-ink: #effbf5; --cj-muted: #bad8ce; --cj-line: rgb(179 235 215 / .38); --cj-ask-bg: #4a3a12; --cj-ask-ink: #ffdc9f; --cj-cable: #ffb676; --cj-box-ink: #0d2821; }
`;
