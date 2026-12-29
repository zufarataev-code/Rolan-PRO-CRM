import { ROLE_CODES } from "@/lib/auth/constants";
import { prisma } from "@/lib/db";
import { countMoney, dayRow, marksOf, ownWorkspace, readTeamWorkspace } from "./cabinet";
import { addDays, dateInZone, weekEarned, weekStartOf } from "./ledger";
import { reviewDay, type PressResult } from "./press";
import { loadSiteSteps } from "./site-store";
import { autoCloseEnabled, autoCloseStaleDays, saveAutoClose } from "./auto-close";
import { DAY_ZONE, PAPERS, dateColumn, forgottenDays, loadDays, loadPapers, loadTerms, weekMoney, workDate } from "./store";

type Row = Record<string, unknown>;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const refuse = (status: number, code: string, message: string): PressResult => ({ ok: false, status, code, message });

/**
 * The owner's side of the installer's day: who does what now, the days that need his word, the week's hours and money.
 * A manager gets only the first part: where the crew is. Pay, papers and terms are the owner's.
 */
export async function teamDays(options: { owner: boolean; week?: string | null; preview?: boolean; now?: Date }) {
  const now = options.now ?? new Date();
  const today = dateInZone(now, DAY_ZONE);
  const week = weekStartOf(options.week && DATE.test(options.week) && options.week <= today ? options.week : today);
  const team = await readTeamWorkspace(Boolean(options.preview));
  if (!team) return null;
  const members = team.members.filter((member) => member.isActive && member.roles.includes(ROLE_CODES.INSTALLER));
  const ids = members.map((member) => member.userId);
  const from = [week, addDays(today, -35)].sort()[0];
  await autoCloseStaleDays(ids, now);
  const [days, terms, papers, sites] = await Promise.all([
    loadDays(ids, from, today, now), loadTerms(ids), loadPapers(ids, now), loadSiteSteps({ since: week, until: addDays(week, 7) }),
  ]);
  const installers = members.map((member) => {
    const own = days.get(member.userId)!;
    const current = own.get(workDate(own, now))?.summary;
    const last = current?.segments.at(-1);
    const status = {
      open: Boolean(current?.open), startedAt: current?.startedAt ?? null, endedAt: current?.endedAt ?? null, activity: current?.activity ?? null,
      since: current?.activitySince ?? null, order: last?.orderLabel ?? null, minutes: current?.paidMinutes ?? 0, windows: current?.windows ?? 0,
    };
    if (!options.owner) return { userId: member.userId, name: member.fullName, status };
    const inWeek = [...own.entries()].filter(([date]) => date >= week && date <= addDays(week, 6)).sort((a, b) => a[0].localeCompare(b[0]));
    const workspace = ownWorkspace(team.payload, team.members, member.userId);
    const money = countMoney(workspace, week, { from: week, to: addDays(week, 6) });
    const earned = "error" in money ? weekEarned([], []) : weekEarned(money.objects, money.pay.extras);
    const forgotten = forgottenDays(own, today);
    return {
      userId: member.userId, name: member.fullName, status,
      disputed: [...own.entries()].filter(([date, day]) => day.disputed || forgotten.includes(date) || day.reviews.some((review) => review.status === "pending")).sort((a, b) => b[0].localeCompare(a[0])).map(([date, day]) => ({
        date, warnings: day.summary.warnings, row: dayRow(day.summary), marks: marksOf(day), forgotten: forgotten.includes(date),
        reviews: day.reviews.filter((review) => review.status === "pending"),
      })),
      weekDays: inWeek.map(([, day]) => dayRow(day.summary)),
      money: weekMoney(inWeek.map(([, day]) => day.summary), earned.objects, terms.get(member.userId)!, week, today),
      share: earned.total, extras: earned.extras, extrasWait: earned.waits, rating: workspace.ratings, papers: papers.get(member.userId)!, terms: terms.get(member.userId)!,
    };
  });
  const names = new Map(team.members.map((member) => [member.userId, member.fullName]));
  return { week, today, owner: options.owner, autoClose: await autoCloseEnabled(), installers, sites: sites.map(({ userId, ...site }) => ({ ...site, by: names.get(userId) ?? "" })) };
}

