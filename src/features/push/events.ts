/**
 * Which CRM events go to a phone as a push, who gets each one, and what the
 * push says. Only the kinds below are pushed; everything else stays in the
 * CRM's bell. Pure functions, so every rule here is covered by tests.
 */

export type PushKind =
  | "new_lead"
  | "assigned_measure"
  | "assigned_install"
  | "measurement_done"
  | "measure_reminder"
  | "measure_missed"
  | "proposal_viewed"
  | "proposal_accepted"
  | "deposit_paid"
  | "client_message"
  | "film_order"
  | "purchase_invoice"
  | "purchase_paid"
  | "purchase_decision"
  | "purchase_decided"
  | "film_pickup"
  | "callback_due"
  | "film_parcel"
  | "test";

export type PushEvent = {
  /** Same key → one push per person, however many times the event is seen. */
  key: string;
  kind: PushKind;
  title: string;
  body: string;
  url: string;
  /** PostgreSQL user ids. */
  recipients: string[];
};

/** A field employee's push never names money: a lock screen is seen by anyone. */
const MONEY_PATTERNS = [
  /(?:US)?\$\s?\d[\d\s,.]*(?:\s?(?:k|K|тыс\.?))?/g,
  /\d[\d\s,.]*\s?(?:\$|USD|долларов|доллара|доллар|долл\.?|dollars?)/gi,
  /\bUSD\b/g,
];

export function stripMoney(text: string) {
  let out = text;
  for (const pattern of MONEY_PATTERNS) out = out.replace(pattern, "");
  return out
    .replace(/\s+([,.;:·])/g, "$1")
    .replace(/(?:\s*[·,;:]\s*){2,}/g, " · ")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s·,;:]+|[\s·,;:]+$/g, "")
    .trim();
}

export function clip(text: string, max: number) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

export const OFFICE_ROLES = new Set(["OWNER", "MANAGER"]);

/** The text one person sees: office roles get it as written, field roles without money. */
export function textForRecipient(roles: readonly string[], event: Pick<PushEvent, "title" | "body">) {
  const office = roles.some((role) => OFFICE_ROLES.has(role));
  const title = clip(office ? event.title : stripMoney(event.title), 90) || "RolanPRO";
  const body = clip(office ? event.body : stripMoney(event.body), 220);
  return { title, body };
}

const TIME_ZONE = "America/Los_Angeles";

