/**
 * One colour for every direction, catalog service and calendar event kind.
 *
 * Direction hues come from `entity-tokens.ts` (solar orange, smart purple, and
 * the rest). Each catalog service gets its own colour so a calendar visit can
 * be read by colour: smart-film installation is not the same mark as protective
 * installation, and electrical work is not the same mark as either film.
 *
 * Screens read this table. They do not invent a second palette.
 */

import { DIRECTIONS, DIRECTION_ALIASES, type DirectionKey } from "./entity-tokens";

export type ColorMark = {
  id: string;
  title: string;
  color: string;
};

export type ServiceColorInput = {
  offeringId?: string;
  name?: string;
  direction?: string;
  workKind?: string;
  kind?: string;
};

/** Calendar event kinds. Same values as the working CRM's calendarEventPalette. */
export const EVENT_KIND_COLORS = {
  consultation: "#3b82f6",
  measure: "#f5b82e",
  install: "#22c55e",
  complaint: "#ef4444",
} as const;

/** Coarse work chips that already sit on the calendar (Электрика, Стройка, Плёнка). */
export const WORK_CHIP_COLORS = {
  film: "#16a34a",
  electric: "#0284c7",
  finish: "#c026d3",
  silicone: "#65a30d",
  other: "#d97706",
} as const;

/**
 * Named catalog services. Installation of a film is a different colour from
 * the direction itself, so «монтаж смарт» and «смарт-плёнка» stay distinct.
 */
export const NAMED_SERVICE_COLORS = {
  smart_film: { title: "Смарт-плёнка", color: "#7c3aed" },
  smart_install: { title: "Монтаж смарт-плёнки", color: "#a21caf" },
  solar_film: { title: "Солнцезащитная плёнка", color: "#ea580c" },
  solar_install: { title: "Монтаж солнцезащитной", color: "#c2410c" },
  protective_film: { title: "Защитная плёнка", color: "#2563eb" },
  protective_install: { title: "Монтаж защиты", color: "#1e3a8a" },
  decorative_film: { title: "Декоративная плёнка", color: "#14b8a6" },
  decorative_install: { title: "Монтаж декоративной", color: "#115e59" },
  privacy_film: { title: "Приватная плёнка", color: "#475569" },
  electrical: { title: "Электрика", color: "#0284c7" },
  power_block: { title: "Блок питания", color: "#4f46e5" },
  zone_connection: { title: "Подключение зон", color: "#9333ea" },
  silicone: { title: "Силикон", color: "#65a30d" },
  removal: { title: "Демонтаж", color: "#e11d48" },
  washing: { title: "Мойка", color: "#0891b2" },
  warranty: { title: "Гарантия / сервис", color: "#be123c" },
  finish: { title: "Стройка и отделка", color: "#c026d3" },
  travel: { title: "Выезд", color: "#15803d" },
  height: { title: "Высотные работы", color: "#6d28d9" },
} as const;

export type NamedServiceKey = keyof typeof NAMED_SERVICE_COLORS;

/** Extra hues for a catalog service the owner added himself. */
export const CATALOG_FALLBACK_COLORS = [
  "#b45309",
  "#0369a1",
  "#be185d",
  "#3f6212",
  "#7e22ce",
  "#0e7490",
  "#9f1239",
  "#1e3a8a",
  "#854d0e",
  "#115e59",
  "#9d174d",
  "#365314",
] as const;

export const DIRECTION_CALENDAR_COLORS: Record<DirectionKey | "general", ColorMark> = {
  solar: { id: "solar", title: "Солнцезащитная", color: DIRECTIONS.solar.color },
  smart: { id: "smart", title: "Смарт", color: DIRECTIONS.smart.color },
  protective: { id: "protective", title: "Защитная", color: DIRECTIONS.protective.color },
  decorative: { id: "decorative", title: "Декоративная", color: DIRECTIONS.decorative.color },
  privacy: { id: "privacy", title: "Приватная", color: DIRECTIONS.privacy.color },
  general: { id: "general", title: "Общее по объекту", color: "#a16207" },
};

const NAME_RULES: Array<{ key: NamedServiceKey; test: RegExp }> = [
  { key: "electrical", test: /электр|electric|провод|wiring/i },
  { key: "power_block", test: /блок\s*пит|power\s*block|блок питан|трансформ|transformer/i },
  { key: "zone_connection", test: /подключ\w*\s*зон|zone\s*connect/i },
  { key: "silicone", test: /силикон|silicon|герметик|sealant/i },
  { key: "removal", test: /снят|удален|демонтаж|removal/i },
  { key: "washing", test: /мойк|wash/i },
  { key: "warranty", test: /гарант|warranty|рекламац|complaint/i },
  { key: "finish", test: /строит|отделк|construction|finish|маляр/i },
  { key: "travel", test: /выезд|travel|дорог/i },
  { key: "height", test: /высотн|height/i },
  { key: "smart_install", test: /монтаж.{0,20}смарт|смарт.{0,20}монтаж|smart.{0,20}install|install.{0,20}smart/i },
  { key: "protective_install", test: /монтаж.{0,20}(защит|safety|protect)|((защит|safety|protect).{0,20}монтаж)/i },
  { key: "solar_install", test: /монтаж.{0,20}(солнц|solar)|((солнц|solar).{0,20}монтаж)/i },
  { key: "decorative_install", test: /монтаж.{0,20}(декор|decor)|((декор|decor).{0,20}монтаж)/i },
  { key: "smart_film", test: /смарт|smart|pdlc/i },
  { key: "solar_film", test: /солнц|solar|тонир/i },
  { key: "protective_film", test: /защит|safety|protective|security/i },
  { key: "decorative_film", test: /декор|decor/i },
  { key: "privacy_film", test: /приват|privacy|матов|frost|зеркал|mirror/i },
];

