/**
 * Default room names for a measurement. The owner can edit both lists in Settings;
 * these values are the starting lists only. Existing measurements without a stored
 * property type stay residential and are not rewritten.
 */

export type MeasurementPropertyType = "residential" | "commercial";

export type RoomPreset = {
  id: string;
  name: string;
  nameEn: string;
  numbered?: boolean;
  facade?: boolean;
  custom?: boolean;
  archived?: boolean;
};

export const DEFAULT_RESIDENTIAL_ROOM_PRESETS: RoomPreset[] = [
  { id: "living", name: "Гостиная", nameEn: "Living room" },
  { id: "bedroom", name: "Спальня", nameEn: "Bedroom" },
  { id: "kitchen", name: "Кухня", nameEn: "Kitchen" },
  { id: "dining", name: "Столовая", nameEn: "Dining room" },
  { id: "bathroom", name: "Ванная", nameEn: "Bathroom" },
  { id: "study", name: "Кабинет", nameEn: "Office" },
  { id: "hallway", name: "Коридор", nameEn: "Hallway" },
  { id: "entry", name: "Вход / фойе", nameEn: "Entry / Foyer" },
  { id: "garage", name: "Гараж", nameEn: "Garage" },
  { id: "patio", name: "Патио / зимний сад", nameEn: "Patio / Sunroom" },
  { id: "custom", name: "Своё название", nameEn: "Custom name", custom: true },
];

export const DEFAULT_COMMERCIAL_ROOM_PRESETS: RoomPreset[] = [
  { id: "office", name: "Офис", nameEn: "Office", numbered: true },
  { id: "facade", name: "Фасадные окна", nameEn: "Facade windows", facade: true },
  { id: "reception", name: "Ресепшен", nameEn: "Reception" },
  { id: "meeting", name: "Переговорная", nameEn: "Conference room", numbered: true },
  { id: "conference", name: "Конференц-зал", nameEn: "Conference hall" },
  { id: "openspace", name: "Опен-спейс", nameEn: "Open space" },
  { id: "executive", name: "Кабинет руководителя", nameEn: "Executive office" },
  { id: "storefront", name: "Витрина", nameEn: "Storefront" },
  { id: "entrance", name: "Входная группа", nameEn: "Entrance" },
  { id: "corridor", name: "Коридор", nameEn: "Hallway" },
  { id: "kitchen", name: "Кухня/столовая", nameEn: "Kitchen / dining" },
  { id: "restroom", name: "Санузел", nameEn: "Restroom" },
  { id: "partitions", name: "Стеклянные перегородки", nameEn: "Glass partitions" },
  { id: "custom", name: "Своё название", nameEn: "Custom name", custom: true },
];

export const FACADE_SIDES = [
  { ru: "Север", en: "North" },
  { ru: "Юг", en: "South" },
  { ru: "Восток", en: "East" },
  { ru: "Запад", en: "West" },
] as const;

export function defaultRoomPresets(type: MeasurementPropertyType): RoomPreset[] {
  return (type === "commercial" ? DEFAULT_COMMERCIAL_ROOM_PRESETS : DEFAULT_RESIDENTIAL_ROOM_PRESETS).map((item) => ({ ...item }));
}

export function normalizeMeasurementPropertyType(value: unknown): MeasurementPropertyType | "" {
  const raw = String(value || "").trim().toLowerCase();
  if (raw === "commercial" || raw === "коммерческое") return "commercial";
  if (raw === "residential" || raw === "резиденция") return "residential";
  return "";
}

export function clientLooksB2B(order: { accountType?: unknown; companyName?: unknown; clientId?: unknown } | null | undefined, client?: { accountType?: unknown; segment?: unknown; type?: unknown; companyName?: unknown } | null) {
  const account = String(order?.accountType || client?.accountType || client?.segment || client?.type || "").trim().toLowerCase();
  const company = String(client?.companyName || order?.companyName || "").trim();
  return account === "b2b" || account === "commercial" || company.length > 0;
}

export function measurementHasRooms(order: { measurements?: { rooms?: unknown[] } } | null | undefined) {
  return Array.isArray(order?.measurements?.rooms) && order!.measurements!.rooms!.length > 0;
}

/** Stored type wins. Existing rooms without a type stay residential. A new measurement defaults from B2B. */
export function resolveMeasurementPropertyType(
  order: { measurements?: { propertyType?: unknown; rooms?: unknown[] }; accountType?: unknown; companyName?: unknown } | null | undefined,
  client?: { accountType?: unknown; segment?: unknown; type?: unknown; companyName?: unknown } | null,
): MeasurementPropertyType {
  const stored = normalizeMeasurementPropertyType(order?.measurements?.propertyType);
  if (stored) return stored;
  if (measurementHasRooms(order)) return "residential";
  return clientLooksB2B(order, client) ? "commercial" : "residential";
}

export function nextNumberedRoomName(base: string, existingNames: string[]) {
  const root = String(base || "").trim();
  const taken = new Set(existingNames.map((name) => String(name || "").trim().toLowerCase()));
  let index = 1;
  while (taken.has(`${root} ${index}`.toLowerCase())) index += 1;
  return `${root} ${index}`;
}

export function facadeRoomName(base: string, side = "", floor = "") {
  const parts = [String(base || "").trim() || "Фасадные окна"];
  if (side) parts.push(side);
  if (floor) parts.push(`Этаж ${floor}`);
  return parts.join(" · ");
}
