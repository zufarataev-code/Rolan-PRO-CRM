import { prisma } from "@/lib/db";
import { zonedInstant } from "./ledger";
import { lock, number, orderLabel, refuse, text, type PressPlaces, type PressResult } from "./press";
import { notifySite, siteNotice } from "./site-notice";
import { latestSteps, readSiteStep, type SiteStep, type SiteStepCode } from "./site-steps";
import { DAY_ZONE } from "./store";

type Row = Record<string, unknown>;
export type SiteRecord = { orderId: string; order: string | null; userId: string; steps: SiteStep[] };

/** Projects with their steps, the latest first. Dates are the company's days; `until` is not included. */
export async function loadSiteSteps(filter: { userId?: string; since: string; until?: string }): Promise<SiteRecord[]> {
  const border = (date: string) => new Date(zonedInstant(date, "00:00", DAY_ZONE)!);
  const rows = await prisma.installerSiteStep.findMany({
    where: { ...(filter.userId ? { user_id: filter.userId } : {}), voided_at: null, occurred_at: { gte: border(filter.since), ...(filter.until ? { lt: border(filter.until) } : {}) } },
    orderBy: [{ occurred_at: "asc" }, { created_at: "asc" }],
  });
  const orders = new Map<string, SiteRecord>();
  for (const row of rows) {
    // The latest record names the person: the one who leads the object now.
    const record = orders.get(row.legacy_order_id) ?? { orderId: row.legacy_order_id, order: null, userId: row.user_id, steps: [] };
    record.order = row.order_label ?? record.order;
    record.userId = row.user_id;
    record.steps.push({ step: row.step as SiteStepCode, answer: row.answer, note: row.note, at: row.occurred_at.toISOString() });
    orders.set(row.legacy_order_id, record);
  }
  return [...orders.values()].reverse().map((record) => ({ ...record, steps: latestSteps(record.steps) }));
}

/** One step of the order on site. Only the senior of the crew writes it, and only on his own project. */
export async function pressSiteStep(userId: string, body: Row, places: PressPlaces, siteLead: boolean, now = new Date()): Promise<PressResult> {
  if (!siteLead) return refuse(403, "forbidden", "Порядок на объекте ведёт старший монтажник.");
  const orderId = text(body.order_id, 120);
  const order = orderId ? places.orders.find((item) => String(item.id ?? "") === orderId) : undefined;
  if (!orderId || !order) return refuse(404, "order_not_found", "Этого объекта у тебя нет.");
  const input = readSiteStep(body);
  if (typeof input === "string") return refuse(400, "invalid_step", input);
  const label = orderLabel(order, places.clients);
  const saved = await prisma.$transaction(async (tx) => {
    await lock(tx, userId);
    if (!input.done) {
      await tx.installerSiteStep.updateMany({ where: { user_id: userId, legacy_order_id: orderId, step: input.step, voided_at: null }, data: { voided_at: now } });
      return null;
    }
    const before = await tx.installerSiteStep.findMany({ where: { user_id: userId, legacy_order_id: orderId, voided_at: null, step: { in: [input.step, "walk"] } }, orderBy: { occurred_at: "desc" } });
    const row = await tx.installerSiteStep.create({
      data: {
        user_id: userId, legacy_order_id: orderId, order_label: label, step: input.step, answer: input.answer, note: input.note,
        occurred_at: now, latitude: number(body.latitude, -90, 90), longitude: number(body.longitude, -180, 180),
      },
    });
    const same = before.find((item) => item.step === input.step);
    // The same words pressed again are not news.
    if (same && same.answer === input.answer && same.note === input.note) return null;
    return { id: row.site_step_id, walk: before.find((item) => item.step === "walk")?.answer ?? null };
  });
  const notice = saved && siteNotice({ step: input.step, answer: input.answer, note: input.note, walk: saved.walk, order: label });
  if (saved && notice) await notifySite({ stepId: saved.id, orderId, managerLegacyId: text(order.managerId, 120), notice, now });
  return { ok: true };
}
