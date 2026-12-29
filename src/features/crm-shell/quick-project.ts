/** A project from the shell, in the same shape the working CRM stores for a new client and a new order. */
import { purgedTopProjectNumber } from "../legacy-crm/project-purge";

export const INTAKE_SERVICES = [
  { id: "smart_film", title: "Смарт плёнка", tag: "smart", category: "smart" },
  { id: "solar_film", title: "Солнцезащитная плёнка", tag: "solar", category: "solar" },
  { id: "protective_film", title: "Защитная плёнка", tag: "safety", category: "protective" },
  { id: "decorative_film", title: "Декоративная плёнка", tag: "decorative", category: "decorative" },
  { id: "privacy_film", title: "Приватная плёнка", tag: "privacy", category: "privacy" },
  { id: "general_works", title: "Общее по объекту", tag: "general", category: "general" },
] as const;

export const QUICK_SERVICES = INTAKE_SERVICES;

export const QUICK_SOURCES = [
  { id: "website", title: "Заявка с сайта" },
  { id: "call", title: "Звонок" },
  { id: "whatsapp", title: "WhatsApp" },
  { id: "direct", title: "Прямой" },
  { id: "google", title: "Google" },
  { id: "facebook", title: "Facebook" },
  { id: "instagram", title: "Instagram" },
  { id: "referral", title: "Реферал" },
  { id: "repeat", title: "Повторный" },
] as const;

export const COMPANY_TYPES = [
  ["designer", "Дизайнер интерьера"],
  ["architect", "Архитектор"],
  ["contractor", "Генподрядчик / строитель"],
  ["developer", "Застройщик / девелопер"],
  ["property_management", "Управляющая компания"],
  ["office", "Офис"],
  ["retail", "Магазин / ритейл"],
  ["hospitality", "Ресторан / гостиница"],
  ["other", "Другое"],
] as const;

export const CHANNELS = [
  ["phone", "Телефон"],
  ["whatsapp", "WhatsApp"],
  ["sms", "SMS"],
  ["email", "Email"],
  ["telegram", "Telegram"],
] as const;

export type IntakeContact = { name: string; role: string; decisionMaker: boolean };

export type QuickProjectInput = {
  name?: string;
  firstName?: string;
  lastName?: string;
  phone: string;
  address: string;
  /** The same address laid out on the US card (street, apt/suite, city, state, ZIP). Read from `address` when absent. */
  addressParts?: Partial<AddressParts>;
  email?: string;
  source?: string;
  serviceId?: string;
  clientId?: string;
  accountType?: "b2c" | "b2b";
  relationship?: "one_time" | "regular";
  companyName?: string;
  companyType?: string;
  legalAddress?: string;
  mailingAddress?: string;
  whatsapp?: string;
  telegram?: string;
  instagram?: string;
  facebook?: string;
  preferredChannel?: string;
  language?: string;
  smsConsent?: boolean;
  emailOptOut?: boolean;
  whatsappConsent?: boolean;
  birthday?: string;
  notes?: string;
  siteType?: "RESIDENTIAL" | "COMMERCIAL";
  contacts?: IntakeContact[];
  objectAddresses?: string[];
  lines?: FastOrderLine[];
  /** A finished job typed in afterwards. Sizes are not required. */
  retroactive?: boolean;
  /**
   * A running project moved over from TintWiz (Owner, 2026-12-20: «мы не берём email»). TintWiz cards
   * often have no email, so the email may stay empty; a typed one is still checked.
   */
  fromTintwiz?: boolean;
  /** Where the project came from, for its history. The shell's form leaves it empty. */
  createdNote?: string;
  /** Serviced building this project belongs to, if the manager picked one. */
  buildingId?: string;
  unit?: string;
};

/** One row of the fast order: a service from the price list, with a size the manager typed or a quantity. */
export type FastOrderLine = {
  offeringId: string;
  offeringName: string;
  serviceId: string;
  label: string;
  unit: string;
  qty: number;
  unitPrice: number;
  catalogId?: string;
  noFilm?: boolean;
  widthIn?: number;
  heightIn?: number;
  count?: number;
};