export function formatVisit(value: unknown) {
  if (typeof value !== "string" || !value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("ru-RU", { timeZone: TIME_ZONE, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(date);
}

/* ---------- old CRM (LegacyWorkspace payload) ---------- */

type JsonObject = Record<string, unknown>;
const isObject = (value: unknown): value is JsonObject => Boolean(value) && typeof value === "object" && !Array.isArray(value);

const CLOSED_STATUSES = new Set(["installation_done", "act_signed", "payment_received", "completed", "review_received", "cancelled", "canceled", "lost"]);
/** Past visits (an old project entered afterwards) are not news. */
const PAST_VISIT_GRACE_MS = 24 * 60 * 60 * 1000;
/** A save that would push more than this is an import or a mass edit: nothing is pushed. */
export const MAX_EVENTS_PER_SAVE = 20;

function ordersOf(payload: unknown) {
  const orders = isObject(payload) && Array.isArray(payload.orders) ? payload.orders : [];
  return orders.filter(isObject);
}

function clientLine(payload: unknown, order: JsonObject) {
  const clients = isObject(payload) && Array.isArray(payload.clients) ? payload.clients.filter(isObject) : [];
  const client = clients.find((item) => String(item.id ?? "") === String(order.clientId ?? ""));
  const name = typeof client?.name === "string" ? client.name : "";
  const address = typeof order.address === "string" && order.address ? order.address : typeof client?.address === "string" ? client.address : "";
  return { name, address };
}

function orderUrl(order: JsonObject) {
  return `/legacy-crm#/order/${encodeURIComponent(String(order.id ?? ""))}`;
}

function futureOrUnknown(value: unknown, now: number) {
  if (typeof value !== "string" || !value) return true;
  const time = Date.parse(value);
  return Number.isNaN(time) || time >= now - PAST_VISIT_GRACE_MS;
}

export type LegacyPeople = {
  /** Legacy user id → PostgreSQL user id. */
  userIdForLegacy: (legacyId: string) => string | null;
  ownerUserIds: string[];
  /** Who saved: never pushed about their own action. */
  actorUserId: string | null;
};

function people(ids: Array<string | null | undefined>, map: LegacyPeople, extra: string[] = []) {
  const out = new Set<string>();
  for (const id of ids) {
    if (!id) continue;
    const user = map.userIdForLegacy(String(id));
    if (user) out.add(user);
  }
  for (const id of extra) out.add(id);
  if (map.actorUserId) out.delete(map.actorUserId);
  return [...out];
}

/**
 * Compares the old CRM before and after one save and returns the pushes it
 * causes: a measurer or installer newly put on a project, a measurement
 * marked done, a client accepting the proposal. Texts carry no money.
 */
export function legacyPushEvents(before: unknown, after: unknown, map: LegacyPeople, now = Date.now()): PushEvent[] {
  const previous = new Map(ordersOf(before).map((order) => [String(order.id ?? ""), order]));
  const events: PushEvent[] = [];

  for (const order of ordersOf(after)) {
    const id = String(order.id ?? "");
    if (!id) continue;
    const prev = previous.get(id);
    const status = String(order.status ?? "");
    const number = typeof order.number === "string" && order.number ? order.number : "Проект";
    const { name, address } = clientLine(after, order);
    const url = orderUrl(order);

    if (!CLOSED_STATUSES.has(status)) {
      const measurer = typeof order.measurerId === "string" ? order.measurerId : "";
      if (measurer && measurer !== (prev?.measurerId ?? "") && futureOrUnknown(order.measurementAt, now)) {
        events.push({
          key: `legacy:measure:${id}:${measurer}:${order.measurementAt ?? ""}`,
          kind: "assigned_measure",
          title: "Вам назначен замер",
          body: [number, name, formatVisit(order.measurementAt), address].filter(Boolean).join(" · "),
          url,
          recipients: people([measurer], map),
        });
      }

      const wasOn = new Set(Array.isArray(prev?.installerIds) ? prev.installerIds.map(String) : []);
      const added = (Array.isArray(order.installerIds) ? order.installerIds.map(String) : []).filter((installer) => installer && !wasOn.has(installer));
      if (added.length && futureOrUnknown(order.installationAt, now)) {
        for (const installer of added) {
          events.push({
            key: `legacy:install:${id}:${installer}:${order.installationAt ?? ""}`,
            kind: "assigned_install",
            title: "Вам назначен монтаж",
            body: [number, name, formatVisit(order.installationAt), address].filter(Boolean).join(" · "),
            url,
            recipients: people([installer], map),
          });
        }
      }
    }

    if (!prev) continue;

    if (status === "measurement_done" && String(prev.status ?? "") !== "measurement_done") {
      events.push({
        key: `legacy:measured:${id}:${order.measurementDoneAt ?? ""}`,
        kind: "measurement_done",
        title: "Замер внесён",
        body: [number, name, "можно готовить КП"].filter(Boolean).join(" · "),
        url,
        recipients: people([typeof order.managerId === "string" ? order.managerId : null], map),
      });
    }

    const acceptedNow = Boolean(order.proposalAcceptedAt) && !prev.proposalAcceptedAt;
    const acceptedStatus = status === "proposal_accepted" && String(prev.status ?? "") !== "proposal_accepted";
    if (acceptedNow || acceptedStatus) {
      events.push({
        key: `legacy:accepted:${id}`,
        kind: "proposal_accepted",
        title: "Клиент принял КП",
        body: [number, name].filter(Boolean).join(" · "),
        url,
        recipients: people([typeof order.managerId === "string" ? order.managerId : null], map, map.ownerUserIds),
      });
    }
  }

  events.push(...legacyPurchaseEvents(before, after, map));

  const real = events.filter((event) => event.recipients.length > 0);
  return real.length > MAX_EVENTS_PER_SAVE ? [] : real;
}

const OPEN_PURCHASE = (status: string) => !["received", "cancelled"].includes(status);

function purchasesOf(payload: unknown) {
  const rows = isObject(payload) && Array.isArray(payload.purchaseRequests) ? payload.purchaseRequests : [];
  return rows.filter(isObject);
}

function purchaseUrl(after: unknown, purchase: JsonObject) {
  const orderId = String(purchase.orderId ?? "");
  const order = orderId ? ordersOf(after).find((item) => String(item.id ?? "") === orderId) : undefined;
  return order ? orderUrl(order) : "/legacy-crm";
}

function purchaseMoney(value: unknown) {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? `$${amount.toLocaleString("en-US", { maximumFractionDigits: 2 })}` : "";
}

/**
 * Owner, 2026-12-17: film that is missing for a project is ordered by the
 * procurement person. They get a push when the order is put on them, the
 * owners when the supplier's invoice is attached (to pay it), and the
 * procurement person again once the owner marks the invoice paid. The CRM
 * itself never pays anything.
 */
function legacyPurchaseEvents(before: unknown, after: unknown, map: LegacyPeople): PushEvent[] {
  const previous = new Map(purchasesOf(before).map((purchase) => [String(purchase.id ?? ""), purchase]));
  const events: PushEvent[] = [];
  for (const purchase of purchasesOf(after)) {
    const id = String(purchase.id ?? "");
    if (!id) continue;
    const prev = previous.get(id);
    const status = String(purchase.status ?? "");
    const number = typeof purchase.number === "string" && purchase.number ? purchase.number : "Заявка";
    const item = typeof purchase.itemNameSnapshot === "string" && purchase.itemNameSnapshot ? purchase.itemNameSnapshot : "плёнка";
    const qty = Number(purchase.qty) > 0 ? `${Number(purchase.qty)} ${typeof purchase.unit === "string" ? purchase.unit : ""}`.trim() : "";
    const url = purchaseUrl(after, purchase);
    const responsible = typeof purchase.responsibleId === "string" ? purchase.responsibleId : "";
    const neededBy = typeof purchase.neededBy === "string" && purchase.neededBy ? `нужно к ${purchase.neededBy}` : "";

    if (OPEN_PURCHASE(status) && responsible && responsible !== String(prev?.responsibleId ?? "")) {
      events.push({
        key: `legacy:purchase:assigned:${id}:${responsible}`,
        kind: "film_order",
        title: "Вам поручен заказ плёнки",
        body: [number, item, qty, neededBy].filter(Boolean).join(" · "),
        url,
        recipients: people([responsible], map),
      });
    }

    const invoice = isObject(purchase.invoice) ? purchase.invoice : null;
    const prevInvoice = isObject(prev?.invoice) ? prev.invoice : null;
    const attachedAt = typeof invoice?.attachedAt === "string" ? invoice.attachedAt : "";
    // An invoice attached the old way (before «Купить» / «Нет»): the owners are asked to pay it.
    if (status === "invoice_received" && attachedAt && attachedAt !== String(prevInvoice?.attachedAt ?? "")) {
      events.push({
        key: `legacy:purchase:invoice:${id}:${attachedAt}`,
        kind: "purchase_invoice",
        title: `Оплатить счёт: ${number}`,
        body: [item, qty, purchaseMoney(invoice?.amount)].filter(Boolean).join(" · "),
        url,
        recipients: people([], map, map.ownerUserIds),
      });
    }

    const offer = isObject(purchase.offer) ? purchase.offer : null;
    const prevOffer = isObject(prev?.offer) ? prev.offer : null;
    const offeredAt = typeof offer?.at === "string" ? offer.at : "";
    if (status === "owner_decision" && offer && offeredAt && offeredAt !== String(prevOffer?.at ?? "")) {
      events.push({
        key: `legacy:purchase:decision:${id}:${offeredAt}`,
        kind: "purchase_decision",
        title: `Купить плёнку? ${number}`,
        body: decisionBody(item, purchase, offer),
        url,
        recipients: people([], map, map.ownerUserIds),
      });
    }

    const decision = isObject(purchase.decision) ? purchase.decision : null;
    const prevDecision = isObject(prev?.decision) ? prev.decision : null;
    const decidedAt = typeof decision?.at === "string" ? decision.at : "";
    if (prev && decidedAt && decidedAt !== String(prevDecision?.at ?? "") && (decision?.choice === "buy" || decision?.choice === "no")) {
      const buy = decision?.choice === "buy";
      events.push({
        key: `legacy:purchase:decided:${id}:${decidedAt}`,
        kind: "purchase_decided",
        title: buy ? `Владелец: купить ${number}` : `Владелец ответил «Нет»: ${number}`,
        body: buy ? [item, qty, "после оплаты закажите у поставщика"].filter(Boolean).join(" · ") : [item, qty, typeof decision?.reason === "string" ? decision.reason : ""].filter(Boolean).join(" · "),
        url,
        recipients: people([responsible], map),
      });
    }

    if (prev && status === "paid" && String(prev.status ?? "") !== "paid") {
      events.push({
        key: `legacy:purchase:paid:${id}`,
        kind: "purchase_paid",
        title: "Счёт оплачен — можно заказывать",
        body: [number, item, qty].filter(Boolean).join(" · "),
        url,
        recipients: people([responsible], map),
      });
    }

    // Owner, 2026-12-20: the owner does not drive for film. When someone of the team picks
    // the paid film up at the supplier, they get one push with the date and the address.
    const pickup = filmPickupOf(purchase);
    if (pickup && (status === "paid" || status === "ordered")) {
      const prevPickup = prev && (String(prev.status ?? "") === "paid" || String(prev.status ?? "") === "ordered") ? filmPickupOf(prev) : null;
      const eta = typeof offer?.eta === "string" ? offer.eta : "";
      const prevEta = typeof prevOffer?.eta === "string" ? prevOffer.eta : "";
      if (!prevPickup || prevPickup.by !== pickup.by || prevPickup.address !== pickup.address || prevEta !== eta) {
        events.push({
          key: `legacy:purchase:pickup:${id}:${pickup.by}:${eta}:${shortHash(pickup.address)}`,
          kind: "film_pickup",
          title: "Забрать плёнку у поставщика",
          body: [number, item, qty, eta ? `готова ${eta}` : "", pickup.address].filter(Boolean).join(" · "),
          url,
          recipients: people([pickup.by], map),
        });
      }
    }
  }
  return events;
}

/** A short, stable tag of a text, so a corrected address is a new push and not a duplicate key. */
function shortHash(text: string) {
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) hash = ((hash * 33) ^ text.charCodeAt(i)) >>> 0;
  return hash.toString(36);
}

function filmPickupOf(purchase: JsonObject) {
  const delivery = isObject(purchase.delivery) ? purchase.delivery : null;
  if (!delivery || delivery.mode !== "pickup") return null;
  const by = typeof delivery.byUserId === "string" ? delivery.byUserId : "";
  if (!by) return null;
  return { by, address: typeof delivery.address === "string" ? delivery.address.trim() : "" };
}

function decisionBody(item: string, purchase: JsonObject, offer: JsonObject) {
  const metres = Number(offer.qty ?? purchase.qty);
  const unit = typeof purchase.unit === "string" ? purchase.unit : "м";
  const eta = typeof offer.eta === "string" && offer.eta ? `привезут ${offer.eta}` : "";
  return [item, metres > 0 ? `${metres} ${unit}`.trim() : "", purchaseMoney(offer.amount), eta].filter(Boolean).join(" · ");
}

/** How long the owner has to answer «Купить» / «Нет» before he is reminded once. */
export const PURCHASE_DECISION_REMINDER_MS = 2 * 60 * 60 * 1000;

/**
 * Owner, 2026-12-18: «если ты не ответил за пару часов, напоминание». Looks at
 * the old CRM as it is saved now (not a change) and returns one reminder per
 * request that waits on the owner for two hours or more. The key holds the
 * time the request was sent, so each request is reminded about once.
 */
export function purchaseDecisionReminderEvents(payload: unknown, ownerUserIds: string[], now = Date.now()): PushEvent[] {
  if (!ownerUserIds.length) return [];
  const events: PushEvent[] = [];
  for (const purchase of purchasesOf(payload)) {
    if (String(purchase.status ?? "") !== "owner_decision" || isObject(purchase.decision)) continue;
    const offer = isObject(purchase.offer) ? purchase.offer : null;
    const offeredAt = typeof offer?.at === "string" ? offer.at : "";
    const sent = Date.parse(offeredAt);
    if (!offer || Number.isNaN(sent) || now - sent < PURCHASE_DECISION_REMINDER_MS) continue;
    // A request older than a day is not news for a phone any more; it stays in the CRM.
    if (now - sent > 24 * 60 * 60 * 1000) continue;
    const id = String(purchase.id ?? "");
    if (!id) continue;
    const number = typeof purchase.number === "string" && purchase.number ? purchase.number : "Заявка";
    const item = typeof purchase.itemNameSnapshot === "string" && purchase.itemNameSnapshot ? purchase.itemNameSnapshot : "плёнка";
    events.push({
      key: `legacy:purchase:decision-reminder:${id}:${offeredAt}`,
      kind: "purchase_decision",
      title: `Напоминание: купить плёнку? ${number}`,
      body: decisionBody(item, purchase, offer),
      url: purchaseUrl(payload, purchase),
      recipients: [...ownerUserIds],
    });
  }
  return events;
}

/* ---------- new CRM (PostgreSQL) ---------- */

/** Title of the installer's own row in core/events.ts onInstallationAssigned. */
export const INSTALLER_JOB_TITLE = "Назначена работа";

export type PgNotificationRow = {
  notification_id: string;
  recipient_user_id: string;
  actor_user_id: string | null;
  type_key: string;
  title: string;
  message: string;
  entity_type: string | null;
};

export type PgLeadRow = {
  lead_id: string;
  name: string;
  source: string | null;
  assigned_manager_id: string | null;
};

/**
 * `onlyTitles`: the same type also goes to people it does not assign. An
 * installation, for example, also tells the project's manager it is
 * scheduled ("Installation assigned"); only the installers' rows
 * ("Назначена работа") are "you have a job" pushes.
 */
const PG_TYPE_KINDS: Record<string, { kind: PushKind; withOwners: boolean; title: string; onlyTitles?: readonly string[] }> = {
  "installation.assigned": { kind: "assigned_install", withOwners: false, title: "Вам назначен монтаж", onlyTitles: [INSTALLER_JOB_TITLE] },
  "installation.phase_assigned": { kind: "assigned_install", withOwners: false, title: "Вам назначен этап монтажа" },
  "project.manual_assigned": { kind: "assigned_install", withOwners: false, title: "Вам назначен проект" },
  "consultation.assigned": { kind: "assigned_measure", withOwners: false, title: "Вам назначен замер" },
  "survey.completed": { kind: "measurement_done", withOwners: false, title: "Замер внесён" },
  // Owner, 2026-12-07: know the moment the client opens the КП. Each manager and
  // owner has their own row (proposals/viewed-notice.ts), so no owners are added here.
  "proposal.viewed": { kind: "proposal_viewed", withOwners: false, title: "Клиент открыл КП" },
  "agreement.signed": { kind: "proposal_accepted", withOwners: true, title: "Клиент принял КП" },
  "proposal.approved": { kind: "proposal_accepted", withOwners: true, title: "Клиент принял КП" },
  // Owner, 2026-11-26: the deposit is the signal to put the work on the calendar.
  "deposit.paid": { kind: "deposit_paid", withOwners: true, title: "Аванс получен — назначьте день монтажа" },
  "lead.whatsapp_message": { kind: "client_message", withOwners: true, title: "Новое сообщение WhatsApp" },
  "lead.sms_reply": { kind: "client_message", withOwners: true, title: "Новое SMS" },
  "messenger.client_message": { kind: "client_message", withOwners: true, title: "Новое сообщение Messenger" },
};

export const PG_PUSH_TYPES = Object.keys(PG_TYPE_KINDS);

export function pgNotificationEvents(rows: PgNotificationRow[], ownerUserIds: string[]): PushEvent[] {
  const events: PushEvent[] = [];
  for (const row of rows) {
    const rule = PG_TYPE_KINDS[row.type_key];
    if (!rule) continue;
    if (rule.onlyTitles && !rule.onlyTitles.includes(row.title)) continue;
    const recipients = new Set([row.recipient_user_id, ...(rule.withOwners ? ownerUserIds : [])]);
    if (row.actor_user_id) recipients.delete(row.actor_user_id);
    events.push({
      key: `pg:notification:${row.notification_id}`,
      kind: rule.kind,
      title: rule.title,
      body: row.message || row.title,
      url: rule.kind === "client_message" ? "/crm/section/inbox" : rule.kind === "proposal_accepted" || rule.kind === "deposit_paid" || rule.kind === "measurement_done" ? "/crm/projects" : "/legacy-crm",
      recipients: [...recipients],
    });
  }
  return events.filter((event) => event.recipients.length > 0);
}

/** A new lead: the owners and its manager, or every manager when nobody has it yet. */
export function newLeadEvents(leads: PgLeadRow[], ownerUserIds: string[], managerUserIds: string[]): PushEvent[] {
  return leads
    .map((lead) => ({
      key: `pg:lead:${lead.lead_id}`,
      kind: "new_lead" as const,
      title: "Новый лид",
      body: [lead.name, lead.source].filter(Boolean).join(" · "),
      url: "/crm/leads",
      recipients: [...new Set([...ownerUserIds, ...(lead.assigned_manager_id ? [lead.assigned_manager_id] : managerUserIds)])],
    }))
    .filter((event) => event.recipients.length > 0);
}
