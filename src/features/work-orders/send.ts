import { telegramChatsOf, telegramNotice } from "@/features/telegram/core";
import { getTelegramToken, sendTelegramMessage } from "@/features/telegram/service";
import { prisma } from "@/lib/db";

import { assignedInstallerIds, issueWorkOrders, readWorkOrderIssue, workOrderAutoSendOn, WORK_ORDER_LIVE_STATUSES } from "./issue";
import { updateWorkOrderWorkspace } from "./workspace";

type Row = Record<string, unknown>;

export type WorkOrderSendDeps = {
  payload: () => Promise<Row | null>;
  save: (payload: Row) => Promise<void>;
  ready: () => Promise<boolean>;
  send: (chatId: string, html: string) => Promise<{ ok: boolean; error?: string }>;
  now?: () => string;
};

const live: WorkOrderSendDeps = {
  payload: async () => {
    const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true } });
    const raw = workspace?.payload;
    return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Row) : null;
  },
  save: async (snapshot) => {
    const saved = await updateWorkOrderWorkspace((current) => {
      const have = new Set(rows(current.notifications).map((notice) => String(notice.id ?? "")));
      const notifications = rows(current.notifications);
      for (const notice of rows(snapshot.notifications)) {
        if (!have.has(String(notice.id ?? ""))) notifications.push(notice);
      }
      current.notifications = notifications;
      const nextOrders = new Map(rows(snapshot.orders).map((order) => [String(order.id ?? ""), order]));
      for (const order of rows(current.orders)) {
        const next = nextOrders.get(String(order.id ?? ""));
        if (next?.workOrder) order.workOrder = next.workOrder;
      }
    });
    if (!saved) throw new Error("CRM data changed while the work order was being sent.");
  },
  ready: async () => Boolean(await getTelegramToken()),
  send: async (chatId, html) => {
    const result = await sendTelegramMessage(chatId, html);
    return result.ok ? { ok: true } : { ok: false, error: result.error };
  },
};

function rows(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter((item): item is Row => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];
}

function findOrder(payload: Row | null, orderId: string) {
  return rows(payload?.orders).find((order) => String(order.id ?? "") === orderId) ?? null;
}

function noticeId() {
  return `wo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function workOrderLink(orderId: string) {
  const origin = String(process.env.APP_URL || "").replace(/\/$/, "");
  return origin ? `${origin}/legacy-crm#/order/${orderId}` : `#/order/${orderId}`;
}

function messageText(order: Row, version: number) {
  const number = String(order.number || order.id || "");
  const when = String(order.installationAt || "");
  return telegramNotice(
    "Заказ-наряд",
    `${number}\nВерсия ${version}${when ? `\nВыезд: ${when}` : ""}\nОткройте «Сегодня» → «Наряд» в CRM.\n${workOrderLink(String(order.id || ""))}`,
  );
}

function addCabinetNotice(payload: Row, userId: string, order: Row, version: number, at: string) {
  const notifications = rows(payload.notifications);
  notifications.push({
    id: noticeId(),
    userId,
    title: "Заказ-наряд",
    body: `${String(order.number || "")} · версия ${version}. Откройте «Наряд» в «Сегодня».`,
    link: `#/order/${String(order.id || "")}`,
    readAt: null,
    createdAt: at,
    kind: "work_order",
    orderId: String(order.id || ""),
  });
  payload.notifications = notifications;
}

export type WorkOrderSendResult = {
  ok: boolean;
  message: string;
  cabinet: number;
  telegram: number;
  skipped: string[];
};

/** Manual send from the owner or a manager, and the automatic send when the toggle is on. */
export async function sendWorkOrderToInstallers(orderId: string, deps: WorkOrderSendDeps = live): Promise<WorkOrderSendResult> {
  const payload = await deps.payload();
  if (payload) issueWorkOrders(payload, payload);
  const order = findOrder(payload, orderId);
  if (!payload || !order) return { ok: false, message: "Проект не найден.", cabinet: 0, telegram: 0, skipped: [] };
  if (!WORK_ORDER_LIVE_STATUSES.has(String(order.status || ""))) {
    return { ok: false, message: "Сначала подтвердите монтаж.", cabinet: 0, telegram: 0, skipped: [] };
  }
  const issue = readWorkOrderIssue(order);
  if (!issue) return { ok: false, message: "Заказ-наряд ещё не создан. Подтвердите монтаж.", cabinet: 0, telegram: 0, skipped: [] };
  const installerIds = assignedInstallerIds(order);
  if (!installerIds.length) return { ok: false, message: "Назначьте монтажников.", cabinet: 0, telegram: 0, skipped: [] };

  const at = deps.now?.() || new Date().toISOString();
  const skipped: string[] = [];
  let telegram = 0;
  const botReady = await deps.ready();
  for (const userId of installerIds) {
    addCabinetNotice(payload, userId, order, issue.version, at);
    const [chat] = telegramChatsOf(payload, [userId]);
    if (!chat) {
      skipped.push(userId);
      continue;
    }
    if (!botReady) {
      skipped.push(userId);
      continue;
    }
    const result = await deps.send(chat, messageText(order, issue.version));
    if (result.ok) telegram += 1;
    else skipped.push(userId);
  }
  order.workOrder = { ...issue, sentVersion: issue.version, sentAt: at };
  await deps.save(payload);
  const cabinet = installerIds.length;
  const message = telegram
    ? `Заказ-наряд отправлен: кабинет ${cabinet}, бот ${telegram}.`
    : `Заказ-наряд появился в кабинете монтажника (${cabinet}). Бот не доставил сообщение.`;
  return { ok: true, message, cabinet, telegram, skipped };
}

/** After a save: only when the owner turned the toggle on, and only for a new or updated sheet. */
export async function workOrdersAfterSave(before: unknown, after: unknown, deps: WorkOrderSendDeps = live) {
  try {
    if (!workOrderAutoSendOn(after && typeof after === "object" ? (after as Row) : null)) return [];
    const previous = new Map(rows((before as Row | null)?.orders).map((order) => [String(order.id ?? ""), order]));
    const sent: string[] = [];
    for (const order of rows((after as Row | null)?.orders)) {
      const id = String(order.id ?? "");
      const issue = readWorkOrderIssue(order);
      if (!id || !issue || !WORK_ORDER_LIVE_STATUSES.has(String(order.status || ""))) continue;
      const beforeIssue = readWorkOrderIssue(previous.get(id));
      if (beforeIssue && beforeIssue.version === issue.version && issue.sentVersion === issue.version) continue;
      if (issue.sentVersion === issue.version) continue;
      const result = await sendWorkOrderToInstallers(id, deps);
      if (result.ok) sent.push(id);
    }
    return sent;
  } catch (error) {
    console.error("[work-orders] auto send failed", error instanceof Error ? error.message : error);
    return [];
  }
}