/**
 * Owner, 2026-12-17: the service min/max is a marker for the owner's statistics,
 * not a block, so only a broken price (negative or not a number) is refused.
 * Empty means the price is allowed.
 */
export function fastOrderPriceError(
  lines: FastOrderLine[] | undefined,
  offerings: Array<Record<string, unknown>> | undefined,
  owner: boolean,
) {
  if (owner) return null;
  for (const line of fastOrderRows(lines)) {
    const offering = (offerings ?? []).find((item) => String(item.id ?? "") === line.offeringId);
    if (!offering) continue;
    const price = Number(line.unitPrice);
    if (!Number.isFinite(price) || price < 0) return "Цена услуги должна быть неотрицательным числом.";
  }
  return null;
}

/** Square feet from inches, when the manager typed a width, a height and how many. Otherwise the quantity as entered. */
export function fastOrderQty(line: Pick<FastOrderLine, "unit" | "qty" | "widthIn" | "heightIn" | "count">) {
  const width = Number(line.widthIn) || 0;
  const height = Number(line.heightIn) || 0;
  const count = Number(line.count) || 0;
  if (line.unit === "sqft") {
    if (width > 0 && height > 0 && count > 0) return Math.round(((width * height) / 144) * count * 100) / 100;
    return 0;
  }
  return Math.max(0, Number(line.qty) || 0);
}

export function fastOrderRows(lines: FastOrderLine[] | undefined) {
  return (lines ?? []).map((line, index) => {
    const qty = fastOrderQty(line);
    const unitPrice = Math.max(0, Number(line.unitPrice) || 0);
    const price = Math.round(qty * unitPrice * 100) / 100;
    const base = {
      id: `q${index + 1}`,
      offeringId: line.offeringId,
      offeringName: line.offeringName,
      label: line.label || line.offeringName,
      serviceType: line.serviceId,
      qty,
      unitPrice,
      price,
    };
    if (line.unit === "sqft") {
      return {
        ...base,
        quickProjectLine: true,
        measurementMode: "quick",
        catalogId: line.noFilm ? "" : (line.catalogId || ""),
        ...(line.noFilm ? { noFilm: true } : {}),
        unit: "sqft",
        pricingMode: "unit",
        widthIn: Number(line.widthIn) || 0,
        heightIn: Number(line.heightIn) || 0,
        count: Number(line.count) || 0,
      };
    }
    return { ...base, type: "offering", unit: line.unit || "each" };
  }).filter((line) => line.offeringId && line.qty > 0);
}

export type QuickProjectDraft = {
  client: Record<string, unknown> | null;
  updatedClient: Record<string, unknown> | null;
  order: Record<string, unknown>;
};

const digits = (value: string) => {
  const all = String(value || "").replace(/\D/g, "");
  return all.length > 10 ? all.slice(-10) : all;
};

/**
 * The card this person works as. Same choice as the shell: the card of their
 * role, or the only card they have. The first id in the list is not always
 * that card, and a project assigned to the other one never shows up for them.
 */
export function staffCardId(
  users: Array<Record<string, unknown>> | undefined,
  legacyUserIds: readonly string[] | undefined,
  role: "owner" | "manager",
): string | null {
  const list = Array.isArray(users) ? users : [];
  const cards = (legacyUserIds ?? [])
    .map((id) => list.find((user) => String(user?.id ?? "") === id))
    .filter((user): user is Record<string, unknown> => Boolean(user));
  const match = cards.find((user) => user.role === role) ?? (cards.length === 1 ? cards[0] : undefined);
  const id = match ? String(match.id ?? "") : "";
  return id || null;
}

