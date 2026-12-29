import { randomUUID } from "node:crypto";

import { Prisma, type FilmParcel } from "@prisma/client";

import { clientBroadcastSendAt, queueClientMessage } from "@/features/client-hours/queue";
import { getServiceKey } from "@/features/control-center/store";
import { fetchParcelLetters, type ParcelLetter } from "@/features/gmail/service";
import { activeUsersWithRole, kickPushCycle, legacyUserMap, queuePushEvents } from "@/features/push/dispatcher";
import { prisma } from "@/lib/db";

import { cleanTracking, EMPTY_PARCEL, isUpsSender, laDay, projectsByNumber, projectsNamed, readUpsLetter, senderNotForged, trackingNumbersIn, withNews, type NamedProject, type ParcelNews, type ParcelState, type ParcelStatus } from "./core";
import { addNotice, applyDelivery, clientLetterDue, clientLetterOn, dayNotice, deliveryOf, installAtRisk, installDayOf, lateFilmLetter, markLettersQueued, projectRuns, russianDay, syncLateTask, type FilmDelivery } from "./delivery";
import { UpsApiError, upsBatch, upsToken, upsTrack, type UpsKey } from "./ups-api";

/**
 * Owner, 2026-12-28: he orders film, the tracking number comes by mail (or he hands it over), the CRM takes it, ties it
 * to the project, follows the day and tells the manager. Reads letters and UPS only; writes nothing to a supplier.
 */
const WORKSPACE_ID = "primary";
const EVERY_MS = 10 * 60 * 1000;
const LETTER_DAYS = 21;
type Row = Record<string, any>;

const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.filter((item): item is Row => Boolean(item) && typeof item === "object") : []);

export class ParcelError extends Error {}

async function readPayload(): Promise<Row | null> {
  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: WORKSPACE_ID }, select: { payload: true } });
  return workspace?.payload && typeof workspace.payload === "object" && !Array.isArray(workspace.payload) ? (workspace.payload as Row) : null;
}

/** The change is worked out again on the newest data whenever somebody saved in between. */
async function changeWorkspace(change: (payload: Row) => boolean) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: WORKSPACE_ID }, select: { payload: true, revision: true } });
    if (!workspace?.payload || typeof workspace.payload !== "object" || Array.isArray(workspace.payload)) return false;
    const payload = structuredClone(workspace.payload) as Row;
    if (!change(payload)) return false;
    const updated = await prisma.legacyWorkspace.updateMany({
      where: { workspace_id: WORKSPACE_ID, revision: workspace.revision },
      data: { payload: payload as Prisma.InputJsonValue, revision: { increment: 1 } },
    });
    if (updated.count === 1) return true;
  }
  throw new Error("CRM data kept changing.");
}

export function namedProjects(payload: Row | null): NamedProject[] {
  return rows(payload?.orders).filter((order) => order.id && order.number).map((order) => ({ id: String(order.id), number: String(order.number), open: projectRuns(order) }));
}

const stateOf = (parcel: FilmParcel): ParcelState => ({
  status: parcel.status as ParcelStatus, eta: parcel.eta, etaTime: parcel.eta_time, movedFrom: parcel.moved_from, movedAt: parcel.moved_at,
  deliveredOn: parcel.delivered_on, shipper: parcel.shipper, references: parcel.reference_numbers, newsAt: parcel.news_at,
});
const dataOf = (state: ParcelState) => ({
  status: state.status, eta: state.eta, eta_time: state.etaTime, moved_from: state.movedFrom, moved_at: state.movedAt,
  delivered_on: state.deliveredOn, shipper: state.shipper?.slice(0, 160) ?? null, reference_numbers: state.references.map((item) => item.slice(0, 120)), news_at: state.newsAt,
});

async function saveNews(news: ParcelNews, source: string, now: Date) {
  const current = await prisma.filmParcel.findUnique({ where: { tracking: news.tracking } });
  if (!current) return prisma.filmParcel.create({ data: { tracking: news.tracking, source, ...dataOf(withNews(EMPTY_PARCEL, news, now)) } });
  const saved = await prisma.filmParcel.update({ where: { parcel_id: current.parcel_id }, data: dataOf(withNews(stateOf(current), news, now)) });
  await tellAboutStock(current, saved, now);
  return saved;
}

