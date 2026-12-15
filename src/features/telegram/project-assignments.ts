import { clip, formatVisit, MAX_EVENTS_PER_SAVE, stripMoney } from "@/features/push/events";
import { projectDestination } from "@/lib/auth/project-destination";

import { personalTelegramChat, telegramEscape, telegramTeam } from "./core";

type Row = Record<string, unknown>;
type Visits = Map<string, Set<string>>;
const CLOSED = new Set(["installation_done", "act_signed", "payment_received", "completed", "review_received", "cancelled", "canceled", "lost"]);

function rows(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter((item): item is Row => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];
}

function visitTime(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function visitLabel(time: string) {
  // Date/time inputs in the CRM also store LA wall time without an offset.
  const local = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2})(?::\d{2})?)?$/.exec(time);
  if (local) return `${local[3]}.${local[2]}.${local[1]}${local[4] ? " " + local[4] : ""}`;
  return formatVisit(time);
}

function installationVisits(order: Row): Visits {
  const visits: Visits = new Map();
  for (const plan of rows(order.serviceSchedules)) {
    if (!Array.isArray(plan.installerIds)) continue;
    for (const id of plan.installerIds) {
      const times = visits.get(id) ?? new Set();
      times.add(visitTime(plan.installationAt));
      visits.set(id, times);
    }
  }
  for (const id of Array.isArray(order.installerIds) ? order.installerIds : []) {
    if (!visits.has(id)) visits.set(id, new Set([visitTime(order.installationAt)]));
  }
  return visits;
}

function upcoming(time: string, now: number) {
  const parsed = Date.parse(time);
  return !Number.isFinite(parsed) || parsed >= now - 24 * 60 * 60 * 1000;
}

export function projectAssignmentNotices(before: Row, after: Row, appUrl: string, now = Date.now()) {
  if (!URL.canParse(appUrl)) return [];
  const base = new URL(appUrl);
  if (base.protocol !== "https:") return [];
  const old = new Map(rows(before.orders).map((order) => [order.id, order]));
  const archived = new Set(rows(before.archivedOrders).map((order) => order.id));
  const chats = new Map(telegramTeam(after)
    .filter(personalTelegramChat)
    .map((user) => [user.id, user.telegramChatId]));
  const notices: Array<{ chat: string; html: string }> = [];
  for (const order of rows(after.orders)) {
    const destination = projectDestination(order.id);
    if (!destination || CLOSED.has(String(order.status)) || archived.has(order.id) || order.quickProjectImportedCompleted === true) continue;
    const previous = old.get(order.id) ?? {};
    const url = new URL(destination, base.origin).href;
    const project = telegramEscape(clip(stripMoney(String(order.number || "Проект")), 80));
    const seen = new Set<string>();
    const add = (id: unknown, label: string, times: string[]) => {
      const chat = chats.get(String(id));
      const key = JSON.stringify([chat, label, times]);
      if (!chat || seen.has(key)) return;
      seen.add(key);
      const labels = times.map(visitLabel).filter(Boolean);
      const date = labels.length ? `\n${telegramEscape(labels.slice(0, 8).join(" · "))} (Лос-Анджелес)` : "\nВремя уточняется в CRM.";
      notices.push({ chat, html: `🔔 <b>${label}</b>\n${project}${date}\n<a href="${telegramEscape(url)}">Открыть заказ в кабинете</a>` });
    };

    const measurement = visitTime(order.measurementAt);
    const newMeasurer = order.measurerId !== previous.measurerId;
    if (order.measurerId && upcoming(measurement, now)
      && (newMeasurer || measurement !== visitTime(previous.measurementAt))) {
      add(order.measurerId, newMeasurer ? "Вам назначен замер" : "Время замера изменилось", [measurement]);
    }

    const beforeInstalls = installationVisits(previous);
    for (const [id, times] of installationVisits(order)) {
      const prior = beforeInstalls.get(id);
      const scheduled = [...times].filter((time) => upcoming(time, now)).sort();
      if (scheduled.length && (!prior || prior.size !== times.size || [...times].some((time) => !prior.has(time)))) {
        add(id, prior ? "График монтажа изменился" : "Вам назначен монтаж", scheduled);
      }
    }
  }
  // Historical imports and mass edits use the same guard as existing assignment pushes.
  return notices.length > MAX_EVENTS_PER_SAVE ? [] : notices;
}