const text = (value: unknown) => String(value ?? "").trim();

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** What the short form must show before it saves. Empty means the field is fine. */
export function intakeFieldErrors(input: {
  clientId?: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  email?: string;
  address?: string;
  accountType?: string;
  relationship?: string;
  source?: string;
  serviceId?: string;
  companyName?: string;
  /** A project moved from TintWiz or typed in afterwards: the client may have no email. */
  emailOptional?: boolean;
  contactRules?: { email?: boolean; lastName?: boolean };
  /** Owner settings for this stage. Omitted means today's defaults. */
  stageRules?: { firstName?: boolean; lastName?: boolean; phone?: boolean; email?: boolean; address?: boolean };
}) {
  const errors: Record<string, string> = {};
  const needFirst = input.stageRules?.firstName !== false;
  const needLast = input.stageRules ? input.stageRules.lastName === true : input.contactRules?.lastName === true;
  const needPhone = input.stageRules?.phone !== false;
  const needEmail = input.stageRules ? input.stageRules.email === true : input.contactRules?.email === true;
  const needAddress = input.stageRules?.address !== false;
  if (!text(input.clientId)) {
    if (needFirst && text(input.firstName).length < 1) errors.firstName = "Укажите имя";
    if (needLast && !text(input.lastName)) errors.lastName = "Укажите фамилию";
    if (needPhone && digits(text(input.phone)).length < 10) errors.phone = "Укажите телефон";
  }
  const typedEmail = text(input.email).toLowerCase();
  if (typedEmail ? !EMAIL.test(typedEmail) : !text(input.clientId) && needEmail && !input.emailOptional) errors.email = typedEmail ? "Проверьте email" : "Укажите email";
  if (needAddress && text(input.address).length < 3) errors.address = "Укажите адрес проекта";
  if (input.accountType !== "b2b" && input.accountType !== "b2c") errors.accountType = "Выберите тип клиента: B2B или B2C";
  if (input.accountType === "b2b" && input.relationship !== "regular" && input.relationship !== "one_time") {
    errors.relationship = "Укажите, постоянный это клиент или разовый";
  }
  // Owner, 2026-12-17: «B2B — название компании и адрес компании». A company card without its name
  // turned up in the CRM test run; the name is asked here, the rest can still come through the link.
  if (input.accountType === "b2b" && text(input.companyName).length < 2) errors.companyName = "Укажите название компании";
  if (!QUICK_SOURCES.some((item) => item.id === input.source)) errors.source = "Укажите источник";
  return errors;
}

export type ClientHit = {
  id: string;
  name: string;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  address: string;
  addressParts: AddressParts;
  mailingAddress: string;
  whatsapp: string;
  telegram: string;
  instagram: string;
  facebook: string;
  accountType: "" | "b2c" | "b2b";
  relationship: "" | "one_time" | "regular";
  source: string;
  companyName: string;
  legalAddress: string;
};

/** Last-10 phone keys that already have a WhatsApp message, in either direction. */
export function phonesWithWhatsApp(messages: Array<{ channel?: string; from?: string; to?: string }>) {
  const keys = new Set<string>();
  for (const message of messages) {
    if (message.channel !== "whatsapp") continue;
    for (const value of [message.from, message.to]) {
      const key = digits(text(value));
      if (key.length >= 10) keys.add(key);
    }
  }
  return keys;
}

/**
 * A record's address on the US card. Uses its own street/city/state/ZIP when they were filled; a record that
 * kept the whole line in one field (older projects, the short form before 2026-12-17) is laid out from it.
 */
export function storedAddressParts(record: Record<string, unknown>, prefix = "address"): AddressParts {
  const field = (name: string) => text(record[`${prefix}${name}`]) || text(record[name.toLowerCase()]);
  const line = text(record.address);
  const stored: AddressParts = { street: field("Street"), unit: field("Unit"), city: field("City"), state: stateCode(field("State")), zip: field("Zip") };
  const laidOut = Boolean(stored.city || stored.state || stored.zip);
  if (laidOut) {
    // The short form kept the whole line in the street field, and a later backfill only filled the empty
    // city/state/ZIP. Lay that street out too, so «364 N McCadden Pl, Los Angeles, CA 90004» is not doubled.
    if (!stored.street.includes(",")) return stored;
    const fromStreet = splitAddress(stored.street);
    return {
      street: fromStreet.street,
      unit: stored.unit || fromStreet.unit,
      city: stored.city || fromStreet.city,
      state: stored.state || fromStreet.state,
      zip: stored.zip || fromStreet.zip,
    };
  }
  return line ? splitAddress(line) : stored;
}