type OwnerNews = { key: string; title: string; body: string; url: string };

/** «Бот просто будет уведомлять дату, когда прибудет» (owner, 2026-12-29): his phone hears of every day, whoever runs the project. */
async function pushToOwner(news: OwnerNews[]) {
  if (!news.length) return;
  const recipients = await activeUsersWithRole("OWNER");
  await queuePushEvents(news.map((item) => ({ ...item, kind: "film_parcel" as const, recipients })));
  kickPushCycle();
}

/** A parcel for the stock has no project to carry its day, so the owner hears about it here. */
async function tellAboutStock(before: FilmParcel, after: FilmParcel, now: Date) {
  if (after.place !== "stock") return;
  const view = (parcel: FilmParcel) => ({ status: parcel.status, eta: parcel.status === "delivered" ? parcel.delivered_on ?? parcel.eta : parcel.eta, time: parcel.eta_time });
  const notice = dayNotice("на склад", view(before), view(after));
  if (!notice) return;
  await changeWorkspace((payload) => {
    const owners = rows(payload.users).filter((user) => user.role === "owner" && user.active !== false);
    for (const owner of owners) addNotice(payload, { userId: String(owner.id), orderId: null, id: noticeId(), now, ...notice });
    return owners.length > 0;
  });
  await pushToOwner([{ key: `film-parcel:stock:${after.parcel_id}:${after.status}:${after.eta ?? ""}:${laDay(now)}`, ...notice, url: "/crm/materials" }]);
}

/** Ties an unsorted parcel to the projects that were named; anything unclear stays for the owner. */
async function tie(parcel: FilmParcel, named: { ids: string[]; unclear: boolean }, trusted: boolean) {
  if (parcel.place !== "unsorted" || !named.ids.length) return parcel;
  if (trusted && !named.unclear) return prisma.filmParcel.update({ where: { parcel_id: parcel.parcel_id }, data: { place: "project", legacy_order_ids: named.ids, suggested_order_ids: [] } });
  const suggested = [...new Set([...parcel.suggested_order_ids, ...named.ids])];
  if (suggested.length === parcel.suggested_order_ids.length) return parcel;
  return prisma.filmParcel.update({ where: { parcel_id: parcel.parcel_id }, data: { suggested_order_ids: suggested } });
}

/** Somebody the company deals with: a supplier from «Склад», the team, or an address we have written to. */
async function knownSender(email: string, payload: Row | null) {
  const domain = email.split("@")[1] ?? "";
  const shared = /^(gmail|googlemail|yahoo|outlook|hotmail|icloud|qq|163|126|aol)\./.test(domain);
  if (rows(payload?.vendors).some((vendor) => { const own = String(vendor.email ?? "").trim().toLowerCase(); return own && (own === email || (!shared && own.split("@")[1] === domain)); })) return true;
  if (await prisma.user.findFirst({ where: { is_active: true, email: { equals: email, mode: "insensitive" } }, select: { user_id: true } })) return true;
  return Boolean(await prisma.gmailMessage.findFirst({ where: { direction: "outbound", recipient_emails: { has: email } }, select: { gmail_message_id: true } }));
}

async function readLetter(letter: ParcelLetter, payload: Row | null, projects: NamedProject[], now: Date): Promise<string | null> {
  const sender = letter.from.toLowerCase();
  if (isUpsSender(sender)) {
    if (!senderNotForged(letter.headers)) return null;
    const news = readUpsLetter({ subject: letter.subject, body: letter.body, sentAt: letter.sentAt });
    if (!news) return null;
    const parcel = await saveNews(news, "ups_mail", now);
    await tie(parcel, projectsNamed(news.references.map((item) => `Reference ${item}`).join("\n"), projects), true);
    return parcel.parcel_id;
  }
  const text = `${letter.subject}\n${letter.body}`;
  const numbers = trackingNumbersIn(text);
  if (!numbers.length) return null;
  const named = projectsNamed(text, projects);
  const known = senderNotForged(letter.headers) && await knownSender(sender, payload);
  let first: string | null = null;
  for (const tracking of numbers.slice(0, 10)) {
    const current = await prisma.filmParcel.findUnique({ where: { tracking } });
    // A shop's advert or a stranger's letter does not start a parcel of its own.
    if (!current && !known && !named.ids.length) continue;
    const parcel = current ?? await prisma.filmParcel.create({ data: { tracking, source: "supplier_mail" } });
    // Several parcels and several projects in one letter: which film is where is not said, so the owner is asked.
    await tie(parcel, { ids: named.ids, unclear: named.unclear || (numbers.length > 1 && named.ids.length > 1) }, known);
    first ??= parcel.parcel_id;
  }
  return first;
}

