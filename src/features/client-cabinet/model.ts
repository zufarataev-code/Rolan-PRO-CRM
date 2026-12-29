import { clientIsB2b, clientIsRegular } from "./settings";
import { STATUS_EN, type BonusEntry, type CabinetBonusView, type CabinetContact, type CabinetOrderItem, type CabinetPhoto, type CabinetWorkItem, type ClientCabinetView, type Row, type ServicedBuilding } from "./types";

const INTERNAL = /materialCost|installerCost|profit|margin|payroll|себестоим|марж|зарплат/i;
const DONE = new Set(["completed", "review_received", "act_signed", "installation_done"]);

function text(value: unknown) {
  return String(value ?? "").trim();
}

function money(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function list(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter((item) => item && typeof item === "object") as Row[] : [];
}

export function historicalDraft(order: Row) {
  return order.quickEntryDraft === true && order.quickProjectImportedCompleted !== true;
}

export function orderSqft(order: Row) {
  const rooms = list((order.measurements as Row | undefined)?.rooms);
  let area = 0;
  for (const room of rooms) {
    for (const win of list(room.windows)) {
      const w = Number(win.width) || 0;
      const h = Number(win.height) || 0;
      const qty = Number(win.qty) || 1;
      // Working CRM stores window sizes in millimetres.
      if (w > 0 && h > 0) area += ((w * h) / 1_000_000) * 10.7639104167 * qty;
    }
  }
  if (area > 0) return Math.round(area * 10) / 10;
  for (const line of list(order.extraServices)) {
    if (String(line.unit ?? "") === "sqft") area += Number(line.qty) || 0;
  }
  return Math.round(area * 10) / 10;
}

export function orderAmount(order: Row) {
  let film = 0;
  const rooms = list((order.measurements as Row | undefined)?.rooms);
  for (const room of rooms) {
    for (const win of list(room.windows)) {
      film += orderSqft({ measurements: { rooms: [{ windows: [win] }] } }) * (Number(win.pricePerSqft) || 0);
    }
  }
  let extras = 0;
  for (const line of list(order.extraServices)) {
    const priced = Number(line.price);
    extras += Number.isFinite(priced) && priced > 0 ? priced : (Number(line.qty) || 0) * (Number(line.unitPrice) || 0);
  }
  const sum = film + extras;
  if (sum > 0) return Math.round(sum * 100) / 100;
  return money(order.total ?? order.price ?? order.amount ?? order.proposalTotal);
}

export function orderPaid(order: Row) {
  const payments = list(order.payments);
  if (payments.length) return Math.round(payments.reduce((sum, item) => sum + money(item.amount), 0) * 100) / 100;
  return money(order.paid);
}

function photoUrl(value: unknown) {
  const raw = typeof value === "string" ? value : text((value as Row | undefined)?.url || (value as Row | undefined)?.dataUrl || (value as Row | undefined)?.src);
  if (!raw) return "";
  if (raw.startsWith("data:image/")) return raw;
  if (raw.startsWith("/") || /^https?:\/\//i.test(raw)) return raw;
  return "";
}

function photosOf(order: Row): CabinetPhoto[] {
  const photos: CabinetPhoto[] = [];
  for (const item of list(order.photos).concat(Array.isArray(order.photos) ? [] : [])) {
    const url = photoUrl(item);
    if (!url) continue;
    const category = text((item as Row).category);
    photos.push({ url, label: category === "after" ? "After" : category === "before" ? "Before" : "Photo" });
    if (photos.length >= 12) break;
  }
  if (!photos.length && Array.isArray(order.photos)) {
    for (const item of order.photos) {
      const url = photoUrl(item);
      if (url) photos.push({ url, label: "Photo" });
      if (photos.length >= 12) break;
    }
  }
  return photos;
}

function servicesOf(order: Row) {
  const names = list(order.extraServices).map((line) => text(line.label || line.offeringName || line.serviceTitle)).filter(Boolean);
  if (names.length) return names.join(", ");
  const types = Array.isArray(order.serviceTypes) ? order.serviceTypes.map(text).filter(Boolean) : [];
  if (types.length) return types.join(", ");
  return text(order.serviceType) || "Window film";
}

function addressOf(order: Row, client: Row) {
  return text(order.address) || text(client.address);
}

function proposalOf(order: Row, payload: Row) {
  const proposals = list(payload.proposals).concat(list(payload.premiumProposals), list(order.premiumProposals));
  const mine = proposals
    .filter((item) => text(item.orderId) === text(order.id) || text(item.id) === text(order.proposalId))
    .filter((item) => text(item.status) !== "Cancelled" && text(item.status) !== "Superseded")
    .sort((a, b) => (Number(b.version) || 1) - (Number(a.version) || 1));
  const published = mine.find((item) => text(item.canonicalPublicUrl) || text(item.token) || text(item.accessToken) || text(item.access_token));
  if (!published) return { url: "", status: text(order.proposalStatus) };
  const token = text(published.accessToken || published.access_token || published.token);
  const url = text(published.canonicalPublicUrl) || (token ? `/proposal/${encodeURIComponent(token)}` : "");
  return { url, status: text(published.status) || "Proposal" };
}

function paymentsOf(order: Row) {
  const rows = list(order.payments).map((item) => ({
    amount: money(item.amount),
    date: text(item.date || item.at).slice(0, 10),
    method: text(item.method) || "Payment",
  })).filter((item) => item.amount > 0);
  if (!rows.length && money(order.paid) > 0) {
    rows.push({ amount: money(order.paid), date: text(order.paidAt).slice(0, 10), method: text(order.paymentMethod) || "Payment" });
  }
  return rows;
}

function contactsOf(client: Row): CabinetContact[] {
  const extra = list(client.cabinetContacts).concat(list(client.contacts));
  const seen = new Set<string>();
  const rows: CabinetContact[] = [];
  const push = (item: Row, fallbackRole: string) => {
    const name = text(item.name || [item.firstName, item.lastName].filter(Boolean).join(" "));
    if (!name) return;
    const key = name.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    rows.push({
      id: text(item.id) || `ct_${rows.length + 1}`,
      name,
      role: text(item.role || item.contactTitle) || fallbackRole,
      phone: text(item.phone),
      email: text(item.email),
    });
  };
  push({ name: text(client.contactName) || text(client.name), role: text(client.contactTitle), phone: client.phone, email: client.email }, clientIsB2b(client) ? "Primary contact" : "Client");
  for (const item of extra) push(item, "Contact");
  return rows;
}

function objectsOf(client: Row) {
  const book = list(client.addresses).map((item) => ({ label: text(item.label) || "Object", address: text(item.address) })).filter((item) => item.address);
  if (!book.length && text(client.address)) book.push({ label: "Object", address: text(client.address) });
  return book;
}

function bonusEntries(client: Row): BonusEntry[] {
  return list(client.bonusLedger).map((item, index) => ({
    id: text(item.id) || `b${index + 1}`,
    at: text(item.at),
    kind: item.kind === "paid" ? "paid" as const : "accrued" as const,
    amount: money(item.amount),
    note: text(item.note),
    by: text(item.by),
  })).filter((item) => item.amount !== 0);
}

export function bonusView(client: Row, clients: Row[]): CabinetBonusView {
  const entries = bonusEntries(client);
  const accrued = Math.round(entries.filter((item) => item.kind === "accrued").reduce((sum, item) => sum + item.amount, 0) * 100) / 100;
  const paid = Math.round(entries.filter((item) => item.kind === "paid").reduce((sum, item) => sum + item.amount, 0) * 100) / 100;
  const invited = clients.filter((item) => text(item.referredBy) === text(client.id)).length;
  return {
    accrued,
    paid,
    balance: Math.round((accrued - paid) * 100) / 100,
    referralCode: text(client.referralCode),
    invited,
    entries: entries.map(({ at, kind, amount, note }) => ({ at, kind, amount, note })),
  };
}

function buildingOf(order: Row, buildings: ServicedBuilding[]) {
  return buildings.find((item) => item.id === text(order.buildingId)) ?? null;
}

export function clientOrders(payload: Row, clientId: string) {
  return list(payload.orders).filter((order) => text(order.clientId) === clientId && !historicalDraft(order));
}

/** Customer-safe cabinet. Internal cost, margin and payroll never leave this function. */
export function buildClientCabinetView(payload: Row, client: Row, buildings: ServicedBuilding[] = []): ClientCabinetView {
  const orders = clientOrders(payload, text(client.id)).sort((a, b) => text(b.createdAt).localeCompare(text(a.createdAt)));
  const clients = list(payload.clients);
  const timeline: CabinetWorkItem[] = orders.filter((order) => DONE.has(text(order.status)) || text(order.installationDoneAt) || text(order.actSignedAt)).map((order) => {
    const building = buildingOf(order, buildings);
    const actSigned = Boolean(order.actSignedAt) || ["act_signed", "completed", "review_received"].includes(text(order.status));
    return {
      id: text(order.id),
      number: text(order.number) || "Project",
      object: addressOf(order, client),
      unit: text(order.unit || order.addressUnit),
      buildingName: building?.name || "",
      date: text(order.installationDoneAt || order.actSignedAt || order.completedAt || order.createdAt).slice(0, 10),
      services: servicesOf(order),
      sqft: orderSqft(order),
      photos: photosOf(order),
      actSigned,
      actLabel: actSigned ? "Act signed" : "Act pending",
    };
  });
  const orderItems: CabinetOrderItem[] = orders.map((order) => {
    const amount = orderAmount(order);
    const paid = orderPaid(order);
    const proposal = proposalOf(order, payload);
    return {
      id: text(order.id),
      number: text(order.number) || "Project",
      status: text(order.status),
      statusLabel: STATUS_EN[text(order.status)] || text(order.status) || "Open",
      amount,
      paid,
      balance: Math.max(0, Math.round((amount - paid) * 100) / 100),
      address: addressOf(order, client),
      proposalUrl: proposal.url,
      proposalStatus: proposal.status,
      payments: paymentsOf(order),
    };
  });
  const view: ClientCabinetView = {
    clientId: text(client.id),
    name: text(client.companyName) || text(client.name) || "Client",
    accountLabel: clientIsB2b(client) ? "Business account" : "Client account",
    relationshipLabel: clientIsRegular(client) ? "Regular client" : "Client",
    contacts: contactsOf(client),
    objects: objectsOf(client),
    timeline,
    orders: orderItems,
    bonuses: bonusView(client, clients),
  };
  const dumped = JSON.stringify(view);
  if (INTERNAL.test(dumped)) {
    throw new Error("Cabinet view included an internal field.");
  }
  return view;
}

export function clientDisplayName(client: Row) {
  return text(client.companyName) || text(client.name) || "Клиент";
}
