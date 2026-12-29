import { sendTelegramMessage, getTelegramSummary, getTelegramToken } from "@/features/telegram/service";
import { telegramChatsOf, telegramNotice } from "@/features/telegram/core";
import { prisma } from "@/lib/db";

import {
  findOrder, orderPerformers, performerPlan, sheetState, visitWhen, workOrderNotices, workOrderNoticeText, workOrderSheet,
  type SheetState, type WorkOrderNotice, type WorkOrderSheet,
} from "./model";
import { readWorkOrderToken, workOrderToken, workOrderUrl } from "./token";

type Row = Record<string, unknown>;

/** The tests put their own workspace and their own bot here, so no check can write to a real person. */
export type WorkOrderDeps = {
  payload: () => Promise<Row | null>;
  ready: () => Promise<boolean>;
  send: (chatId: string, html: string, extra: Row) => Promise<{ ok: boolean; error?: string }>;
};
const live: WorkOrderDeps = {
  payload: async () => {
    const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true } });
    const raw = workspace?.payload;
    return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Row) : null;
  },
  ready: async () => Boolean(await getTelegramToken()),
  send: async (chatId, html, extra) => {
    const result = await sendTelegramMessage(chatId, html, extra);
    return result.ok ? { ok: true } : { ok: false, error: result.error };
  },
};

/* ---------- the performer's link ---------- */

export type PublicWorkOrder = { state: SheetState; sheet: WorkOrderSheet | null };

/** Read from the project at every opening, so the link always shows the current date, crew and sizes. */
export async function getPublicWorkOrder(token: string, deps: WorkOrderDeps = live, now = Date.now()): Promise<PublicWorkOrder | null> {
  const ids = readWorkOrderToken(token);
  if (!ids) return null;
  const payload = await deps.payload();
  const order = findOrder(payload, ids.orderId);
  if (!payload || !order) return { state: "closed", sheet: null };
  const sheet = workOrderSheet(payload, order, ids.performerKey);
  const state = sheetState(payload, order, sheet, now);
  // A closed sheet carries nothing out: neither the address nor the client.
  return { state, sheet: state === "open" ? sheet : null };
}

/* ---------- the office's list of performers ---------- */

export async function listWorkOrderPerformers(orderId: string, deps: WorkOrderDeps = live, now = Date.now()) {
  const payload = await deps.payload();
  const order = findOrder(payload, orderId);
  if (!payload || !order) return null;
  const ready = await deps.ready();
  return {
    botReady: ready,
    bot: deps === live && ready ? (await getTelegramSummary()).bot : null,
    performers: orderPerformers(payload, order).map((person) => {
      const sheet = workOrderSheet(payload, order, person.key);
      const token = workOrderToken(orderId, person.key);
      return {
        key: person.key, name: person.name, kind: person.kind,
        linked: person.kind === "employee" && telegramChatsOf(payload, [person.key]).length > 0,
        state: sheetState(payload, order, sheet, now),
        services: (sheet?.services ?? []).flatMap((service) => service.visits.map((visit) => ({ name: visit.title || service.name, when: visitWhen(visit.at, visit.endsAt) }))),
        url: workOrderUrl(orderId, person.key), pdf: token ? pdfPath(token) : null,
      };
    }),
  };
}

const pdfPath = (token: string) => `/api/public/work-orders/${token}/pdf`;

/* ---------- the bot ---------- */

function message(sheet: WorkOrderSheet, title: string) {
  const url = workOrderUrl(sheet.orderId, sheet.performer.key);
  if (!url) return null;
  const token = workOrderToken(sheet.orderId, sheet.performer.key)!;
  return {
    html: telegramNotice(title, `${workOrderNoticeText(sheet)}\n\nРазмеры и всё по объекту: в заказ-наряде по кнопке.`),
    extra: { reply_markup: { inline_keyboard: [[{ text: "Открыть заказ-наряд", url }], [{ text: "Скачать PDF", url: `${new URL(url).origin}${pdfPath(token)}` }]] } },
  };
}