async function readLetters(payload: Row | null, now: Date) {
  const isKnown = async (id: string) => Boolean(await prisma.filmParcelLetter.findUnique({ where: { message_id: id }, select: { message_id: true } }));
  const letters = await fetchParcelLetters(LETTER_DAYS, isKnown);
  const projects = namedProjects(payload);
  let read = 0;
  for (const letter of letters.sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime())) {
    try {
      const parcelId = await readLetter(letter, payload, projects, now);
      await prisma.filmParcelLetter.upsert({ where: { message_id: letter.id }, create: { message_id: letter.id, parcel_id: parcelId, sent_at: letter.sentAt }, update: { parcel_id: parcelId } });
      read += 1;
    } catch (error) {
      // The letter is tried again at the next round; the others go on.
      console.error("[film-parcels] a letter was not read", error instanceof Error ? error.message : error);
    }
  }
  return read;
}

async function askUps(now: Date, only?: string) {
  const key = (await getServiceKey("ups")) as UpsKey | null;
  if (!key) return 0;
  const parcels = await prisma.filmParcel.findMany({ where: only ? { parcel_id: only } : { place: { not: "hidden" }, status: { notIn: ["delivered", "returned"] } }, orderBy: { checked_at: { sort: "asc", nulls: "first" } } });
  const due = only ? parcels : upsBatch(parcels.map((parcel) => ({ ...parcel, checkedAt: parcel.checked_at, createdAt: parcel.created_at })), now);
  if (!due.length) return 0;
  const token = await upsToken(key);
  const projects = namedProjects(await readPayload());
  let asked = 0;
  for (const parcel of due) {
    try {
      const news = await upsTrack(token, parcel.tracking, fetch, now);
      const state = news ? dataOf(withNews(stateOf(parcel), news, now)) : {};
      const saved = await prisma.filmParcel.update({ where: { parcel_id: parcel.parcel_id }, data: { ...state, checked_at: now } });
      await tellAboutStock(parcel, saved, now);
      if (news?.references.length) await tie(saved, projectsNamed(news.references.map((item) => `Reference ${item}`).join("\n"), projects), true);
      asked += 1;
    } catch (error) {
      // 401, 403 and 429 are about the key or the limit, not about this parcel: the round stops and comes back later.
      if (error instanceof UpsApiError && [401, 403, 429].includes(error.status)) throw error;
      console.error("[film-parcels] UPS did not answer about a parcel", error instanceof Error ? error.message : "");
    }
  }
  return asked;
}

const noticeId = () => `n_${randomUUID().replace(/-/g, "").slice(0, 16)}`;

/** Asks the owner, and only him, where a parcel belongs. The question itself names no supplier: a notice sits in the shared CRM data. */
async function askOwner(now: Date) {
  const parcels = await prisma.filmParcel.findMany({ where: { place: "unsorted", asked_at: null, status: { not: "delivered" } }, take: 20 });
  if (!parcels.length) return;
  await changeWorkspace((payload) => {
    const owners = rows(payload.users).filter((user) => user.role === "owner" && user.active !== false);
    for (const parcel of parcels) for (const owner of owners) {
      addNotice(payload, { userId: String(owner.id), orderId: null, id: noticeId(), now, title: "Посылка UPS: к какому проекту?", body: `${parcel.eta ? `Приедет ${russianDay(parcel.eta)}. ` : ""}Выберите проект в разделе «Ожидают материал».` });
    }
    return owners.length > 0;
  });
  await prisma.filmParcel.updateMany({ where: { parcel_id: { in: parcels.map((parcel) => parcel.parcel_id) } }, data: { asked_at: now } });
  const owners = await activeUsersWithRole("OWNER");
  await queuePushEvents(parcels.map((parcel) => ({ key: `film-parcel:ask:${parcel.parcel_id}`, kind: "film_parcel" as const, title: "Посылка UPS: к какому проекту?", body: parcel.eta ? `Приедет ${russianDay(parcel.eta)}` : "Дата пока неизвестна", url: "/crm/materials", recipients: owners })));
  kickPushCycle();
}

