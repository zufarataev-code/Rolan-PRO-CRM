// Money in cents, surfaces in hundredths of a square foot. This is a management estimate only.
export const labels = {
  solar: "Солнцезащитная",
  decor: "Декоративная",
  s8: "Защитная 8 mil",
  s12: "Защитная 12 mil",
  s14: "Защитная 14 mil",
  s24: "Защитная 24 mil",
  s6: "Защитная 6 mil",
  sx: "Защитная, толщина неизвестна",
  smart: "Smart",
  removal: "Снятие",
  privacy: "Приватная, нужна модель",
  s4: "Защитная 4 mil",
  "?": "Не определена",
};
export type Film = keyof typeof labels;
export type Line = { k: Film; a: number; n: number; src: string; models: string[]; roll?: number | null; sizes?: string[]; widths?: string };
export const workLabels = {
  done: "Закрыт в TintWiz",
  crm: "Сдан в CRM",
  sheet: "По учёту работ",
  carry: "Переходящий заказ",
  nodate: "Оплачен без даты монтажа",
  verify: "Сверить выполнение",
  auto: "Перенос из календаря",
  payment: "Промежуточный платёж",
};
export type Work = { state: keyof typeof workLabels; day: string; basis: string[]; team: string[]; posted: boolean; assigned: boolean; protectedPay: boolean; hold: boolean; extrasCents?: number | null };
export const installed = (w?: Work) => !!w && ["done", "crm", "sheet"].includes(w.state);
export function twoShares(work: number | null) {
  if (work == null) return [null, null];
  const first = Math.round(work / 2);
  return [first, work - first];
}

export type Order = {
  id: string;
  c: string;
  po: string;
  status: string;
  inv: string;
  bill: number | null;
  paid: number | null;
  price: number | null;
  date: string;
  day: string;
  area: number;
  panes: number;
  lines: Line[];
  flags: string[];
  hint: string;
  installers: string;
  history?: Work;
  loc: string;
  crm: string;
  crmPaid: number | null;
  internal: string;
  invoice: string;
};
// Use one bucket per job so that mixed scopes do not duplicate invoice receipts.
export function workCategory(o: Pick<Order, "lines" | "hint">) {
  const types = o.lines.length ? o.lines.map(l => l.k) : o.hint.split(", ");
  const buckets = new Set(types.map(k => {
    if (k === "solar" || k === "smart" || k === "decor" || k === "removal") return labels[k];
    return /^s(x|[0-9]+)$/.test(k) ? "Защитная" : "Уточнить";
  }));
  if (buckets.size > 1) buckets.delete(labels.removal);
  if (buckets.has("Уточнить")) return "Уточнить";
  return buckets.size === 1 ? [...buckets][0] : "Смешанные";
}

export type Person = {
  id: string;
  name: string;
  company: string;
  crm: string;
  segment: string;
  created: boolean;
  closed: number;
  paidJobs: number;
};
export type Entry = {
  date: string;
  channel: string;
  agency?: boolean;
  cents: number;
  source?: string;
  link?: string;
  receipt?: string;
  paypal?: string;
};
// Rates are supplied only inside the owner's authenticated import. No company-specific
// buying rates or payroll amounts are committed to the repository.
export type OwnerRateProfile = {
  effectiveDate: string;
  material: Partial<Record<Film, number>>;
  labor: Partial<Record<Film, number>>;
  dispatchMinimum: number;
  managerPercent: number | null;
};
export type PayrollTransfer = {
  id: string;
  date: string;
  recipient: string;
  method: "BMO_ZELLE" | "CHASE_ZELLE" | "PAYPAL";
  cents: number;
  classification: "salary" | "reimbursement" | "unclassified";
  verifiedBank: boolean;
  sourceNote: string;
};
/** Verified legacy source data, separate from the operational line allocation.
 * Dimensions represent measured source glass, not confirmed material usage or stock. */
