import { prisma } from "@/lib/db";

import { buildCallLessonPack, lessonExtensions, lessonWindow } from "./call-lessons-core";

/** The lessons of the calls reviewed in the window (by review time), for the Messenger bot's daily learning. */
export async function getCallLessonPack(input: unknown, now = new Date()) {
  const window = lessonWindow(input, now);
  const extensions = lessonExtensions();
  const rows = await prisma.zadarmaCall.findMany({
    where: {
      analyzed_at: { gte: window.since, lte: window.until },
      internal_number: { in: extensions },
    },
    orderBy: { analyzed_at: "desc" },
    take: 300,
    select: { pbx_call_id: true, internal_number: true, started_at: true, analyzed_at: true, analysis: true },
  });
  return buildCallLessonPack(rows, window, extensions);
}
