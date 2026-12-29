import { runCrmEngine } from "@/features/crm-shell/engine";
import { createFieldWorkspace } from "@/features/legacy-crm/field-workspace";
import { serviceSolutionsForViewer } from "@/features/legacy-crm/service-solutions";
import { readWorkspaceShared } from "@/features/legacy-crm/workspace-read";
import { applyEmployeeDirectory, loadDirectoryMembers, type DirectoryMember } from "@/features/team/directory";
import { ROLE_CODES } from "@/lib/auth/constants";
import { DAY_ACTIVITIES, addDays, dateInZone, objectHours, summarizeDay, weekEarned, weekStartOf, zonedInstant, type DaySummary, rangeDates, startHours, type DayRange } from "./ledger";
import type { PressPlaces } from "./press";
import { loadSiteSteps } from "./site-store";
import { autoCloseEnabled, autoCloseStaleDays } from "./auto-close";
import { DAY_ZONE, forgottenDays, loadDays, loadPapers, loadTerms, weekMoney, workDate, type StoredDay } from "./store";

type Row = Record<string, unknown>;
const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.filter((item): item is Row => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : []);

/** One installer's own workspace: the same cut the CRM page gets. No client prices, no pay of others, no projects of others. */
export type OwnWorkspace = { payload: Row; legacyUserIds: string[]; ratings: { average: number | null; count: number; redone: number } };

export async function readTeamWorkspace(preview = false) {
  const workspace = await readWorkspaceShared();
  if (!workspace) return null;
  const payload = workspace.payload as Row;
  const members = await loadDirectoryMembers(payload.users ?? [], { persist: !preview });
  return { payload, members };
}

export function ownWorkspace(source: Row, members: readonly DirectoryMember[], userId: string): OwnWorkspace {
  // A person with two roles is asked here only as an installer.
  const asInstaller = members.map((member) => (member.userId === userId ? { ...member, roles: [ROLE_CODES.INSTALLER] } : member)) as DirectoryMember[];
  const legacyUserIds = members.find((member) => member.userId === userId)?.legacyUserIds ?? [];
  const field = createFieldWorkspace(applyEmployeeDirectory(source, asInstaller), [ROLE_CODES.INSTALLER], legacyUserIds) as Row;
  const payload = serviceSolutionsForViewer(field as never, false, legacyUserIds, legacyUserIds) as Row;
  const mine = new Set(rows(payload.orders).filter((order) => Array.isArray(order.installerIds) && order.installerIds.some((id) => legacyUserIds.includes(String(id)))).map((order) => String(order.id)));
  // Only the stars and their number leave: who wrote a review and what it says stays with the owner.
  const stars = rows(source.reviews).filter((item) => mine.has(String(item.orderId))).map((item) => Number(item.rating)).filter((value) => value >= 1 && value <= 5);
  const redone = rows(source.orders).filter((order) => mine.has(String(order.id)))
    .reduce((sum, order) => sum + rows(order.complaints).filter((claim) => !claim.archived).length, 0);
  return { payload, legacyUserIds, ratings: { average: stars.length ? Math.round((stars.reduce((sum, value) => sum + value, 0) / stars.length) * 10) / 10 : null, count: stars.length, redone } };
}

export function placesOf(own: OwnWorkspace): PressPlaces {
  const settings = (own.payload.settings ?? {}) as Row;
  return { orders: rows(own.payload.orders), clients: rows(own.payload.clients), warehouse: String(settings.officeAddress || "") };
}

export type CabinetObject = {
  id: string; number: string; client: string; address: string; status: string; at: string; services: string[];
  windows: number; windowsDone: number; rooms: string[]; sqft: number; access: string;
  closed?: boolean; amount?: number; doneAt?: string;
  /** A service with its count, or a row that only has a sum and a note (the visit minimum, the road). */
  lines?: { name: string; amount: number; note?: string; films?: string[]; qty?: number; unit?: string; rate?: number; coef?: number; crew?: number; total?: number; manual?: boolean }[];
  take?: { name: string; rollInches: number; feet: number; windows: number; sqft: number; ok: boolean; other: boolean }[];
};
/** One amount that is not a service on an object, with what it is for. `parts` is a salary by calendar months. */
export type CabinetExtra = {
  kind: string; label: string; amount: number; waits: boolean; why: string; object: string; address?: string; date: string; cash?: boolean;
  minimum?: number; piece?: number; soon?: number; parts?: { from: string; to: string; days: number; monthDays: number; monthly: number; amount: number }[];
};
export type CabinetMoney = {
  pay: { due: number; paid: number; pending: number; balance: number; carry: number; extras: CabinetExtra[]; waiting: unknown };
  objects: CabinetObject[]; worked?: CabinetObject[]; history: CabinetObject[]; historyTotal: number; upcoming: CabinetObject[];
  lessons: { title: string; outcome: string; checklist: string[] }[];
};

function border(date: string, clock: string) {
  const instant = zonedInstant(date, clock, DAY_ZONE);
  if (!instant) throw new Error(`Not a day: ${date} ${clock}`);
  return instant;
}
const lastMoment = (date: string) => new Date(Date.parse(border(addDays(date, 1), "00:00")) - 1).toISOString();