/** Puts the day and the state of the film on its projects, tells the manager, keeps his task and the client's letter. */
export async function syncProjects(now = new Date()) {
  const parcels = await prisma.filmParcel.findMany({ where: { place: "project" } });
  const byOrder = new Map<string, FilmParcel[]>();
  for (const parcel of parcels) for (const id of parcel.legacy_order_ids) byOrder.set(id, [...(byOrder.get(id) ?? []), parcel]);
  let late: Array<{ orderId: string; number: string; responsibleId: string; eta: string }> = [];
  let letters: Array<{ orderId: string; clientId: string; to: string; name: string; install: string }> = [];
  let told: OwnerNews[] = [];
  await changeWorkspace((payload) => {
    late = []; letters = []; told = [];
    let changed = false;
    const owner = rows(payload.users).find((user) => user.role === "owner" && user.active !== false);
    const active = new Set(rows(payload.users).filter((user) => user.active !== false).map((user) => String(user.id)));
    for (const order of rows(payload.orders)) {
      const own = byOrder.get(String(order.id)) ?? [];
      if (!own.length && !order.filmDelivery) continue;
      const manager = active.has(String(order.managerId)) ? String(order.managerId) : String(owner?.id ?? "");
      const delivery = deliveryOf(own.map((parcel) => ({ status: parcel.status, eta: parcel.eta, etaTime: parcel.eta_time, movedFrom: parcel.moved_from, movedAt: parcel.moved_at, deliveredOn: parcel.delivered_on })), now);
      // A finished project keeps what it had: nobody is told about it any more.
      if (!projectRuns(order) && delivery) continue;
      const result = applyDelivery(order, payload, delivery, now);
      changed ||= result.changed;
      if (result.notice && manager) addNotice(payload, { userId: manager, orderId: String(order.id), id: noticeId(), now, ...result.notice });
      if (result.notice && owner) {
        if (String(owner.id) !== manager) addNotice(payload, { userId: String(owner.id), orderId: String(order.id), id: noticeId(), now, ...result.notice });
        told.push({ key: `film-parcel:day:${order.id}:${delivery?.status ?? ""}:${delivery?.eta ?? ""}:${laDay(now)}`, ...result.notice, url: `/crm/projects/${encodeURIComponent(String(order.id))}` });
      }
      const task = syncLateTask(order, payload, { responsibleId: manager, now, id: `t_film_${randomUUID().slice(0, 12)}` });
      if (task) changed = true;
      if (task === "added") late.push({ orderId: String(order.id), number: String(order.number ?? ""), responsibleId: manager, eta: delivery?.eta ?? "" });
      const letter = clientLetterDue(order, payload, now);
      if (letter) {
        const view = order.filmDelivery as FilmDelivery;
        if (view.letter?.install !== letter.install) { view.letter = { install: letter.install, eta: view.eta, at: now.toISOString(), pending: true }; changed = true; }
        letters.push({ orderId: String(order.id), clientId: String(order.clientId ?? ""), ...letter });
      }
    }
    return changed;
  });
  await pushToOwner(told);
  const queued = new Map<string, string>();
  for (const letter of letters) {
    const text = lateFilmLetter(letter);
    try {
      // The text names the installation day, so a row with it means that an earlier round had queued it and stopped after.
      const before = await prisma.clientMessageQueue.findFirst({ where: { kind: "film_late", legacy_order_id: letter.orderId, body: text.body }, select: { client_message_queue_id: true } });
      // The CRM's own queue: client hours only, and the letter stays in the client's correspondence.
      if (!before) await queueClientMessage({ channel: "email", to: letter.to, subject: text.subject, body: text.body, kind: "film_late", legacyOrderId: letter.orderId, legacyClientId: letter.clientId || null, actorUserId: null }, (await clientBroadcastSendAt(now)) ?? now, now);
      queued.set(letter.orderId, letter.install);
    } catch (error) {
      // Its mark stays «pending», so the next round tries again while the installation is still at risk.
      console.error("[film-parcels] the client's letter was not queued", error instanceof Error ? error.message : error);
    }
  }
  if (queued.size) await changeWorkspace((payload) => markLettersQueued(payload, queued));
  if (late.length) {
    const users = await legacyUserMap();
    await queuePushEvents(late.flatMap((item) => {
      const user = users.get(item.responsibleId);
      return user ? [{ key: `film-parcel:late:${item.orderId}:${item.eta}`, kind: "film_parcel" as const, title: "Плёнка опаздывает к монтажу", body: `${item.number} · свяжитесь с клиентом`, url: `/crm/projects/${encodeURIComponent(item.orderId)}`, recipients: [user] }] : [];
    }));
    kickPushCycle();
  }
}

