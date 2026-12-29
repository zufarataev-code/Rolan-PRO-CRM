import { prisma } from "@/lib/db";

import {
  canReceiveLeadNotice,
  canReceiveNotice,
  isStaffCabinet,
  normalizeLeadNoticeRules,
  type LeadNoticeRules,
  type StaffNoticePerson,
} from "./staff-routing";

type Row = Record<string, unknown>;

const WORKSPACE_ID = "primary";

export async function readLeadNoticeRules(): Promise<LeadNoticeRules> {
  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: WORKSPACE_ID }, select: { payload: true } });
  const payload = workspace?.payload && typeof workspace.payload === "object" && !Array.isArray(workspace.payload) ? (workspace.payload as Row) : null;
  const settings = payload?.settings && typeof payload.settings === "object" ? (payload.settings as Row).staffNotifications : undefined;
  return normalizeLeadNoticeRules(settings);
}

export async function loadStaffNoticePeople(userIds?: string[]): Promise<StaffNoticePerson[]> {
  const rows = await prisma.user.findMany({
    where: { is_active: true, ...(userIds?.length ? { user_id: { in: userIds } } : {}) },
    select: {
      user_id: true,
      notify_new_leads: true,
      active_cabinet: true,
      user_accesses: { where: { is_active: true, role: { is_active: true } }, select: { role: { select: { code: true } } } },
    },
  });
  return rows.map((row) => ({
    userId: row.user_id,
    roles: row.user_accesses.map((access) => access.role.code),
    notifyNewLeads: row.notify_new_leads,
    activeCabinet: row.active_cabinet,
  }));
}

export async function viewerLeadNoticesAllowed(userId: string, roles: readonly string[], cabinet?: string | null) {
  const [people, rules] = await Promise.all([loadStaffNoticePeople([userId]), readLeadNoticeRules()]);
  const person = people[0] ?? { userId, roles, notifyNewLeads: null, activeCabinet: cabinet ?? null };
  return canReceiveLeadNotice({ ...person, activeCabinet: cabinet ?? person.activeCabinet }, rules);
}

export async function leadNoticeRecipientIds(candidateIds?: string[]) {
  const [people, rules] = await Promise.all([loadStaffNoticePeople(candidateIds), readLeadNoticeRules()]);
  return people.filter((person) => canReceiveLeadNotice(person, rules)).map((person) => person.userId);
}

export async function filterUserIdsForNotice(
  userIds: Array<string | null | undefined>,
  notice: { typeKey?: string | null; title?: string | null; kind?: string | null },
) {
  const ids = [...new Set(userIds.filter((id): id is string => Boolean(id)))];
  if (!ids.length) return [];
  const [people, rules] = await Promise.all([loadStaffNoticePeople(ids), readLeadNoticeRules()]);
  const allowed = new Set(people.filter((person) => canReceiveNotice(person, notice, rules)).map((person) => person.userId));
  return ids.filter((id) => allowed.has(id));
}

export async function setActiveCabinet(userId: string, cabinet: unknown) {
  if (!isStaffCabinet(cabinet)) return null;
  await prisma.user.update({ where: { user_id: userId }, data: { active_cabinet: cabinet } });
  return cabinet;
}

export async function saveLeadNoticePrefs(input: {
  rules?: unknown;
  people?: Array<{ userId: string; notifyNewLeads: boolean }>;
}) {
  if (input.people?.length) {
    for (const person of input.people) {
      if (!person.userId) continue;
      await prisma.user.updateMany({
        where: { user_id: person.userId, is_active: true },
        data: { notify_new_leads: person.notifyNewLeads === true },
      });
    }
  }
  return { rules: normalizeLeadNoticeRules(input.rules) };
}
