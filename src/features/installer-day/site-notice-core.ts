import type { SiteStepCode } from "./site-steps";

type Row = Record<string, any>;
export type SiteNoticeType = "site.call" | "site.marks" | "site.move" | "site.remarks" | "site.absent";
export type SiteNotice = { type: SiteNoticeType; title: string; message: string; /** The owner of the company hears it too. */ owners: boolean };

/** Which answers need the office, and what the manager reads. Everything else stays in the record. */
export function siteNotice(input: { step: SiteStepCode; answer: string | null; note: string | null; walk: string | null; order: string | null }): SiteNotice | null {
  const make = (type: SiteNoticeType, title: string, owners: boolean, ...parts: (string | null | false)[]): SiteNotice => ({
    type, title, owners, message: [input.order || "Объект", ...parts].filter(Boolean).map((part) => String(part).replace(/\s+/g, " ").trim().replace(/[.\s]+$/, "")).join(". ").slice(0, 900) + ".",
  });
  const key = `${input.step}:${input.answer ?? ""}`;
  if (key === "call:manager") return make("site.call", "Бригада едет: предупреди клиента", false, "Монтажники выехали, позвони клиенту с номера компании");
  if (key === "glass:marked") {
    return make("site.marks", "Дефекты до работы: сообщи хозяину", true, input.note,
      input.walk === "nobody" ? "Хозяина на объекте нет" : (input.walk === "owner" || input.walk === "person") && "Стёкла смотрели вместе с хозяином или его человеком",
      "Посмотри фото «до» в проекте и напиши хозяину до начала работы");
  }
  if (key === "move:away") return make("site.move", "Спроси хозяина, можно ли двигать вещи", false, "Хозяина на объекте нет, у окон стоят вещи. Ответь бригаде, можно ли их двигать");
  if (key === "show:remarks") return make("site.remarks", "У клиента замечания к работе", true, input.note);
  if (key === "show:absent") return make("site.absent", "Работа сдана без клиента", true, "Клиента на объекте не было, фото готовой работы в проекте. Отправь ему акт");
  return null;
}

/** The bell of the working CRM reads the workspace. Returns how many rows were added; 0 = nothing to save. */
export function addSiteNoticeToWorkspace(payload: Row, input: { stepId: string; orderId: string; notice: SiteNotice; ownersToo: boolean; now: Date }) {
  const order = (Array.isArray(payload.orders) ? payload.orders : []).find((item: Row) => item?.id === input.orderId);
  const users: Row[] = (Array.isArray(payload.users) ? payload.users : []).filter((user: Row) => user?.id && user.active !== false);
  const people = users.filter((user) => String(user.id) === String(order?.managerId ?? "") || (input.ownersToo && user.role === "owner"));
  payload.notifications = Array.isArray(payload.notifications) ? payload.notifications : [];
  for (const user of people) {
    payload.notifications.push({ id: `n_site_${input.stepId}_${user.id}`, userId: String(user.id), title: input.notice.title, body: input.notice.message, link: order ? `#/order/${order.id}` : "", readAt: null, createdAt: input.now.toISOString() });
  }
  return people.length;
}