async function cycle(now: Date) {
  const result = { letters: 0, asked: 0 };
  const step = async (name: string, run: () => Promise<void>) => {
    try { await run(); } catch (error) { console.error(`[film-parcels] ${name} failed`, error instanceof Error ? error.message : error); }
  };
  await step("reading letters", async () => { result.letters = await readLetters(await readPayload(), now); });
  await step("asking UPS", async () => { result.asked = await askUps(now); });
  await step("asking the owner", () => askOwner(now));
  await step("updating projects", () => syncProjects(now));
  return result;
}

const holder = globalThis as unknown as { __rolanproParcels?: ReturnType<typeof cycle>; __rolanproParcelTimer?: ReturnType<typeof setInterval> };

/** One round at a time. FILM_PARCELS_ENABLED=false stops it. */
export function runFilmParcelCycle(now = new Date()) {
  if (process.env.FILM_PARCELS_ENABLED === "false") return Promise.resolve({ letters: 0, asked: 0 });
  holder.__rolanproParcels ??= cycle(now).finally(() => { holder.__rolanproParcels = undefined; });
  return holder.__rolanproParcels;
}

export function startFilmParcelScheduler() {
  if (holder.__rolanproParcelTimer) return;
  const run = () => void runFilmParcelCycle();
  holder.__rolanproParcelTimer = setInterval(run, EVERY_MS);
  setTimeout(run, 3 * 60 * 1000).unref?.();
}

/** The owner's screen. Never answer a manager with this. */
export async function ownerParcels(now = new Date()) {
  const [payload, parcels, key] = await Promise.all([
    readPayload(),
    prisma.filmParcel.findMany({
      where: { place: { not: "hidden" }, OR: [{ status: { not: "delivered" } }, { updated_at: { gte: new Date(now.getTime() - 14 * 86_400_000) } }] },
      orderBy: [{ created_at: "desc" }], take: 100,
    }),
    getServiceKey("ups"),
  ]);
  const clients = new Map(rows(payload?.clients).map((client) => [String(client.id), String(client.name ?? "")]));
  const orders = rows(payload?.orders);
  const label = (order: Row) => ({ id: String(order.id), number: String(order.number ?? ""), client: clients.get(String(order.clientId)) || "Без имени", install: installDayOf(order, now) });
  const byId = new Map(orders.map((order) => [String(order.id), order]));
  return {
    today: laDay(now),
    follows: Boolean(key),
    clientLetter: clientLetterOn(payload ?? {}),
    letterSample: lateFilmLetter({ name: "Anna", install: "2027-01-05" }),
    projects: orders.filter(projectRuns).sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? ""))).map(label),
    parcels: parcels.map((parcel) => ({
      id: parcel.parcel_id, tracking: parcel.tracking, shipper: parcel.shipper, status: parcel.status, eta: parcel.eta, etaTime: parcel.eta_time,
      movedFrom: parcel.moved_from, deliveredOn: parcel.delivered_on, references: parcel.reference_numbers, place: parcel.place, hasNews: parcel.news_at !== null,
      projects: parcel.legacy_order_ids.map((id) => byId.get(id)).filter((order): order is Row => Boolean(order)).map((order) => ({ ...label(order), risk: installAtRisk((order.filmDelivery as FilmDelivery | undefined) ?? null, installDayOf(order, now), now) })),
      suggested: parcel.suggested_order_ids.filter((id) => byId.has(id)),
    })),
  };
}

export type OwnerParcels = Awaited<ReturnType<typeof ownerParcels>>;

