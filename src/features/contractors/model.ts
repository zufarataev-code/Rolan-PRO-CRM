/**
 * «Подрядчики» — the company's directory of outside trades and service companies
 * (painters, electricians, plumbers, handymen, subcontracting firms).
 * Owner, 2026-12-17 (call): «на главной странице сделай специальный раздел … субподряд, организации,
 * кто оказывает услуги … маляры, электрики, сантехники … где бы я мог бы информацию брать».
 *
 * Pure helpers: shared by the API (validation) and the screen (filters, paste import).
 */

export type ContractorTrade = {
  code: string;
  label: string;
  /** One colour — one meaning, as on the rest of the CRM. */
  color: string;
  /** Words that mark this trade in a pasted line or a search, lower case. */
  words: string[];
};

export const CONTRACTOR_TRADES: ContractorTrade[] = [
  { code: "painter", label: "Маляр", color: "#d08a1e", words: ["маляр", "покраск", "paint"] },
  { code: "drywall", label: "Гипсокартон", color: "#8a6d4b", words: ["гипсокартон", "drywall", "шпакл", "штукатур"] },
  { code: "electrician", label: "Электрик", color: "#2f7de1", words: ["электрик", "электромонтаж", "electric"] },
  { code: "plumber", label: "Сантехник", color: "#1f8fb5", words: ["сантехник", "plumb"] },
  { code: "handyman", label: "Хендимен", color: "#1f9a6a", words: ["хендимен", "хэндимен", "handyman", "мастер на час", "мелкий ремонт"] },
  { code: "glass", label: "Стекло и окна", color: "#4aa3a2", words: ["стекол", "стекло", "окна", "glass", "glazing"] },
  { code: "silicone", label: "Силикон и герметик", color: "#7a8f2a", words: ["силикон", "герметик", "caulk", "sealant"] },
  { code: "hvac", label: "Кондиционеры", color: "#5d6bd6", words: ["кондиционер", "hvac", "отоплен"] },
  { code: "equipment", label: "Техника и подъёмники", color: "#b0562f", words: ["подъёмник", "подъемник", "вышка", "лифт", "аренда техники", "lift"] },
  { code: "cleaning", label: "Уборка", color: "#9a5bb8", words: ["уборк", "клининг", "clean"] },
  { code: "company", label: "Субподрядная компания", color: "#7a4ec4", words: ["компания", "фирма", "llc", "inc", "subcontract", "субподряд"] },
  { code: "other", label: "Другое", color: "#6b7a76", words: [] },
];

const TRADE_CODES = new Set(CONTRACTOR_TRADES.map((trade) => trade.code));

export function contractorTrade(code: string) {
  return CONTRACTOR_TRADES.find((trade) => trade.code === code) ?? CONTRACTOR_TRADES[CONTRACTOR_TRADES.length - 1];
}

/** What the screen and the API exchange. */
export type ContractorRow = {
  id: string;
  name: string;
  company: string;
  trades: string[];
  phone: string;
  email: string;
  area: string;
  source: string;
  notes: string;
  /** Someone on the team called and confirmed the contact. Starter lists come in unchecked. */
  verified: boolean;
  /** False when the owner archived the outside worker. The row stays in the same directory. */
  active: boolean;
  /** Latest project payout for this name, or null when no work is recorded. Not a stored rate. */
  lastRate: number | null;
  createdAt: string;
  updatedAt: string;
};

export type ContractorInput = Omit<ContractorRow, "id" | "createdAt" | "updatedAt" | "lastRate">;

const LIMITS = { name: 160, company: 160, phone: 40, email: 160, area: 160, source: 500, notes: 4000 } as const;

function text(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : "";
}

