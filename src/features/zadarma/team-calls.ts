import { extensionNames } from "@/features/zadarma/lead-calls-core";
import { TEAM_CALL_LIST_LIMIT, buildTeamCallRows, leadLookupTails, leadsByPhone, teamCallTotalsFromGroups, type TeamCallRange } from "@/features/zadarma/team-calls-core";
import { zadarmaSyncState } from "@/features/zadarma/history-sync";
import { getZadarmaConfig } from "@/features/zadarma/service";
import { prisma } from "@/lib/db";

/**
 * Every Zadarma call of the team for the owner's «Звонки команды»: the calls of the chosen period, or one employee's.
 * The transcript and the review stay on the call row; the page asks for them one call at a time.
 */
export async function listTeamCalls(options: TeamCallRange & { extension: string }) {
  const startedAt = { ...(options.from ? { gte: options.from } : {}), ...(options.to ? { lt: options.to } : {}) };
  const where = { started_at: startedAt, ...(options.extension ? { internal_number: options.extension } : {}) };
  const [calls, all, talks, workspace] = await Promise.all([
    prisma.zadarmaCall.findMany({
      where,
      orderBy: { started_at: "desc" },
      take: TEAM_CALL_LIST_LIMIT,
      select: {
        pbx_call_id: true, direction: true, phone_number: true, internal_number: true, disposition: true,
        duration_seconds: true, is_recorded: true, started_at: true, analyzed_at: true, analysis: true,
      },
    }),
    // Totals count the whole period, not only the calls shown in the list.
    prisma.zadarmaCall.groupBy({ by: ["internal_number"], where, _count: { _all: true }, _sum: { duration_seconds: true } }),
    prisma.zadarmaCall.groupBy({ by: ["internal_number"], where: { ...where, duration_seconds: { gt: 0 } }, _count: { _all: true } }),
    prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true } }),
  ]);
  const tails = leadLookupTails(calls);
  const leads = tails.length
    ? await prisma.lead.findMany({
        where: { OR: tails.map((tail) => ({ phone: { contains: tail } })) },
        orderBy: { created_at: "desc" },
        take: 1000,
        select: { lead_id: true, name: true, phone: true },
      })
    : [];
  const names = extensionNames(workspace?.payload ?? null);
  const rows = buildTeamCallRows(calls, names, leadsByPhone(leads));
  return {
    zadarma: getZadarmaConfig().ready,
    sync: zadarmaSyncState(),
    people: [...names.entries()].map(([extension, who]) => ({ extension, who })),
    totals: teamCallTotalsFromGroups(
      all.map((group) => ({
        internal_number: group.internal_number,
        calls: group._count._all,
        talks: talks.find((talk) => talk.internal_number === group.internal_number)?._count._all ?? 0,
        seconds: group._sum.duration_seconds ?? 0,
      })),
      names,
    ),
    total: all.reduce((sum, group) => sum + group._count._all, 0),
    items: rows,
  };
}
