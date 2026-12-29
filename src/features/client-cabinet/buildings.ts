import { clientOrders, historicalDraft, orderAmount, orderSqft } from "./model";
import type { BuildingType, Row, ServicedBuilding } from "./types";

function text(value: unknown) {
  return String(value ?? "").trim();
}

export function readBuildings(payload: Row): ServicedBuilding[] {
  const rows = Array.isArray(payload.servicedBuildings) ? payload.servicedBuildings : [];
  return rows.filter((item) => item && typeof item === "object").map((item) => normalizeBuilding(item as Row)).filter((item) => item.id && item.name);
}

export function normalizeBuilding(raw: Row, now = new Date().toISOString()): ServicedBuilding {
  const type: BuildingType = raw.type === "residential" ? "residential" : "business_center";
  const units = Array.isArray(raw.units) ? raw.units.map((item) => text(item)).filter(Boolean) : text(raw.units).split(/[\n,]/).map((item) => item.trim()).filter(Boolean);
  return {
    id: text(raw.id),
    name: text(raw.name),
    type,
    address: text(raw.address),
    managerClientId: text(raw.managerClientId),
    exclusive: raw.exclusive !== false,
    contractFrom: text(raw.contractFrom).slice(0, 10),
    contractTo: text(raw.contractTo).slice(0, 10),
    units,
    notes: text(raw.notes),
    createdAt: text(raw.createdAt) || now,
    updatedAt: text(raw.updatedAt) || now,
  };
}

export function buildingTypeLabel(type: BuildingType) {
  return type === "residential" ? "ЖК" : "Бизнес-центр";
}

export type BuildingCard = ServicedBuilding & {
  typeLabel: string;
  managerName: string;
  projects: number;
  sqft: number;
  revenue: number;
  projectRows: Array<{ id: string; number: string; unit: string; status: string; sqft: number; revenue: number; clientName: string }>;
};

export function buildingCards(payload: Row, showMoney: boolean): BuildingCard[] {
  const buildings = readBuildings(payload);
  const orders = (Array.isArray(payload.orders) ? payload.orders as Row[] : []).filter((order) => !historicalDraft(order));
  const clients = Array.isArray(payload.clients) ? payload.clients as Row[] : [];
  const nameOf = (id: string) => {
    const client = clients.find((item) => text(item.id) === id);
    return client ? text(client.companyName) || text(client.name) : "";
  };
  return buildings.map((building) => {
    const projectRows = orders.filter((order) => text(order.buildingId) === building.id).map((order) => ({
      id: text(order.id),
      number: text(order.number),
      unit: text(order.unit || order.addressUnit),
      status: text(order.status),
      sqft: orderSqft(order),
      revenue: showMoney ? orderAmount(order) : 0,
      clientName: nameOf(text(order.clientId)),
    }));
    return {
      ...building,
      typeLabel: buildingTypeLabel(building.type),
      managerName: nameOf(building.managerClientId),
      projects: projectRows.length,
      sqft: Math.round(projectRows.reduce((sum, row) => sum + row.sqft, 0) * 10) / 10,
      revenue: showMoney ? Math.round(projectRows.reduce((sum, row) => sum + row.revenue, 0) * 100) / 100 : 0,
      projectRows,
    };
  }).sort((a, b) => a.name.localeCompare(b.name, "ru"));
}

export function applyBuildingToOrder(order: Row, building: ServicedBuilding | null, unit: string): Row {
  if (!building) {
    const next = { ...order };
    delete next.buildingId;
    delete next.unit;
    return next;
  }
  const suite = text(unit);
  const address = suite ? `${building.address}${building.address ? ", " : ""}${suite}` : building.address || text(order.address);
  return { ...order, buildingId: building.id, unit: suite, address: address || order.address, addressUnit: suite || order.addressUnit };
}

export function clientProjectCount(payload: Row, clientId: string) {
  return clientOrders(payload, clientId).length;
}