function longText(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/** Checks one record from the screen. Name or company is the only thing that must be there. */
export function normalizeContractorInput(body: unknown): { ok: true; value: ContractorInput } | { ok: false; message: string } {
  if (!body || typeof body !== "object") return { ok: false, message: "Нет данных подрядчика." };
  const raw = body as Record<string, unknown>;
  const name = text(raw.name, LIMITS.name);
  const company = text(raw.company, LIMITS.company);
  if (!name && !company) return { ok: false, message: "Укажите имя или название компании." };
  const trades = Array.isArray(raw.trades) ? [...new Set(raw.trades.filter((code): code is string => typeof code === "string" && TRADE_CODES.has(code)))] : [];
  const email = text(raw.email, LIMITS.email);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, message: "Почта указана с ошибкой." };
  const active = raw.active === undefined ? true : raw.active !== false;
  return {
    ok: true,
    value: {
      name,
      company,
      trades: trades.length ? trades : ["other"],
      phone: text(raw.phone, LIMITS.phone),
      email,
      area: text(raw.area, LIMITS.area),
      source: text(raw.source, LIMITS.source),
      notes: longText(raw.notes, LIMITS.notes),
      verified: raw.verified === true,
      active,
    },
  };
}

/** Trades named in a piece of text («маляр, гипсокартон» → painter, drywall). */
export function tradesInText(value: string) {
  const lower = value.toLowerCase();
  return CONTRACTOR_TRADES.filter((trade) => trade.words.some((word) => lower.includes(word))).map((trade) => trade.code);
}

const PHONE = /(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/;
const URL = /https?:\/\/\S+/i;
const EMAIL = /[^\s@;|]+@[^\s@;|]+\.[^\s@;|]+/;

/**
 * «Вставить списком»: one contractor per line. Parts are split by «;», «|» or a tab.
 * The phone, the link and the e-mail are found anywhere in the line; the first other part is the name,
 * a part that names trades fills the trades, the next part is the area, the rest goes to notes.
 * Example: «Vladimir Handyman LA; гипсокартон, покраска; (747) 000-0000; Северный Голливуд; бригада из 2 человек»
 */
export function parseContractorList(pasted: string, defaults: Partial<ContractorInput> = {}): ContractorInput[] {
  const rows: ContractorInput[] = [];
  for (const line of pasted.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split(/\s*[;|\t]\s*/).map((part) => part.trim()).filter(Boolean);
    let phone = "";
    let source = "";
    let email = "";
    let trades: string[] = [];
    const rest: string[] = [];
    for (const part of parts) {
      const phoneMatch = !phone ? part.match(PHONE) : null;
      if (phoneMatch && part.replace(phoneMatch[0], "").replace(/[\s:,.тел]/gi, "") === "") {
        phone = phoneMatch[0].trim();
        continue;
      }
      const urlMatch = !source ? part.match(URL) : null;
      if (urlMatch && part === urlMatch[0]) {
        source = urlMatch[0];
        continue;
      }
      const emailMatch = !email ? part.match(EMAIL) : null;
      if (emailMatch && part === emailMatch[0]) {
        email = emailMatch[0];
        continue;
      }
      const named = rest.length ? tradesInText(part) : [];
      if (named.length && !trades.length) {
        trades = named;
        continue;
      }
      rest.push(part);
    }
    const name = rest.shift() ?? "";
    if (!name) continue;
    const checked = normalizeContractorInput({
      ...defaults,
      name,
      trades: trades.length ? trades : tradesInText(name).length ? tradesInText(name) : defaults.trades,
      phone: phone || defaults.phone,
      email,
      area: rest.shift() || defaults.area,
      source: source || defaults.source,
      notes: [rest.join("; "), defaults.notes].filter(Boolean).join("\n"),
      verified: false,
    });
    if (checked.ok) rows.push(checked.value);
  }
  return rows;
}

/** Search across every field people remember a contractor by. */
export function contractorMatches(row: ContractorRow, query: string, trade: string) {
  if (trade && trade !== "all" && !row.trades.includes(trade)) return false;
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const digits = needle.replace(/\D/g, "");
  if (digits.length >= 3 && row.phone.replace(/\D/g, "").includes(digits)) return true;
  const tradeLabels = row.trades.map((code) => contractorTrade(code).label).join(" ");
  return [row.name, row.company, row.area, row.notes, row.email, row.source, tradeLabels].join(" ").toLowerCase().includes(needle);
}

/** How many contractors each trade has; trades with nobody are left out. */
export function contractorTradeCounts(rows: ContractorRow[]) {
  return CONTRACTOR_TRADES.map((trade) => ({ ...trade, count: rows.filter((row) => row.trades.includes(trade.code)).length })).filter((trade) => trade.count > 0);
}
