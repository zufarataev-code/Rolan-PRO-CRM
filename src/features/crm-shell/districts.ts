/**
 * District totals for the owner and manager calendar.
 * A district is the city or neighbourhood of the project address.
 * QA / META TEST rows and the owner's own and Galina's client cards stay out.
 */

export type DistrictPeriod = "3" | "6" | "12" | "all";

export type DistrictOrder = {
  id: string;
  number?: string;
  clientId?: string;
  managerId?: string;
  createdAt?: string;
  installationAt?: string;
  address?: string;
  addressCity?: string;
  addressNeighborhood?: string;
  neighborhood?: string;
  archived?: boolean;
  status?: string;
  quickEntryDraft?: boolean;
  quickProjectImportedCompleted?: boolean;
};

export type DistrictClient = {
  id: string;
  name?: string;
  address?: string;
  addressCity?: string;
  addressNeighborhood?: string;
};

export type DistrictRow = {
  name: string;
  orders: number;
  revenue: number | null;
  average: number | null;
  projectIds: string[];
};

const EXCLUDED_NAME = /zufar|galina|атаев|атаева/i;
const EXCLUDED_MARK = /\bqa\b|meta[\s_-]*test|contrast test/i;

export function districtPeriodStart(period: DistrictPeriod, now = new Date()) {
  if (period === "all") return null;
  const months = period === "3" ? 3 : period === "6" ? 6 : 12;
  const start = new Date(now.getTime());
  start.setMonth(start.getMonth() - months);
  return start;
}

export function districtExcluded(order: DistrictOrder, client?: DistrictClient | null) {
  const name = String(client?.name || "");
  const mark = `${name} ${order.number || ""} ${order.address || ""}`;
  if (EXCLUDED_NAME.test(name)) return true;
  if (EXCLUDED_MARK.test(mark)) return true;
  if (order.archived) return true;
  if (order.quickEntryDraft === true && order.quickProjectImportedCompleted !== true) return true;
  return false;
}

function cleanCity(value: string) {
  return value.replace(/\b\d{5}(?:-\d{4})?\b/g, "").replace(/\b(CA|California)\b/gi, "").replace(/\s+/g, " ").trim();
}

/** City or neighbourhood of the project. The client card is used only when the project has no address of its own. */
export function districtName(order: DistrictOrder, client?: DistrictClient | null, geocache?: Record<string, { city?: string; locality?: string } | null>) {
  const hood = String(order.addressNeighborhood || order.neighborhood || "").trim();
  const city = String(order.addressCity || "").trim();
  if (hood && city) return `${hood}, ${city}`;
  if (city) return city;
  if (hood) return hood;
  const address = String(order.address || "").trim();
  const cached = address ? geocache?.[address.toLowerCase()] : null;
  const cachedCity = String(cached?.city || cached?.locality || "").trim();
  if (cachedCity) return cachedCity;
  const fromAddress = cityFromAddress(address);
  if (fromAddress) return fromAddress;
  const clientHood = String(client?.addressNeighborhood || "").trim();
  const clientCity = String(client?.addressCity || "").trim();
  if (clientHood && clientCity) return `${clientHood}, ${clientCity}`;
  if (clientCity) return clientCity;
  if (clientHood) return clientHood;
  return cityFromAddress(String(client?.address || "")) || "Без района";
}

function cityFromAddress(address: string) {
  const parts = address.split(",").map((part) => part.trim()).filter(Boolean);
  if (parts.length >= 3) return cleanCity(parts[parts.length - 2]);
  if (parts.length === 2) return cleanCity(parts[1]) || cleanCity(parts[0]);
  return "";
}

function orderTime(order: DistrictOrder) {
  const raw = order.createdAt || order.installationAt || "";
  const time = raw ? new Date(raw).getTime() : NaN;
  return Number.isFinite(time) ? time : 0;
}

export function aggregateDistricts(input: {
  orders: DistrictOrder[];
  clients: DistrictClient[];
  period: DistrictPeriod;
  now?: Date;
  geocache?: Record<string, { city?: string; locality?: string } | null>;
  revenueOf: (order: DistrictOrder) => number;
  canSeeMoney: (order: DistrictOrder) => boolean;
}): { rows: DistrictRow[]; showMoney: boolean } {
  const clients = new Map(input.clients.map((client) => [client.id, client]));
  const start = districtPeriodStart(input.period, input.now ?? new Date());
  const groups = new Map<string, { orders: number; revenue: number; moneyOrders: number; projectIds: string[] }>();
  let moneySeen = false;
  let moneyHidden = false;
  for (const order of input.orders) {
    const client = order.clientId ? clients.get(order.clientId) : undefined;
    if (districtExcluded(order, client)) continue;
    const time = orderTime(order);
    if (start && (!time || time < start.getTime())) continue;
    const name = districtName(order, client, input.geocache);
    const row = groups.get(name) ?? { orders: 0, revenue: 0, moneyOrders: 0, projectIds: [] };
    row.orders += 1;
    row.projectIds.push(order.id);
    if (input.canSeeMoney(order)) {
      moneySeen = true;
      row.moneyOrders += 1;
      row.revenue += Number(input.revenueOf(order)) || 0;
    } else {
      moneyHidden = true;
    }
    groups.set(name, row);
  }
  const showMoney = moneySeen && !moneyHidden ? true : moneySeen;
  const rows = [...groups.entries()]
    .map(([name, row]) => {
      const revenue = showMoney ? Number(row.revenue.toFixed(2)) : null;
      const average = showMoney && row.moneyOrders ? Number((row.revenue / row.moneyOrders).toFixed(2)) : null;
      return { name, orders: row.orders, revenue, average, projectIds: row.projectIds };
    })
    .sort((a, b) => b.orders - a.orders || a.name.localeCompare(b.name, "ru"));
  return { rows, showMoney };
}
