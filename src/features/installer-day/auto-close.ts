import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import { readWorkspaceShared } from "@/features/legacy-crm/workspace-read";
import { addDays, clockInZone, dateInZone } from "./ledger";
import { DAY_ZONE, dateColumn, loadDays } from "./store";

/** Default on. The owner turns it off in «Монтажники сейчас». Closing writes the last press and does not change the pay rules. */
export async function autoCloseEnabled() {
  const workspace = await readWorkspaceShared();
  const settings = (workspace?.payload as { settings?: { installerDayAutoClose?: unknown } } | undefined)?.settings;
  return settings?.installerDayAutoClose !== false;
}

/**
 * A day left open overnight is closed at the last press, from 8:00 the next morning in Los Angeles.
 * A shift that is still going past midnight stays open until then. Hours stay the ones the day already counted
 * once it had stopped running: the end is the last press. Days that already have an end are left alone.
 */
export async function autoCloseStaleDays(userIds: string[], now = new Date()) {
  if (!userIds.length || !(await autoCloseEnabled())) return;
  const today = dateInZone(now, DAY_ZONE);
  const hour = Number(clockInZone(now).split(":")[0]);
  const days = await loadDays(userIds, addDays(today, -14), addDays(today, -1), now);
  for (const userId of userIds) {
    for (const [date, day] of days.get(userId) ?? []) {
      if (date >= today || !day.summary.startedAt || day.summary.endedAt) continue;
      // A shift still going past midnight stays open until 8:00. A day that already stopped running is closed at once.
      if (day.summary.open && hour < 8) continue;
      const last = day.events.at(-1);
      if (!last) continue;
      await prisma.installerDayEvent.create({
        data: {
          user_id: userId,
          work_date: dateColumn(date),
          kind: "end",
          occurred_at: new Date(last.at),
          note: "auto-close",
        },
      });
    }
  }
}

export async function saveAutoClose(on: boolean, actorId: string) {
  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" } });
  if (!workspace) return false;
  const payload = structuredClone(workspace.payload) as { settings?: Record<string, unknown> };
  payload.settings = { ...(payload.settings ?? {}), installerDayAutoClose: on };
  const updated = await prisma.legacyWorkspace.updateMany({
    where: { workspace_id: "primary", revision: workspace.revision },
    data: { payload: payload as Prisma.InputJsonValue, revision: { increment: 1 }, updated_by: actorId },
  });
  return updated.count === 1;
}