export type HistoricalSource = {
  code: string;
  internal: string;
  status: string;
  direction: string;
  evidence: string[];
  glassArea: number | null;
  windows: { room: string; film: string; qty: number; widthIn: number; heightIn: number; operation: "film_scope" | "removal" }[];
  green: boolean;
  greenValue: number | null;
  greenValueBasis: "invoice" | "approved_quote" | "unresolved" | "not_green";
  datedReceipts: { invoice: string; date: string; cents: number }[];
  hold: boolean;
};
export type History = {
  version: 1;
  asOf: string;
  clients: Record<string, Person>;
  rows: Order[];
  bank: Entry[];
  receipts: Entry[];
  projectScope?: { from: string; to: string };
  ownerRates?: OwnerRateProfile;
  payrollTransfers?: PayrollTransfer[];
  sourceEvidence?: HistoricalSource[];
};
export type Rates = {
  crew: number;
  manager: number | null;
  base: "sale" | "margin";
  mil14: number | null;
  mil8: number;
  ownerProfile?: OwnerRateProfile;
};
export const initial: Rates = { crew: 2, manager: null, base: "sale", mil14: 250, mil8: 80 };
export function estimate(
  o: Pick<Order, "lines" | "area" | "flags" | "paid" | "status" | "bill" | "price" | "history">,
  rates: Rates,
) {
  if (rates.ownerProfile) return estimateOwnerProfile(o, rates);
  const costs: Partial<Record<Film, number | null>> = {
    solar: 100,
    decor: 100,
    s8: rates.mil8,
    s12: 200,
    smart: 700,
    s14: rates.mil14,
  };
  let material = 0,
    ordinary = 0,
    smartArea = 0,
    zones = 0,
    missingFilm = false,
    missingWork = false,
    missingZones = false;
  let hasRemoval = false;
  let hasFilm = false;
  for (const l of o.lines) {
    if (l.k === "removal") {
      hasRemoval = true;
      continue;
    }
    hasFilm = true;
    const rate = costs[l.k];
    // Legacy snapshots priced the glass. A reviewed history line supplies the roll
    // area explicitly. A null means that no safe cut was available.
    const filmArea = o.history ? l.roll : l.a;
    if (rate == null || filmArea == null) missingFilm = true;
    else material += filmArea * rate;
    if (l.k === "smart") {
      smartArea += l.a;
      zones += l.n;
      if (!l.n) missingZones = true;
    } else if (l.k === "solar" || l.k === "decor") ordinary += l.a * 250;
    else if (l.k.startsWith("s")) ordinary += l.a * 300;
    else missingWork = true;
  }
  const film = !hasFilm || missingFilm || !o.area ? null : Math.round(material / 100);
  const smartPiece = smartArea * 5;
  const topUp = smartArea ? Math.max(0, 40000 * rates.crew - smartPiece) : 0;
  const piece = Math.round(ordinary / 100) + smartPiece;
  const installedArea = o.lines.reduce((n,l) => n + (l.k === "removal" ? 0 : l.a), 0);
  const supplement = smartArea ? topUp : installedArea < 10000 ? Math.max(0, 20000 - piece) : 0;
  const work = !o.area || missingWork || !piece || o.history?.hold ? null : piece + supplement;
  const silicone = smartArea,
    power = smartArea ? 30000 : 0,
    connection = missingZones ? null : zones * 2500;
  const direct =
    hasRemoval || film == null || work == null || connection == null ? null : film + work + silicone + power + connection;
  const value = o.bill ?? o.price;
  const gross = value == null || direct == null ? null : value - direct;
  const fee =
    gross == null || rates.manager == null
      ? null
      : Math.round((Math.max(0, rates.base === "sale" ? value! : gross) * rates.manager) / 100);
  const margin = gross == null || fee == null ? null : gross - fee;
  const ready =
    (!o.history || installed(o.history)) &&
    o.status === "Paid in Full" &&
    o.paid != null &&
    o.paid === o.bill &&
    o.paid > 0 &&
    direct != null &&
    o.flags.length === 0;
  return {
    film,
    work,
    piece: work == null ? null : piece,
    supplement: work == null ? null : supplement,
    smartArea,
    zones,
    silicone,
    power,
    connection,
    direct,
    value,
    gross,
    fee,
    margin,
    ready,
  };
}

/** Costs in cents. A single dispatch is a planning baseline, not an employee
 * accrual. Material requires reviewed roll consumption; quoted glass area alone
 * is never reported as actual usage. Unknown extras prevent a margin claim. */
function estimateOwnerProfile(
  o: Pick<Order, "lines" | "area" | "flags" | "paid" | "status" | "bill" | "price" | "history">,
  rates: Rates,
) {
  const p = rates.ownerProfile!;
  let material = 0, labor = 0, smartArea = 0, zones = 0;
  let hasFilm = false, hasWork = false, missingFilm = false, missingWork = false;
  for (const line of o.lines) {
    if (line.k !== "removal") {
      hasFilm = true;
      const r = p.material[line.k];
      if (r == null || line.roll == null) missingFilm = true;
      else material += line.roll * r;
    }
    const lr = p.labor[line.k];
    hasWork = true;
    if (lr == null) missingWork = true;
    else labor += line.a * lr;
    if (line.k === "smart") {
      smartArea += line.a;
      zones += line.n;
    }
  }
  const film = !hasFilm ? (hasWork ? 0 : null) : missingFilm ? null : Math.round(material / 100);
  const piece = Math.round(labor / 100);
  const work = !hasWork || !o.area || missingWork || o.history?.hold ? null : Math.max(piece, p.dispatchMinimum);
  const supplement = work == null ? null : work - piece;
  // Power units, wiring, glazing side, attachment, travel and other costs are
  // not inferred from pane counts. A reviewed extras total must be explicit.
  const extras = o.history?.extrasCents ?? null;
  const direct = film == null || work == null || extras == null ? null : film + work + extras;
  const value = o.bill ?? o.price;
  const gross = value == null || direct == null ? null : value - direct;
  const fee = value == null || rates.manager == null ? null : rates.base === "margin"
    ? gross == null ? null : Math.round(Math.max(0, gross) * rates.manager / 100)
    : Math.round(Math.max(0, value) * rates.manager / 100);
  const margin = gross == null || fee == null ? null : gross - fee;
  return {
    film, work, piece: work == null ? null : piece, supplement, smartArea, zones,
    silicone: null, power: null, connection: null, direct, value, gross, fee, margin,
    ready: installed(o.history) && o.status === "Paid in Full" && o.paid != null &&
      o.paid === o.bill && o.paid > 0 && direct != null && o.flags.length === 0,
  };
}
