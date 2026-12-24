import { prisma } from "@/lib/db";

/**
 * Owner, 2026-11-30: «убери все блокировки, пока мы тестируем CRM». The режим
 * наладки switch lives in the legacy workspace (settings.testingMode.on, only
 * the owner changes it). Routes outside the workspace save read it here, so a
 * manager can also take any lead while it is on. Sign-in and roles still apply.
 */
export async function crmTestingModeOn(): Promise<boolean> {
  try {
    const rows = await prisma.$queryRaw<Array<{ on: boolean | null }>>`
      SELECT (payload #>> '{settings,testingMode,on}') = 'true' AS "on"
      FROM legacy_workspaces WHERE workspace_id = 'primary' LIMIT 1`;
    return rows[0]?.on === true;
  } catch {
    return false;
  }
}