/** «Отправить в бот»: the office sends the person's own sheet once more, by hand. */
export async function sendWorkOrder(orderId: string, performerKey: string, deps: WorkOrderDeps = live, now = Date.now()) {
  const payload = await deps.payload();
  const order = findOrder(payload, orderId);
  const sheet = payload && order ? workOrderSheet(payload, order, performerKey) : null;
  if (!payload || !order || !sheet) return { ok: false as const, message: "На этом проекте у человека сейчас нет работ. Сохраните проект и попробуйте снова." };
  const state = sheetState(payload, order, sheet, now);
  if (state === "not_confirmed") return { ok: false as const, message: "Монтаж ещё не подтверждён. Нажмите «Подтвердить монтаж», и заказ-наряд уйдёт сам." };
  if (state !== "open") return { ok: false as const, message: "Работа по этому проекту уже закрыта." };
  if (sheet.performer.kind !== "employee") return { ok: false as const, message: "Подрядчика в боте нет. Отправьте ему ссылку." };
  if (!(await deps.ready())) return { ok: false as const, message: "Бот не подключён: Настройки → Telegram." };
  const [chat] = telegramChatsOf(payload, [performerKey]);
  if (!chat) return { ok: false as const, message: `${sheet.performer.name}: бот ещё не подключён. Нужно открыть бота и нажать «Отправить мой номер».` };
  const note = message(sheet, "Заказ-наряд");
  const result = note ? await deps.send(chat, note.html, note.extra) : { ok: false, error: "нет ссылки" };
  return result.ok ? { ok: true as const } : { ok: false as const, message: `Telegram не принял сообщение: ${result.error ?? "ошибка"}` };
}

/** The office is still picking people and hours: the bot waits for the last save before it writes. */
export const NOTICE_DELAY_MS = 45 * 1000;
const waiting = new Map<string, { notice: WorkOrderNotice; timer: ReturnType<typeof setTimeout> }>();

/** Reads the project again and tells the person what stands there now. Returns whether a message left. */
export async function deliverWorkOrderNotice(notice: WorkOrderNotice, deps: WorkOrderDeps = live, now = Date.now()) {
  if (!(await deps.ready())) return false;
  const payload = await deps.payload();
  const order = findOrder(payload, notice.orderId);
  const plan = payload ? performerPlan(payload, order, notice.performerKey, now) : null;
  // Taken off again, or put back to what the person already knows: nothing to say.
  if (!payload || !order || !plan || plan === notice.was) return false;
  const sheet = workOrderSheet(payload, order, notice.performerKey);
  if (!sheet || sheetState(payload, order, sheet, now) !== "open") return false;
  const [chat] = telegramChatsOf(payload, [notice.performerKey]);
  if (!chat) return false;
  const note = message(sheet, notice.was ? "График монтажа изменился" : "Вам назначен монтаж");
  if (!note) return false;
  const result = await deps.send(chat, note.html, note.extra);
  if (!result.ok) console.error("[work-orders] bot notice failed", result.error);
  return result.ok;
}

/**
 * Called after the CRM saved: whoever was put on a service, or whose service has moved, gets a link to their own
 * sheet from the bot. Never throws and is not awaited by the save.
 */
export function workOrdersAfterSave(before: unknown, after: unknown, delayMs = NOTICE_DELAY_MS) {
  try {
    for (const notice of workOrderNotices(before, after)) {
      const key = `${notice.orderId}|${notice.performerKey}`;
      const earlier = waiting.get(key);
      if (earlier) clearTimeout(earlier.timer);
      const timer = setTimeout(() => {
        waiting.delete(key);
        void deliverWorkOrderNotice(item).catch((error) => console.error("[work-orders] bot notice failed", error instanceof Error ? error.message : error));
      }, delayMs);
      // Several saves in a row are one message, compared with what the person knew before the first of them.
      const item = earlier ? { ...notice, was: earlier.notice.was } : notice;
      timer.unref?.();
      waiting.set(key, { notice: item, timer });
    }
  } catch (error) {
    console.error("[work-orders] save hook failed", error instanceof Error ? error.message : error);
  }
}