/** The parts the form sent, or the line laid out when the form sent none. */
export function addressPartsFor(line: string, parts?: Partial<AddressParts>): AddressParts {
  const given: AddressParts = {
    street: text(parts?.street), unit: text(parts?.unit), city: text(parts?.city), state: stateCode(text(parts?.state)), zip: text(parts?.zip),
  };
  if (given.street || given.city || given.zip) return given;
  return splitAddress(line);
}

export function searchClients(clients: Array<Record<string, unknown>>, query: string, whatsappPhones?: ReadonlySet<string>) {
  const q = query.trim().toLowerCase();
  const phone = digits(query);
  if (q.length < 2 && phone.length < 4) return [];
  return clients.filter((client) => {
    const name = `${text(client.name)} ${text(client.firstName)} ${text(client.lastName)} ${text(client.companyName)}`.toLowerCase();
    const email = text(client.email).toLowerCase();
    const hitName = q.length >= 2 && name.includes(q);
    const hitEmail = q.includes("@") && email.includes(q);
    const hitPhone = phone.length >= 4 && digits(text(client.phone)).includes(phone);
    return hitName || hitEmail || hitPhone;
  }).slice(0, 8).map((client) => clientHit(client, whatsappPhones));
}

/** One client as the new-project form fills it in (search hit, or «Новый проект для этого клиента»). */
export function clientHit(client: Record<string, unknown>, whatsappPhones?: ReadonlySet<string>): ClientHit {
  const full = text(client.name);
  const firstName = text(client.firstName) || full.split(/\s+/)[0] || "";
  const lastName = text(client.lastName) || full.split(/\s+/).slice(1).join(" ");
  const phoneNumber = text(client.phone);
  const phoneKey = digits(phoneNumber);
  const storedWhatsapp = text(client.whatsappPhone);
  const whatsapp = storedWhatsapp || (phoneKey && whatsappPhones?.has(phoneKey) ? phoneNumber : "");
  const accountType = client.accountType === "b2b" ? "b2b" : client.accountType === "b2c" ? "b2c" : "";
  const relationship = client.relationshipType === "regular" ? "regular" : client.relationshipType === "one_time" ? "one_time" : "";
  const source = text(client.source);
  return {
    id: text(client.id),
    name: full || `${firstName} ${lastName}`.trim() || "Клиент",
    firstName,
    lastName,
    phone: phoneNumber,
    email: text(client.email),
    address: text(client.address),
    addressParts: storedAddressParts(client),
    mailingAddress: text(client.mailingAddress),
    whatsapp,
    telegram: text(client.telegramUsername).replace(/^@/, ""),
    instagram: text(client.instagramUsername).replace(/^@/, ""),
    facebook: text(client.facebookProfile),
    accountType,
    relationship,
    source: QUICK_SOURCES.some((item) => item.id === source) ? source : "",
    companyName: text(client.companyName),
    legalAddress: text(client.legalAddress),
  };
}

/** Owner, 2026-12-17: «Новый проект для этого клиента» opens the form with this client already chosen. */
export function clientHitById(clients: Array<Record<string, unknown>>, id: string, whatsappPhones?: ReadonlySet<string>) {
  const client = id ? clients.find((item) => text(item.id) === id) : undefined;
  return client ? [clientHit(client, whatsappPhones)] : [];
}

const WORKFLOW = ["Консультация", "Замер", "КП", "Монтаж", "Сдача"];

/** Tag id of a repeat client's project; the working CRM (production-stages.js) shows it as «Повторный». */
export const REPEAT_CLIENT_TAG = "repeat";

/**
 * Owner, 2026-12-17 (voice): a new project for a client found in the list gets «Повторный» — only when that
 * client already has a project. Imported history drafts that the owner has not closed yet do not count.
 */
export function clientProjectCount(orders: Array<Record<string, unknown>> | undefined, clientId: string) {
  if (!clientId) return 0;
  return (orders ?? []).filter((order) => text(order.clientId) === clientId && !(order.quickEntryDraft === true && order.quickProjectImportedCompleted !== true)).length;
}