export function countMoney(own: OwnWorkspace, week: string, period: { from: string; to: string }, all = false): CabinetMoney | { error: string } {
  return runCrmEngine<CabinetMoney | { error: string }>(own.payload, { legacyUserIds: own.legacyUserIds, role: "installer", timeZone: DAY_ZONE }, {
    model: "installerCabinet", week, from: border(week, "00:00"), to: lastMoment(addDays(week, 6)),
    historyFrom: border(period.from, "00:00"), historyTo: lastMoment(period.to), historyAll: all,
  });
}

/** What the day screen needs after every press: quick, without the pay calculation. */
export async function dayPart(userId: string, now = new Date()) {
  const today = dateInZone(now, DAY_ZONE);
  await autoCloseStaleDays([userId], now);
  const team = await readTeamWorkspace();
  const orderIds = team ? rows(ownWorkspace(team.payload, team.members, userId).payload.orders).map((order) => String(order.id ?? "")).filter(Boolean) : [];
  const [byUser, site] = await Promise.all([loadDays([userId], addDays(today, -14), today, now), loadSiteSteps({ orderIds, since: addDays(today, -45) })]);
  const days = byUser.get(userId)!;
  const date = workDate(days, now);
  const current = days.get(date);
  const week = weekStartOf(date);
  const inWeek = [...days.entries()].filter(([day]) => day >= week).map(([, item]) => item.summary);
  return {
    date, now: now.toISOString(),
    startHours: startHours(),
    autoClose: await autoCloseEnabled(),
    day: current?.summary ?? summarizeDay(date, [], { now, timeZone: DAY_ZONE }),
    marks: marksOf(current),
    canUndo: Boolean(current?.events.length === 1 && now.getTime() - Date.parse(current.events[0].at) <= 600_000 && !current.summary.endedAt),
    weekMinutes: inWeek.reduce((sum, day) => sum + day.paidMinutes, 0),
    forgotten: forgottenDays(days, date),
    autoClosed: [...days.entries()].filter(([, item]) => item.summary.warnings.some((warning) => warning.code === "auto_closed") && !item.summary.confirmed).map(([day]) => day),
    corrections: correctionsOf(days),
    site: Object.fromEntries(site.map((item) => [item.orderId, item.steps])),
  };
}

export function marksOf(day: StoredDay | undefined) {
  return (day?.events ?? []).map((event) => ({
    id: event.id, kind: event.kind, at: event.at, activity: event.activity, order: event.orderLabel, note: event.note, purpose: event.purpose, miles: event.miles,
    awayMiles: event.awayMiles, placed: event.latitude != null, latitude: event.latitude, longitude: event.longitude,
  }));
}

function correctionsOf(days: Map<string, StoredDay>) {
  return [...days.entries()].flatMap(([date, item]) => item.reviews.filter((review) => review.kind !== "confirm").map((review) => ({ date, ...review })))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 12);
}

export const dayRow = (day: DaySummary) => ({
  date: day.date, startedAt: day.startedAt, endedAt: day.endedAt, open: day.open, paidMinutes: day.paidMinutes, minutes: day.minutes, tripMiles: day.tripMiles, trips: day.trips, confirmed: day.confirmed,
});

export async function cabinetPart(own: OwnWorkspace, userId: string, options: { week?: string | null; range?: DayRange; offset?: number; now?: Date }) {
  const now = options.now ?? new Date();
  const today = dateInZone(now, DAY_ZONE);
  const week = weekStartOf(options.week && /^\d{4}-\d{2}-\d{2}$/.test(options.week) && options.week <= today ? options.week : today);
  const range = options.range ?? "week";
  const period = rangeDates(range, options.offset ?? 0, today);
  const [daysByUser, termsByUser, papersByUser] = await Promise.all([
    loadDays([userId], period.from < week ? period.from : week, period.to > addDays(week, 6) ? period.to : addDays(week, 6), now),
    loadTerms([userId]), loadPapers([userId], now),
  ]);
  const days = [...daysByUser.get(userId)!.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, item]) => ({ date, ...item }));
  const money = countMoney(own, week, period, range === "all");
  if ("error" in money) return money;
  const weekDays = days.filter((day) => day.date >= week && day.date <= addDays(week, 6));
  // The share of the week includes objects that still wait for the client's act: the work itself is done.
  const { total: share, objects: ownObjects } = weekEarned(money.objects, money.pay.extras);
  const counted = weekMoney(weekDays.map((day) => day.summary), ownObjects, termsByUser.get(userId)!, week, today);
  const past = days.filter((day) => day.date >= period.from && day.date <= period.to).map((day) => day.summary);
  const minutes = Object.fromEntries(DAY_ACTIVITIES.map((key) => [key, past.reduce((sum, day) => sum + day.minutes[key], 0)])) as DaySummary["minutes"];
  const paidMinutes = past.reduce((sum, day) => sum + day.paidMinutes, 0);
  return {
    week, today, range, period,
    pay: { ...money.pay, share, objects: money.objects, worked: money.worked ?? [], ...counted, time: objectHours(weekDays.map((day) => day.summary)) },
    weekDays: weekDays.map((day) => dayRow(day.summary)),
    stats: {
      paidMinutes, minutes, days: past.map(dayRow), earned: money.historyTotal,
      objects: money.history.length, sqft: Math.round(money.history.reduce((sum, item) => sum + (item.sqft || 0), 0)),
      perHour: paidMinutes >= 60 && money.historyTotal > 0 ? Math.round((money.historyTotal / (paidMinutes / 60)) * 100) / 100 : null,
    },
    history: money.history, upcoming: money.upcoming, lessons: money.lessons, rating: own.ratings, papers: papersByUser.get(userId)!,
  };
}
