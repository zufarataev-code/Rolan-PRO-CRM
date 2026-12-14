/** A project from the shell, in the same shape the working CRM stores for a new client and a new order. */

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
  email?: string;
  source?: string;
  serviceId: string;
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
};

export type QuickProjectDraft = {
  client: Record<string, unknown> | null;
  updatedClient: Record<string, unknown> | null;
  order: Record<string, unknown>;
};

const digits = (value: string) => {
  const all = String(value || "").replace(/\D/g, "");
  return all.length > 10 ? all.slice(-10) : all;
};

const text = (value: unknown) => String(value ?? "").trim();

export function searchClients(clients: Array<Record<string, unknown>>, query: string) {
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
  }).slice(0, 8).map((client) => ({
    id: text(client.id),
    name: text(client.name) || `${text(client.firstName)} ${text(client.lastName)}`.trim() || "Клиент",
    phone: text(client.phone),
    email: text(client.email),
    address: text(client.address),
  }));
}

const WORKFLOW = ["Консультация", "Замер", "КП", "Монтаж", "Сдача"];

export function buildQuickProject(
  payload: { clients?: Array<Record<string, unknown>>; orders?: Array<Record<string, unknown>>; archivedOrders?: Array<Record<string, unknown>>; settings?: { pricePerM2?: number } },
  input: QuickProjectInput,
  viewer: { legacyUserId: string },
  now = new Date(),
): QuickProjectDraft {
  const firstName = text(input.firstName) || text(input.name).split(/\s+/)[0] || "";
  const lastName = text(input.lastName) || text(input.name).split(/\s+/).slice(1).join(" ");
  const phone = text(input.phone);
  const address = text(input.address);
  const email = text(input.email).toLowerCase();
  const service = INTAKE_SERVICES.find((item) => item.id === input.serviceId);
  const source = QUICK_SOURCES.find((item) => item.id === input.source)?.id ?? "direct";
  const accountType = input.accountType === "b2b" ? "b2b" : "b2c";
  const relationship = input.relationship === "regular" ? "regular" : "one_time";
  if (firstName.length < 1 && text(input.name).length < 2) throw new Error("Укажите имя клиента");
  if (accountType === "b2c" && lastName.length < 1 && !input.clientId) throw new Error("Укажите фамилию");
  if (digits(phone).length < 10 && !input.clientId) throw new Error("Укажите телефон");
  if (address.length < 3) throw new Error("Укажите адрес проекта");
  if (!service) throw new Error("Выберите услугу");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Проверьте email");
  const companyName = text(input.companyName);
  if (accountType === "b2b" && !input.clientId && companyName.length < 2) throw new Error("Укажите название компании");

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
    street: address,
    unit: "",
    city: "",
    state: "",
    zip: "",
    address,
    contactName: "",
    contactPhone: "",
    notes: "",
    isPrimary: !existing,
    createdAt,
  };
  const extras = (input.objectAddresses ?? []).map((line) => text(line)).filter((line) => line.length > 2 && line.toLowerCase() !== address.toLowerCase());
  const extraRecords = extras.map((line, index) => ({ ...addressRecord, id: `${addressId}_${index + 1}`, label: `Объект ${index + 2}`, address: line, street: line, isPrimary: false }));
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
    updatedClient = { ...existing, addresses: book };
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
      addressStreet: address,
      addressUnit: "",
      addressCity: "",
      addressState: "",
      addressZip: "",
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
  const number = `${prefix}${String(sequence + 1).padStart(3, "0")}`;
  const siteType = input.siteType === "COMMERCIAL" || input.siteType === "RESIDENTIAL"
    ? input.siteType
    : accountType === "b2b" ? "COMMERCIAL" : "RESIDENTIAL";
  const id = `o${(now.getTime() + 1).toString(36)}`;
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
    offeringIds: [],
    filmChoicePending: true,
    serviceType: service.id,
    serviceTypes: [service.id],
    serviceCategory: service.category,
    serviceWorkflow: WORKFLOW,
    leadIntentServiceType: service.id,
    leadIntentServiceLabel: service.title,
    leadSource: source,
    leadIntentCapturedAt: createdAt,
    leadIntentConfidence: "captured",
    executionVariant: "standard_project",
    executionVariantLabel: "Стандартный проект",
    executionRoute: ["Замер", "Единое КП", "Аванс", "Монтаж", "Акт"],
    orderBuilder: {
      directionOnly: true,
      serviceId: service.id,
      serviceTitle: service.title,
      serviceIds: [service.id],
      leadIntentServiceType: service.id,
      leadIntentServiceLabel: service.title,
      leadSource: source,
      variantId: "standard_project",
      variantTitle: "Стандартный проект",
      siteType,
      createdByCards: true,
    },
    extraServices: [],
    extraExpenses: [],
    timeline: [{ at: createdAt, key: "orderCreated", by: viewer.legacyUserId, note: "Создан из формы оболочки" }],
    tags: [service.tag, accountType, relationship === "regular" ? "regular" : "one_time"],
    accountType,
    relationshipType: relationship,
    clientFlow: accountType === "b2b" || relationship === "regular" ? "account" : "retail",
    addressId: text(chosenAddress.id) || addressId,
    addressLabel: text(chosenAddress.label) || "Объект",
    address,
    addressStreet: address,
    addressUnit: "",
    addressCity: "",
    addressState: "",
    addressZip: "",
  };
  return { client, updatedClient, order };
}
