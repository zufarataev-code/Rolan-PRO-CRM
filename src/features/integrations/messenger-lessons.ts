import { lessonReportText, lessonReviews, parseLessonSourceRequest } from "@/features/integrations/messenger-lessons-core";
import { activeUsersWithRole } from "@/features/push/dispatcher";
import { prisma } from "@/lib/db";

/** Call reviews analysed since `since`, for Gene's daily lessons (coaching fields only). */
export async function listMessengerLessonSource(value: unknown) {
  const { since, internalNumbers } = parseLessonSourceRequest(value);
  const rows = await prisma.zadarmaCall.findMany({
    where: {
      analyzed_at: { gte: since },
      ...(internalNumbers.length ? { internal_number: { in: internalNumbers } } : {}),
    },
    orderBy: { analyzed_at: "desc" },
    take: 60,
    select: { analysis: true },
  });
  return { reviews: lessonReviews(rows) };
}

/** The Worker reports each daily run; every owner gets one line in the CRM bell. */
export async function reportMessengerLessons(value: unknown) {
  const report = lessonReportText(value);
  if (!report) return { notified: 0 };
  const owners = await activeUsersWithRole("OWNER");
  if (owners.length) {
    await prisma.notification.createMany({
      data: owners.map((recipient_user_id) => ({
        recipient_user_id,
        type_key: "messenger_lessons",
        title: report.title.slice(0, 180),
        message: report.message.slice(0, 2000),
      })),
    });
  }
  return { notified: owners.length };
}
