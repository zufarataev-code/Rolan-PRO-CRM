/** Owner-approved calendar, 2026-12-30: semantic colours remain identical in both themes.
 * Surface tint, glow and accessible ink are presentation, not new semantic colours.
 */
export const CALENDAR_KIND_COLORS = {
  consultation: "#3b82f6",
  measure: "#f5b82e",
  install: "#22c55e",
  complaint: "#ef4444",
  task: "#7c3aed",
} as const;

export const CALENDAR_WORK_COLORS = {
  film: CALENDAR_KIND_COLORS.install,
  electric: "#38bdf8",
  finish: "#c084fc",
  silicone: "#94a3b8",
  other: "#f59e0b",
} as const;

// Keep the existing distinct colours of non-calendar steps. Payment stays separate
// from complaint red and matches the already-green legacy calendar payment.
export const STAGE_NEON = {
  lead: "#1f4bff",
  consult: CALENDAR_KIND_COLORS.consultation,
  measure: CALENDAR_KIND_COLORS.measure,
  proposal: "#ff8400",
  production: "#ff2d95",
  install: CALENDAR_KIND_COLORS.install,
  act: "#eab308",
  payment: "#059669",
  done: "#485ce1",
} as const;

export const STAGE_BASE = {
  ...STAGE_NEON,
  lead: "#2563eb",
  proposal: "#d97706",
  production: "#db2777",
} as const;
