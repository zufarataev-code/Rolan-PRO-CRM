/**
 * Owner, 2026-12-26, the projects board: light coloured cards and solid neon strips («полоски должны быть литыми»).
 * The funnel's own colours are made for thin borders and small dots; a glowing strip needs a brighter one, and
 * «Закрыто» is nearly black in the funnel. One bright colour per stage, taken from the picture the owner approved.
 */
export const STAGE_NEON: Record<string, string> = {
  lead: "#1f4bff",
  consult: "#00b8f0",
  measure: "#9628ff",
  proposal: "#ff8400",
  production: "#ff2d95",
  install: "#00cd5f",
  act: "#eab308",
  payment: "#ff2f45",
  done: "#485ce1",
};

/** The neon colour of a board column; a stage that is not known here keeps its own colour. */
export function stageNeon(stageId: string, stageColor: string) {
  return STAGE_NEON[stageId] ?? stageColor;
}