async function checkedOrders(ids: unknown) {
  const wanted = [...new Set((Array.isArray(ids) ? ids : []).map(String).filter(Boolean))].slice(0, 20);
  const known = new Set(rows((await readPayload())?.orders).map((order) => String(order.id)));
  if (wanted.some((id) => !known.has(id))) throw new ParcelError("Такого проекта уже нет. Обновите страницу.");
  return wanted;
}

/** The owner hands over a tracking number himself. */
export async function addParcel(input: { tracking?: unknown; projects?: unknown; stock?: unknown }, now = new Date()) {
  const tracking = cleanTracking(input.tracking);
  if (!tracking) throw new ParcelError("Номер UPS начинается с 1Z, в нём 18 знаков. Проверьте, что он скопирован целиком.");
  const projects = await checkedOrders(input.projects);
  const place = projects.length ? "project" : input.stock === true ? "stock" : "unsorted";
  const current = await prisma.filmParcel.findUnique({ where: { tracking } });
  const data = { ...(place === "unsorted" ? (current?.place === "hidden" ? { place } : {}) : { place, legacy_order_ids: projects }), asked_at: now };
  const parcel = current
    ? await prisma.filmParcel.update({ where: { parcel_id: current.parcel_id }, data })
    : await prisma.filmParcel.create({ data: { tracking, source: "owner", place, legacy_order_ids: projects, asked_at: now } });
  await askUps(now, parcel.parcel_id).catch((error) => console.error("[film-parcels] UPS did not answer", error instanceof Error ? error.message : ""));
  await syncProjects(now);
}

/** The same from the chat: he names the project by its number and hears the day back at once. */
export async function addParcelByNumbers(input: { tracking?: unknown; projects: string[]; stock?: boolean }, now = new Date()) {
  const payload = await readPayload();
  const all = namedProjects(payload);
  const { ids, unknown, several } = projectsByNumber(input.projects, all);
  if (unknown.length) throw new ParcelError(`Нет такого открытого проекта: ${unknown.join(", ")}. Проверьте номер.`);
  if (several.length) throw new ParcelError(`Номер ${several.join(", ")} есть у нескольких проектов: назовите его целиком, например R-261223-502.`);
  if (ids.length && input.stock) throw new ParcelError("Посылка либо для проекта, либо на склад.");
  await addParcel({ tracking: input.tracking, projects: ids, stock: input.stock }, now);
  const [parcel, key] = await Promise.all([prisma.filmParcel.findUniqueOrThrow({ where: { tracking: cleanTracking(input.tracking)! } }), getServiceKey("ups")]);
  const orders = rows(payload?.orders);
  return {
    id: parcel.parcel_id, place: parcel.place, status: parcel.status, eta: parcel.eta, etaTime: parcel.eta_time, deliveredOn: parcel.delivered_on, follows: Boolean(key),
    projects: parcel.legacy_order_ids.map((id) => orders.find((order) => String(order.id) === id)).filter((order): order is Row => Boolean(order)).map((order) => {
      const install = installDayOf(order, now);
      return { id: String(order.id), number: String(order.number ?? ""), install: install || null, risk: installAtRisk({ status: parcel.status === "delivered" ? "delivered" : "transit", eta: parcel.eta ?? "" }, install, now) };
    }),
  };
}

export async function placeParcel(parcelId: string, input: { place?: unknown; projects?: unknown }, now = new Date()) {
  const place = String(input.place ?? "");
  if (!["project", "stock", "hidden", "unsorted"].includes(place)) throw new ParcelError("Выберите проект, склад или «Не плёнка».");
  const projects = place === "project" ? await checkedOrders(input.projects) : [];
  if (place === "project" && !projects.length) throw new ParcelError("Выберите хотя бы один проект.");
  const updated = await prisma.filmParcel.updateMany({ where: { parcel_id: parcelId }, data: { place, legacy_order_ids: projects, suggested_order_ids: [], asked_at: now } });
  if (!updated.count) throw new ParcelError("Посылка не найдена. Обновите страницу.");
  await syncProjects(now);
}

export async function setClientLetter(on: boolean) {
  await changeWorkspace((payload) => {
    payload.settings = { ...(payload.settings ?? {}), filmDelivery: { ...(payload.settings?.filmDelivery ?? {}), clientLetter: on } };
    return true;
  });
}
