import { ROLE_CODES } from "@/lib/auth/constants";
import { prisma } from "@/lib/db";

type NotificationSession = {
  user: {
    user_id: string;
  };
  roles: string[];
};

function toIsoDate(value: Date | null | undefined) {
  return value ? value.toISOString() : null;
}

export async function getNotificationSummaryForSession(session: NotificationSession) {
  const { loadStaffNoticePeople, readLeadNoticeRules } = await import("@/features/notifications/staff-prefs");
  const { canReceiveNotice } = await import("@/features/notifications/staff-routing");
  const [people, rules, unread] = await Promise.all([
    loadStaffNoticePeople([session.user.user_id]),
    readLeadNoticeRules(),
    prisma.notification.findMany({
      where: {
        recipient_user_id: session.user.user_id,
        is_read: false,
      },
      select: {
        type_key: true,
        title: true,
      },
    }),
  ]);
  const person = people[0] ?? { userId: session.user.user_id, roles: session.roles, notifyNewLeads: null, activeCabinet: null };

  return {
    unread: unread.filter((notification) => canReceiveNotice(person, { typeKey: notification.type_key, title: notification.title }, rules)).length,
  };
}

export async function listNotificationsForSession(session: NotificationSession, limit = 40) {
  const { loadStaffNoticePeople, readLeadNoticeRules } = await import("@/features/notifications/staff-prefs");
  const { canReceiveNotice } = await import("@/features/notifications/staff-routing");
  const [people, rules] = await Promise.all([loadStaffNoticePeople([session.user.user_id]), readLeadNoticeRules()]);
  const person = people[0] ?? { userId: session.user.user_id, roles: session.roles, notifyNewLeads: null, activeCabinet: null };

  const notifications = (await prisma.notification.findMany({
    where: {
      recipient_user_id: session.user.user_id,
    },
    include: {
      actor_user: {
        select: {
          user_id: true,
          full_name: true,
        },
      },
    },
    orderBy: {
      created_at: "desc",
    },
    take: limit,
  })).filter((notification) => canReceiveNotice(person, { typeKey: notification.type_key, title: notification.title }));

  const now = new Date();
  const overdueTaskCount = session.roles.some((role) => role === ROLE_CODES.OWNER || role === ROLE_CODES.MANAGER)
    ? await prisma.task.count({
        where: {
          assigned_to: session.user.user_id,
          status: {
            in: ["open", "in_progress"],
          },
          due_at: {
            lt: now,
          },
        },
      })
    : 0;
  const overdueFollowUpCount = session.roles.some((role) => role === ROLE_CODES.OWNER || role === ROLE_CODES.MANAGER)
    ? await prisma.followUp.count({
        where: {
          assigned_to: session.user.user_id,
          status: "scheduled",
          due_at: {
            lt: now,
          },
        },
      })
    : 0;

  return {
    items: notifications.map((notification) => ({
      notification_id: notification.notification_id,
      type_key: notification.type_key,
      title: notification.title,
      message: notification.message,
      is_read: notification.is_read,
      is_new: !notification.is_read,
      created_at: notification.created_at,
      created_at_iso: notification.created_at.toISOString(),
      actor: notification.actor_user?.full_name ?? "Система",
      entity_type: notification.entity_type,
      entity_id: notification.entity_id,
    })),
    counters: {
      overdue_tasks: overdueTaskCount,
      overdue_follow_ups: overdueFollowUpCount,
    },
    generated_at: toIsoDate(now),
  };
}
