import type { CrmCalendar, CrmBalances, CrmProjectsBoard } from "./types";
import { calendarTitle, isTentative } from "./calendar";

export type WorkRow = { id: string; client: string; number: string; reason: string; day?: string; time?: string; tentative?: boolean };
const pacificDay = new Intl.DateTimeFormat("en-CA", { timeZone:"America/Los_Angeles", year:"numeric", month:"2-digit", day:"2-digit" });
function dayOf(value?: string) {
  if (!value) return "";
  if (/^\d{4}-\d\d-\d\d$/.test(value)) return value;
  return Number.isFinite(Date.parse(value)) ? pacificDay.format(new Date(value)) : "";
}

// Operational queues use today's project board and the very same dated events as the calendar.
// A tentative electrical job does not imply that the film installation has been scheduled.
export function currentWork(board: Pick<CrmProjectsBoard, "columns">, calendar: Pick<CrmCalendar,"today"|"to"|"events">, review: CrmBalances["review"]) {
  const { today, to } = calendar;
  const checks = new Map<string,WorkRow>(review.map(row => [row.id, { ...row }]));
  function check(row: WorkRow) {
    const prior = checks.get(row.id);
    if (!prior) checks.set(row.id, row);
    else if (!prior.reason.includes(row.reason)) prior.reason += " · " + row.reason;
  }
  const visits: WorkRow[] = [];
  const waiting: WorkRow[] = [];
  const seen = new Set<string>();
  const scheduled = new Set<string>();
  const cards = new Map(board.columns.flatMap(column => column.cards.map(card => [card.id, card] as const)));
  for (const event of calendar.events) {
    const tentative = isTentative(event);
    if (event.day < today || event.day > to || seen.has(event.id) || (event.kind === "task" && !tentative)) continue;
    seen.add(event.id);
    if (event.kind === "install" && !tentative && event.workKind !== "electric") scheduled.add(event.projectId);
    const label = calendarTitle(event) || event.kind;
    visits.push({ id:event.projectId, client:event.client || event.number || "Календарь", number:event.number,
      day:event.day, time:event.time, tentative, reason:[label, event.people].filter(Boolean).join(" · ") });
  }
  visits.sort((a,b) => (a.day! + (a.time || "00:00")).localeCompare(b.day! + (b.time || "00:00")));
  for (const card of cards.values()) {
    const { id, number, client, stageCode, tagIds = [] } = card;
    if (card.workDone || ["archived","cancelled","canceled","lost"].includes(stageCode || "")) continue;
    const identity = { id, number, client };
    if (card.externalReview) check({ ...identity, reason:"Сверить услугу и сумму с принятым КП Tint Wiz" });
    else if (card.paid > 0 && ["new","consultation_scheduled","measurement_done","proposal_sent"].includes(stageCode || "")) {
      check({ ...identity, reason:"Есть поступление до принятия КП. Проверить этап и оплату" });
    }
    const measure = dayOf(card.measurementAt);
    if (stageCode === "measurement_scheduled" && (!measure || measure < today)) {
      check({ ...identity, reason: card.measured ? "Есть факт замера. Сверить этап проекта" : measure ? "Дата замера прошла. Проверить результат" : "У замера нет даты", day:measure });
    }
    if (scheduled.has(id) || dayOf(card.installationAt) >= today) continue;
    const reason = tagIds.includes("await_glass") ? "Ждём стекло для замера"
      : tagIds.includes("await_site") ? "Ждём доступ на объект"
      : tagIds.includes("await_install_date") ? "Согласовать дату монтажа"
      : card.paid > 0 && !checks.has(id) ? card.material?.stage || "Есть поступление. Уточнить следующий выезд" : "";
    if (reason) waiting.push({ ...identity, reason });
  }
  return { today, to, visits, waiting, review:[...checks.values()] };
}
