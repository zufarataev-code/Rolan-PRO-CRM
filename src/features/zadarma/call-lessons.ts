import { prisma } from "@/lib/db";

import { buildCallLessonPack, lessonExtensions, lessonWindow } from "./call-lessons-core";
import { teamPhoneKeys } from "./team-phones-core";

/** The lessons of the calls reviewed in the window (by review time), for the Messenger bot's daily learning. */
export async function getCallLessonPack(input: unknown, now = new Date()) {
  const window = lessonWindow(input, now);
  const extensions = lessonExtensions();
  const [rows, workspace] = await Promise.all([prisma.zadarmaCall.findMany({
    where: {
      analyzed_at: { gte: window.since, lte: window.until },
      internal_number: { in: extensions },
    },
    orderBy: { analyzed_at: "desc" },
    take: 300,
    select: { pbx_call_id: true, internal_number: true, phone_number: true, started_at: true, analyzed_at: true, analysis: true },
  }), prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true } })]);
  return buildCallLessonPack(rows, window, extensions, teamPhoneKeys(workspace?.payload ?? null));
}
