import { prisma } from "@/lib/db";

import { activeHoliday, normalizeHolidayDecorSettings, type HolidayDecor, type HolidayDecorSettings } from "./holiday-calendar";

const WORKSPACE_ID = "primary";

/** The owner's switch from the working CRM (Настройки → «Праздничное оформление»). */
export async function readHolidayDecorSettings(): Promise<HolidayDecorSettings> {
  try {
    const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: WORKSPACE_ID }, select: { payload: true } });
    const payload = workspace?.payload && typeof workspace.payload === "object" && !Array.isArray(workspace.payload) ? (workspace.payload as Record<string, unknown>) : null;
    const settings = payload?.settings && typeof payload.settings === "object" ? (payload.settings as Record<string, unknown>).holidayDecor : undefined;
    return normalizeHolidayDecorSettings(settings);
  } catch {
    // Decor is never worth breaking the client's page or a message over.
    return normalizeHolidayDecorSettings(undefined);
  }
}

/** Today's holiday decor with the owner's switch applied, or null. */
export async function getActiveHolidayDecor(now = new Date()): Promise<HolidayDecor | null> {
  return activeHoliday(now, await readHolidayDecorSettings());
}
