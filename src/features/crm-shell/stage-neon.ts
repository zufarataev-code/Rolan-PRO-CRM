import { STAGE_NEON } from "./status-colors";
export { STAGE_NEON } from "./status-colors";

/** Uses the same semantic colours for consultation, measurement and installation as the calendar. */
export function stageNeon(stageId: string, stageColor: string) {
  return (STAGE_NEON as Record<string, string>)[stageId] ?? stageColor;
}