export function buildQuickProject(
  payload: { clients?: Array<Record<string, unknown>>; orders?: Array<Record<string, unknown>>; archivedOrders?: Array<Record<string, unknown>>; purgedRecords?: unknown; settings?: { pricePerM2?: number } },
  input: QuickProjectInput,
  viewer: { legacyUserId: string },
  now = new Date(),
): QuickProjectDraft {
  const firstName = text(input.firstName) || text(input.name).split(/\s+/)[0] || "";
  const lastName = text(input.lastName) || text(input.name).split(/\s+/).slice(1).join(" ");
  const phone = text(input.phone);
  const parts = addressPartsFor(text(input.address), input.addressParts);
  const address = joinAddress(parts) || text(input.address);
  const email = text(input.email).toLowerCase();
  const service = INTAKE_SERVICES.find((item) => item.id === input.serviceId) ?? null;
  const source = QUICK_SOURCES.find((item) => item.id === input.source)?.id ?? "direct";
  const accountType = input.accountType === "b2b" ? "b2b" : "b2c";
  const relationship = input.relationship === "regular" ? "regular" : "one_time";
  if (firstName.length < 1 && text(input.name).length < 2) throw new Error("Укажите имя клиента");
  if (digits(phone).length < 10 && !input.clientId) throw new Error("Укажите телефон");
  if (address.length < 3) throw new Error("Укажите адрес проекта");
  if (text(input.serviceId) && !service) throw new Error("Выберите услугу");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Проверьте email");
  const companyName = text(input.companyName);
  // The form asks a company's name (intakeFieldErrors); a permanent company can still fill the rest of its
  // details later, through the link.

  const clients = payload.clients ?? [];
  const phoneKey = digits(phone);
  const byPhone = phoneKey ? clients.filter((client) => digits(text(client.phone)) === phoneKey) : [];
  const byEmail = email ? clients.filter((client) => text(client.email).toLowerCase() === email) : [];
  const matchedIds = new Set([...byPhone, ...byEmail].map((client) => text(client.id)));
  if (!input.clientId && matchedIds.size > 1) throw new Error("Найдено несколько клиентов. Выберите карточку в поиске.");
  const existing = input.clientId
    ? clients.find((client) => text(client.id) === input.clientId) ?? null
    : byPhone[0] ?? byEmail[0] ?? null;
  if (input.clientId && !existing) throw new Error("Выбранный клиент не найден");

  const createdAt = now.toISOString();
  const person = [firstName, lastName].filter(Boolean).join(" ");
  const displayName = accountType === "b2b" ? companyName || person : person || text(input.name);
  const addressId = `addr_${now.getTime().toString(36)}`;
  const addressRecord = {
    id: addressId,
    label: "Объект",
    street: parts.street || address,
    unit: parts.unit,
    city: parts.city,
    state: parts.state,
    zip: parts.zip,
    address,
    contactName: "",
    contactPhone: "",
    notes: "",
    isPrimary: !existing,
    createdAt,
  };
  const extras = (input.objectAddresses ?? []).map((line) => text(line)).filter((line) => line.length > 2 && line.toLowerCase() !== address.toLowerCase());
  const extraRecords = extras.map((line, index) => {
    const site = splitAddress(line);
    return { ...addressRecord, ...site, street: site.street || line, id: `${addressId}_${index + 1}`, label: `Объект ${index + 2}`, address: joinAddress(site) || line, isPrimary: false };
  });
  const contacts = (input.contacts ?? []).map((item) => ({
    name: text(item.name),
    role: text(item.role),
    decisionMaker: Boolean(item.decisionMaker),
  })).filter((item) => item.name);
  const lead = contacts.find((item) => item.decisionMaker) ?? contacts[0];

  let client: Record<string, unknown> | null = null;
  let updatedClient: Record<string, unknown> | null = null;
  let clientId = "";
  let chosenAddress: Record<string, unknown> = addressRecord;
  if (existing) {
    clientId = text(existing.id);
    const book = Array.isArray(existing.addresses) ? [...existing.addresses] as Array<Record<string, unknown>> : [];
    const same = book.find((item) => text(item.address).toLowerCase() === address.toLowerCase());
    if (same) chosenAddress = same;
    else book.push(addressRecord, ...extraRecords);
    const nextFirst = text(input.firstName) || text(existing.firstName);
    const nextLast = text(input.lastName) || text(existing.lastName);
    const nextPerson = [nextFirst, nextLast].filter(Boolean).join(" ");
    // A known client who becomes (or stays) a company keeps the company's name, type and legal address on
    // the card; before, only a new card got them and a repeat B2B project left the company blank.
    const nextCompany = accountType === "b2b" ? companyName || text(existing.companyName) : text(existing.companyName);
    updatedClient = {
      ...existing,
      addresses: book,
      firstName: nextFirst,
      lastName: nextLast,
      name: (accountType === "b2b" ? nextCompany || nextPerson : nextPerson) || text(existing.name),
      companyName: nextCompany,
      companyType: accountType === "b2b" ? text(input.companyType) || text(existing.companyType) : text(existing.companyType),
      legalAddress: accountType === "b2b" ? text(input.legalAddress) || text(existing.legalAddress) : text(existing.legalAddress),
      phone: text(input.phone) || text(existing.phone),
      accountType,
      type: accountType === "b2b" ? "commercial" : "residential",
      relationshipType: relationship,
      email: email || text(existing.email),
      source: source || text(existing.source) || "direct",
      mailingAddress: text(input.mailingAddress) || text(existing.mailingAddress),
      whatsappPhone: input.whatsapp !== undefined ? text(input.whatsapp) : text(existing.whatsappPhone),
      telegramUsername: input.telegram !== undefined ? text(input.telegram).replace(/^@/, "") : text(existing.telegramUsername),
      instagramUsername: input.instagram !== undefined ? text(input.instagram).replace(/^@/, "") : text(existing.instagramUsername),
      facebookProfile: input.facebook !== undefined ? text(input.facebook) : text(existing.facebookProfile),
    };
  } else {
    clientId = `c${now.getTime().toString(36)}`;
    client = {
      id: clientId,
      name: displayName,
      firstName,
      lastName,
      companyName: accountType === "b2b" ? companyName : "",
      companyType: accountType === "b2b" ? text(input.companyType) : "",
      contactTitle: accountType === "b2b" ? (lead?.role || "") : "",
      phone,
      email,
      address,
      legalAddress: accountType === "b2b" ? text(input.legalAddress) : "",
      mailingAddress: text(input.mailingAddress),
      whatsappPhone: text(input.whatsapp) || phone,
      telegramUsername: text(input.telegram).replace(/^@/, ""),
      instagramUsername: text(input.instagram).replace(/^@/, ""),
      facebookProfile: text(input.facebook),
      preferredChannel: CHANNELS.some(([id]) => id === input.preferredChannel) ? input.preferredChannel : "phone",
      preferredLanguage: input.language === "ru" ? "ru" : "en",
      smsConsent: Boolean(input.smsConsent),
      emailOptOut: Boolean(input.emailOptOut),
      whatsappConsent: Boolean(input.whatsappConsent),
      source,
      birthday: text(input.birthday),
      notes: text(input.notes),
      contacts,
      accountType,
      type: accountType === "b2b" ? "commercial" : "residential",
      relationshipType: relationship,
      primaryAddressId: addressId,
      addresses: [addressRecord, ...extraRecords],
      addressStreet: parts.street || address,
      addressUnit: parts.unit,
      addressCity: parts.city,
      addressState: parts.state,
      addressZip: parts.zip,
      referralCode: `${(displayName || "CL").slice(0, 3).toUpperCase()}-${1000 + (now.getTime() % 9000)}`,
      referredBy: null,
      createdAt,
      tags: [accountType, relationship === "regular" ? "regular" : "one_time"],
    };
  }

  const day = createdAt.slice(2, 10).replace(/-/g, "");
  const prefix = `R-${day}-`;
  const allNumbers = [...(payload.orders ?? []), ...(payload.archivedOrders ?? [])];
  let sequence = allNumbers.length;
  for (const order of allNumbers) {
    const match = /-(\d+)$/.exec(text(order.number));
    if (match) sequence = Math.max(sequence, Number(match[1]));
  }
  // A project deleted for good keeps its number reserved (owner, 2026-12-18).
  sequence = Math.max(sequence, purgedTopProjectNumber(payload as Record<string, unknown>));
  const number = `${prefix}${String(sequence + 1).padStart(3, "0")}`;
  const siteType = input.siteType === "COMMERCIAL" || input.siteType === "RESIDENTIAL"
    ? input.siteType
    : accountType === "b2b" ? "COMMERCIAL" : "RESIDENTIAL";
  const id = `o${(now.getTime() + 1).toString(36)}`;
  const rows = fastOrderRows(input.lines);
  const sized = rows.some((line) => line.unit === "sqft");
  const serviceIds = [...new Set([service?.id, ...rows.map((line) => String(line.serviceType || ""))].filter(Boolean))];
  const order = {
    id,
    number,
    clientId,
    status: "new",
    managerId: viewer.legacyUserId,
    measurerId: null,
    installerIds: [],
    createdAt,
    pricePerM2: Number(payload.settings?.pricePerM2) || 0,
    complexity: "standard",
    distanceKm: 0,
    marketing: 0,
    paid: 0,
    paymentTerms: "deposit_before_work",
    measurements: { rooms: [] },
    siteType,
    clientNotificationsMuted: true,
    clientNotificationsPreferenceUpdatedAt: createdAt,
    notes: text(input.notes),
    offeringIds: [...new Set(rows.map((line) => String(line.offeringId)))],
    filmChoicePending: rows.length === 0,
    ...(sized ? { measurementBy: "client" as const } : {}),
    serviceType: service?.id || "",
    serviceTypes: serviceIds,
    serviceCategory: service?.category || "",
    serviceWorkflow: WORKFLOW,
    leadIntentServiceType: service?.id || "",
    leadIntentServiceLabel: service?.title || "",
    leadSource: source,
    leadIntentCapturedAt: createdAt,
    leadIntentConfidence: "captured",
    executionVariant: "standard_project",
    executionVariantLabel: "Стандартный проект",
    executionRoute: ["Замер", "Единое КП", "Аванс", "Монтаж", "Акт"],
    orderBuilder: {
      directionOnly: rows.length === 0,
      serviceId: service?.id || "",
      serviceTitle: service?.title || "",
      serviceIds: service ? [service.id] : [],
      leadIntentServiceType: service?.id || "",
      leadIntentServiceLabel: service?.title || "",
      leadSource: source,
      variantId: "standard_project",
      variantTitle: "Стандартный проект",
      siteType,
      createdByCards: true,
    },
    extraServices: rows,
    extraExpenses: [],
    timeline: [{ at: createdAt, key: "orderCreated", by: viewer.legacyUserId, note: text(input.createdNote) || (input.retroactive ? "Внесён задним числом из формы оболочки" : input.fromTintwiz ? "Перенесён из TintWiz" : "Создан из формы оболочки") }],
    ...(input.retroactive ? { quickEntry: true, historyMode: true } : {}),
    ...(input.fromTintwiz ? { importedFrom: "tintwiz" } : {}),
    tags: [service?.tag, accountType, relationship === "regular" ? "regular" : "one_time"].filter(Boolean),
    ...(existing && clientProjectCount(payload.orders, clientId) > 0 ? { statusTags: [REPEAT_CLIENT_TAG], statusTagsUpdatedAt: createdAt } : {}),
    accountType,
    relationshipType: relationship,
    clientFlow: accountType === "b2b" || relationship === "regular" ? "account" : "retail",
    addressId: text(chosenAddress.id) || addressId,
    addressLabel: text(chosenAddress.label) || "Объект",
    address: text(chosenAddress.address) || address,
    addressStreet: text(chosenAddress.street) || parts.street || address,
    addressUnit: text(chosenAddress.unit) || parts.unit,
    addressCity: text(chosenAddress.city) || parts.city,
    addressState: text(chosenAddress.state) || parts.state,
    addressZip: text(chosenAddress.zip) || parts.zip,
    ...(text(input.buildingId) ? { buildingId: text(input.buildingId), unit: text(input.unit) } : {}),
  };
  return { client, updatedClient, order };
}import { joinAddress, splitAddress, stateCode, type AddressParts } from "./address-suggest";

