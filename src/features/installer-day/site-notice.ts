/**
 * Owner, 2026-12-28: «если есть какой-то скол, какие-то повреждения, их зафиксировать, отправить менеджеру проекта, чтобы
 * тот сообщил хозяину, чтобы на нас это не взвалили». The installer's answers that need somebody in the office go to the
 * project's manager at once: the bell of the working CRM, a phone push, Telegram and e-mail. Never any money in them.
 * Nothing here throws: a notice that did not go never holds the crew up.
 */
import type { Prisma } from "@prisma/client";

import { notifyStaffByTelegramAndEmail } from "@/features/proposals/staff-notice";
import { activeUsersWithRole, kickPushCycle } from "@/features/push/dispatcher";
import { prisma } from "@/lib/db";
import { addSiteNoticeToWorkspace, type SiteNotice } from "./site-notice-core";

export { siteNotice } from "./site-notice-core";

export async function notifySite(input: { stepId: string; orderId: string; managerLegacyId: string | null; notice: SiteNotice; now: Date }) {
  const { notice } = input;
  try {
    const [manager, owners] = await Promise.all([
      input.managerLegacyId ? prisma.user.findFirst({ where: { is_active: true, legacy_user_ids: { has: input.managerLegacyId } }, select: { user_id: true } }) : null,
      activeUsersWithRole("OWNER"),
    ]);
    // Without a manager the owner is the only one who can act, whatever the notice is.
    const people = [...new Set([manager?.user_id, ...(notice.owners || !manager ? owners : [])].filter((id): id is string => Boolean(id)))];
    if (!people.length) return;
    await prisma.notification.createMany({
      data: people.map((id) => ({ recipient_user_id: id, actor_user_id: null, entity_type: "installer_site_step", entity_id: input.stepId, type_key: notice.type, title: notice.title, message: notice.message })),
    });
    await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ payload: Prisma.JsonValue }>>`SELECT payload FROM legacy_workspaces WHERE workspace_id = 'primary' FOR UPDATE`;
      if (!locked[0]?.payload || typeof locked[0].payload !== "object") return;
      const payload = structuredClone(locked[0].payload) as Record<string, unknown>;
      if (!addSiteNoticeToWorkspace(payload, { ...input, ownersToo: notice.owners || !manager })) return;
      await tx.legacyWorkspace.update({ where: { workspace_id: "primary" }, data: { payload: payload as Prisma.InputJsonValue, revision: { increment: 1 } } });
    }, { maxWait: 5_000, timeout: 20_000 });
    // The slow channels go on their own: the button on his phone does not wait for the mail server.
    kickPushCycle();
    void notifyStaffByTelegramAndEmail(people, { title: notice.title, message: notice.message, legacyOrderId: input.orderId });
  } catch (error) {
    console.error("[installer-day] site notice failed", error instanceof Error ? error.message : error);
  }
}
