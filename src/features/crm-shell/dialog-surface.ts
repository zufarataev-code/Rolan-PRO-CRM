/** Same document tokens for React portals and the embedded working CRM. */
export const CRM_SURFACE_CSS = `
html {
  --rp-panel: #ffffff;
  --rp-inset: #f7f8f9;
  --rp-ink: #002e32;
  --rp-hint: #004d4f;
  --rp-line: #d2e3da;
  --rp-control: #fff;
  --rp-edge: #3f4f4b;
  --rp-action: #004d4f;
  --rp-on-action: #f7f8f9;
  --rp-error: #8f2027;
  --rp-scheme: light;
}
html[data-rp-crm-theme="emerald"] {
  --rp-panel: #0f3d30;
  --rp-inset: #0d2821;
  --rp-ink: #effbf5;
  --rp-hint: #b9d3c8;
  --rp-line: #48796a;
  --rp-control: #1c4236;
  --rp-edge: #d5efe4;
  --rp-action: #0b6b4e;
  --rp-on-action: #f7fffb;
  --rp-error: #ffb4c0;
  --rp-scheme: dark;
}
html[data-rp-crm-theme] body #app .order-workspace-modal-body.rp-dirwin-body .rp-dirwin-sub,
html[data-rp-crm-theme] body #app .order-workspace-modal-body.rp-dirwin-body .rp-dirwin-hint,
html[data-rp-crm-theme] body #app .order-workspace-modal-body.rp-dirwin-body .rp-dirwin-empty,
html[data-rp-crm-theme] body #app .order-workspace-modal-body.rp-dirwin-body .rp-dirwin-toggle,
html[data-rp-crm-theme] body #app .order-workspace-modal-body.rp-dirwin-body .rp-dirwin-move > summary {
  color:var(--rp-hint) !important;
}
`;

export function crmPortalHost() {
  return document.querySelector(".rp-crm") ?? document.body;
}
