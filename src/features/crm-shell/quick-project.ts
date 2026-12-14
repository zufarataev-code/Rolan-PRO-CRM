/** A short project from the shell. The record is the same shape the working CRM stores. */

export const QUICK_SERVICES = [
  { id: "smart_film", title: "Смарт плёнка" },
  { id: "solar_film", title: "Солнцезащитная плёнка" },
  { id: "decorative_film", title: "Декоративная плёнка" },
  { id: "privacy_film", title: "Матовая плёнка" },
] as const;

export const QUICK_SOURCES = [
  { id: "direct", title: "Прямой" },
  { id: "google", title: "Google" },
  { id: "facebook", title: "Facebook" },
  { id: "instagram", title: "Instagram" },
  { id: "referral", title: "Реферал" },
  { id: "repeat", title: "Повторный" },
] as const;

export type QuickProjectInput = {
  name: string;
  phone: string;
  address: string;
  source: string;
  serviceId: string;
};

export type QuickProjectDraft = {
  client: Record<string, unknown> | null;
  order: Record<string, unknown>;
};

const digits = (value: string) => {
  const all = value.replace(/\D/g, "");
  return all.length > 10 ? all.slice(-10) : all;
};

export function buildQuickProject(
  payload: { clients?: Array<Record<string, unknown>>; orders?: Array<Record<string, unknown>> },
  input: QuickProjectInput,
  viewer: { legacyUserId: string },
  now = new Date(),
): QuickProjectDraft {
  const name = input.name.trim();
  const phone = input.phone.trim();
  const address = input.address.trim();
  const service = QUICK_SERVICES.find((item) => item.id === input.serviceId);
  const source = QUICK_SOURCES.find((item) => item.id === input.source)?.id ?? "direct";
  if (name.length < 2) throw new Error("Укажите имя клиента");
  if (digits(phone).length < 10) throw new Error("Укажите телефон");
  if (!service) throw new Error("Выберите услугу");
  const phoneKey = digits(phone);
  const existing = (payload.clients ?? []).find((client) => digits(String(client.phone ?? "")) === phoneKey);
  const createdAt = now.toISOString();
  const clientId = existing ? String(existing.id) : `c${now.getTime().toString(36)}`;
  const client = existing
    ? null
    : {
        id: clientId,
        name,
        phone,
        email: "",
        address,
        source,
        type: "b2c",
        accountType: "b2c",
        relationshipType: "one_time",
        createdAt,
      };
  const day = createdAt.slice(2, 10).replace(/-/g, "");
  const prefix = `R-${day}-`;
  const used = (payload.orders ?? []).filter((order) => String(order.number ?? "").startsWith(prefix)).length + 1;
  const number = `${prefix}${String(used).padStart(3, "0")}`;
  const id = `o${now.getTime().toString(36)}`;
  const order = {
    id,
    number,
    clientId,
    status: "new",
    managerId: viewer.legacyUserId,
    measurerId: null,
    installerIds: [],
    createdAt,
    pricePerM2: 0,
    complexity: "standard",
    distanceKm: 0,
    marketing: 0,
    paid: 0,
    paymentTerms: "deposit_before_work",
    measurements: { rooms: [] },
    siteType: "RESIDENTIAL",
    clientNotificationsMuted: true,
    notes: "",
    serviceType: service.id,
    serviceTypes: [service.id],
    leadSource: source,
    tags: [service.id.replace("_film", "")],
    extraServices: [],
    extraExpenses: [],
    timeline: [{ at: createdAt, key: "orderCreated", by: viewer.legacyUserId, note: "Создан из краткой формы" }],
    address,
  };
  return { client, order };
}