export function canonicalDirection(value: string | undefined): DirectionKey | "general" | "" {
  const key = String(value || "").trim().toLowerCase();
  if (!key) return "";
  if (key === "general" || key === "general_works") return "general";
  return DIRECTION_ALIASES[key] || (key in DIRECTIONS ? (key as DirectionKey) : "");
}

function hashId(value: string) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

const FILM_INSTALL: Partial<Record<NamedServiceKey, NamedServiceKey>> = {
  smart_film: "smart_install",
  solar_film: "solar_install",
  protective_film: "protective_install",
  decorative_film: "decorative_install",
};

function namedKeyFor(input: ServiceColorInput): NamedServiceKey | "" {
  // Match the service name first. A coarse workKind such as "electric" must not
  // hide a more specific name like «Блок питания».
  const text = `${input.name || ""} ${input.offeringId || ""}`;
  const install = input.kind === "install" || input.workKind === "film" || /монтаж|install/i.test(input.name || "");
  for (const rule of NAME_RULES) {
    if (!rule.test.test(text)) continue;
    if (install && FILM_INSTALL[rule.key]) return FILM_INSTALL[rule.key]!;
    return rule.key;
  }
  const direction = canonicalDirection(input.direction);
  if (direction === "smart") return install ? "smart_install" : "smart_film";
  if (direction === "solar") return install ? "solar_install" : "solar_film";
  if (direction === "protective") return install ? "protective_install" : "protective_film";
  if (direction === "decorative") return install ? "decorative_install" : "decorative_film";
  if (direction === "privacy") return "privacy_film";
  if (input.workKind === "electric") return "electrical";
  if (input.workKind === "silicone") return "silicone";
  if (input.workKind === "finish") return "finish";
  return "";
}

/** Colour of one service or direction. Unknown catalog rows hash to a stable fallback. */
export function serviceColor(input: ServiceColorInput): ColorMark {
  const named = namedKeyFor(input);
  if (named) {
    const row = NAMED_SERVICE_COLORS[named];
    return { id: input.offeringId || named, title: input.name || row.title, color: row.color };
  }
  const direction = canonicalDirection(input.direction);
  if (direction) {
    const row = DIRECTION_CALENDAR_COLORS[direction];
    return { id: input.offeringId || direction, title: input.name || row.title, color: row.color };
  }
  const seed = String(input.offeringId || input.name || input.workKind || "service");
  const color = CATALOG_FALLBACK_COLORS[hashId(seed) % CATALOG_FALLBACK_COLORS.length];
  return { id: seed, title: input.name || seed, color };
}

export function directionColor(direction: string | undefined): ColorMark | null {
  const key = canonicalDirection(direction);
  return key ? DIRECTION_CALENDAR_COLORS[key] : null;
}

export function eventKindColor(kind: string, fallback = "#64748b") {
  return (EVENT_KIND_COLORS as Record<string, string>)[kind] ?? fallback;
}

export function workChipColor(kind: string, fallback = WORK_CHIP_COLORS.other) {
  return (WORK_CHIP_COLORS as Record<string, string>)[kind] ?? fallback;
}

type CatalogOffering = { id?: unknown; name?: unknown; direction?: unknown; active?: unknown };

/** Legend rows: event kinds, directions, named services, then every active catalog offering. */
export function calendarColorLegend(offerings: CatalogOffering[] = []): ColorMark[] {
  const rows: ColorMark[] = [
    { id: "kind-consultation", title: "Консультация", color: EVENT_KIND_COLORS.consultation },
    { id: "kind-measure", title: "Замер", color: EVENT_KIND_COLORS.measure },
    { id: "kind-install", title: "Монтаж", color: EVENT_KIND_COLORS.install },
    { id: "kind-complaint", title: "Рекламация", color: EVENT_KIND_COLORS.complaint },
    ...Object.values(DIRECTION_CALENDAR_COLORS),
    ...Object.entries(NAMED_SERVICE_COLORS).map(([id, row]) => ({ id, title: row.title, color: row.color })),
  ];
  const seen = new Set(rows.map((row) => row.title.toLowerCase()));
  for (const offering of offerings) {
    if (offering.active === false) continue;
    const id = String(offering.id || "").trim();
    const name = String(offering.name || "").trim();
    if (!id || !name || seen.has(name.toLowerCase())) continue;
    const direction = String(offering.direction || "");
    const film = ["smart", "solar", "protective", "decorative", "privacy"].includes(canonicalDirection(direction));
    const mark = serviceColor({ offeringId: id, name, direction, kind: film ? "install" : undefined, workKind: film ? "film" : undefined });
    rows.push({ id, title: name, color: mark.color });
    seen.add(name.toLowerCase());
  }
  return rows;
}

export function uniqueMarks(marks: ColorMark[]): ColorMark[] {
  const seen = new Set<string>();
  const out: ColorMark[] = [];
  for (const mark of marks) {
    const key = `${mark.color}|${mark.title}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(mark);
  }
  return out;
}
