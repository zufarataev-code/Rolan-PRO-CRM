import { lessonReportText } from "@/features/integrations/messenger-lessons-core";
import { activeUsersWithRole } from "@/features/push/dispatcher";
import { prisma } from "@/lib/db";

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
