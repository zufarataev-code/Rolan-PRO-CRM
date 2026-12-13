/**
 * Owner, 2026-12-12: «после того как клиент посмотрел, менеджер получает уведомление в бот
 * Telegram, на почту и пуш, что клиент посмотрел / дал апрув».
 *
 * The push and the CRM bell come from the `notifications` rows (push/events.ts). This adds the
 * two other channels for the same people: the Telegram bot (employees who linked their chat) and
 * an e-mail from the company mailbox. Texts name the client and the proposal, never money.
 * Nothing here throws: the client's page must open and sign whatever happens to a notice.
 */
import { sendPrimaryGmail } from "@/features/gmail/service";
import { telegramNotice } from "@/features/telegram/core";
import { sendTelegramToUsers } from "@/features/telegram/service";
import { staffNoticeEmail, staffNoticeRecipients, type StaffNotice } from "@/features/proposals/staff-notice-core";
import { prisma } from "@/lib/db";

export async function notifyStaffByTelegramAndEmail(userIds: Array<string | null | undefined>, notice: StaffNotice) {
  const ids = [...new Set(userIds.filter((id): id is string => Boolean(id)))];
  if (!ids.length) return { telegram: 0, email: 0 };
  let telegram = 0;
  let email = 0;
  try {
    const users = await prisma.user.findMany({ where: { user_id: { in: ids }, is_active: true }, select: { email: true, legacy_user_ids: true } });
    const { emails, legacyIds } = staffNoticeRecipients(users);
    if (legacyIds.length) telegram = (await sendTelegramToUsers(legacyIds, telegramNotice(notice.title, notice.message))).sent;
    const mail = staffNoticeEmail(notice);
    for (const to of emails) {
      try {
        await sendPrimaryGmail({ to, subject: mail.subject, body: mail.body, legacyOrderId: notice.legacyOrderId ?? null });
        email += 1;
      } catch (error) {
        console.error("[proposals] staff e-mail notice failed", error instanceof Error ? error.message : error);
      }
    }
  } catch (error) {
    console.error("[proposals] staff notice failed", error instanceof Error ? error.message : error);
  }
  return { telegram, email };
}