async function isInstaller(userId: unknown) {
  if (typeof userId !== "string" || !/^[0-9a-f-]{36}$/i.test(userId)) return false;
  return (await prisma.user.count({ where: { user_id: userId, user_accesses: { some: { is_active: true, role: { code: ROLE_CODES.INSTALLER } } } } })) > 0;
}

/** Everything here is written by the owner's hand and keeps who and when. */
export async function ownerAct(actorId: string, body: Row, now = new Date()): Promise<PressResult> {
  if (body.action === "auto_close") {
    const saved = await saveAutoClose(body.on !== false, actorId);
    return saved ? { ok: true } : refuse(409, "revision_conflict", "CRM изменилась. Нажми ещё раз.");
  }
  if (body.action === "decide") {
    const decision = body.decision === "approved" ? "approved" : body.decision === "declined" ? "declined" : null;
    if (!decision || typeof body.review_id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.review_id)) return refuse(400, "invalid_decision", "Не понял решение.");
    const saved = await prisma.installerDayReview.updateMany({ where: { day_review_id: body.review_id, status: "pending" }, data: { status: decision, decided_by: actorId, decided_at: now } });
    return saved.count ? { ok: true } : refuse(409, "already_decided", "По этой просьбе уже есть решение.");
  }
  if (!(await isInstaller(body.user_id))) return refuse(404, "installer_not_found", "Монтажник не найден.");
  const userId = String(body.user_id);
  if (body.action === "review") {
    return reviewDay({ userId, actorId, byOwner: true, date: body.date, kind: body.kind, at: body.at, until: body.until, reason: body.reason }, now);
  }
  if (body.action === "terms") {
    const rate = Number(body.hourly_rate), hours = Number(body.weekly_hours), startsOn = String(body.starts_on ?? "");
    if (!(rate > 0 && rate <= 500)) return refuse(400, "invalid_rate", "Укажи ставку за час.");
    if (!(hours >= 0 && hours <= 40)) return refuse(400, "invalid_hours", "Гарантия за неделю от 0 до 40 часов.");
    // Pay is counted by whole weeks, so new terms start on a Monday.
    if (!DATE.test(startsOn) || weekStartOf(startsOn) !== startsOn) return refuse(400, "invalid_date", "Условия начинаются с понедельника.");
    if (startsOn < weekStartOf(dateInZone(now, DAY_ZONE))) return refuse(400, "invalid_date", "Прошлые недели уже посчитаны. Выбери эту неделю или следующую.");
    const data = { hourly_rate: rate, weekly_hours: hours, created_by: actorId };
    await prisma.installerPayTerm.upsert({ where: { user_id_starts_on: { user_id: userId, starts_on: dateColumn(startsOn) } }, create: { user_id: userId, starts_on: dateColumn(startsOn), ...data }, update: data });
    return { ok: true };
  }
  if (body.action === "paper") {
    const paper = PAPERS.find((item) => item.code === body.paper);
    if (!paper) return refuse(400, "invalid_paper", "Не понял, какой документ.");
    const year = paper.yearly ? Number(dateInZone(now, DAY_ZONE).slice(0, 4)) - 1 : 0;
    const data = { status: body.done === true ? "done" : "missing", marked_by: actorId, marked_at: now };
    await prisma.installerPaperMark.upsert({ where: { user_id_paper_tax_year: { user_id: userId, paper: paper.code, tax_year: year } }, create: { user_id: userId, paper: paper.code, tax_year: year, ...data }, update: data });
    return { ok: true };
  }
  return refuse(400, "invalid_action", "Не понял действие.");
}

