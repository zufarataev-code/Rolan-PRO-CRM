/**
 * What one KP line shows besides its title: film specs and an «included» price label.
 * Shared by the client page and its print layout (src/components/client-proposal-view.tsx).
 */

type Language = "en" | "ru";

/** Specs of a film from the Film table (KPs built on relational films). */
export function filmSpecChips(film: any, language: Language = "en"): string[] {
  if (!film) return [];
  const chips: string[] = [];
  if (film.vlt_percent != null) chips.push(`${language === "ru" ? "Светопропускание" : "Visible light"} ${film.vlt_percent}%`);
  if (film.tser_percent != null) chips.push(`${language === "ru" ? "Отражение тепла" : "Heat rejected"} ${film.tser_percent}%`);
  if (film.uv_rejection_percent != null) chips.push(`${language === "ru" ? "Блокировка UV" : "UV blocked"} ${film.uv_rejection_percent}%`);
  if (film.ir_rejection_percent != null) chips.push(`${language === "ru" ? "Блокировка IR" : "Infrared blocked"} ${film.ir_rejection_percent}%`);
  if (film.thickness) chips.push(String(film.thickness));
  return chips;
}

/** A spec number as the CRM stored it; a missing or non-numeric value is skipped, a real 0 is kept. */
function specPercent(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return null;
}

/**
 * UI stage 1 (b3, 2026-12-06): a KP published from the CRM carries the chosen films' catalog
 * specs in `dynamic_fields.film_specs` (one entry per model). Only the fields that are there.
 */
export function snapshotFilmSpecChips(entry: any, language: Language = "en"): string[] {
  if (!entry || typeof entry !== "object") return [];
  const ru = language === "ru";
  const chips: string[] = [];
  const vlt = specPercent(entry.vlt);
  const tser = specPercent(entry.tser);
  const uv = specPercent(entry.uvBlock);
  const ir = specPercent(entry.irBlock);
  if (vlt != null) chips.push(`${ru ? "Светопропускание" : "Visible light"} ${vlt}%`);
  if (tser != null) chips.push(`${ru ? "Отражение тепла" : "Heat rejected"} ${tser}%`);
  if (uv != null) chips.push(`${ru ? "Блокировка UV" : "UV blocked"} ${uv}%`);
  if (ir != null) chips.push(`${ru ? "Блокировка IR" : "Infrared blocked"} ${ir}%`);
  if (typeof entry.warranty === "string" && entry.warranty.trim()) chips.push(`${ru ? "Гарантия" : "Warranty"}: ${entry.warranty.trim()}`);
  return chips;
}

/** The spec chips of one KP line: the relational film (existing KPs) first, else the CRM snapshot. */
export function itemSpecChips(item: any, language: Language = "en"): string[] {
  const film = filmSpecChips(item?.film, language);
  if (film.length) return film;
  const list = item?.dynamic_fields?.film_specs;
  if (!Array.isArray(list)) return [];
  const entries = list
    .map((entry: any) => ({ model: typeof entry?.model === "string" ? entry.model.trim() : "", chips: snapshotFilmSpecChips(entry, language) }))
    .filter((entry) => entry.chips.length > 0);
  // Review r1 (b3): the line has several films (its materials or its spec entries) — the specs
  // keep their model's name even when only one of the films has specs.
  const materials = item?.dynamic_fields?.materials;
  const filmCount = Math.max(list.length, Array.isArray(materials) ? materials.filter((name: unknown) => typeof name === "string" && name.trim()).length : 0);
  if (entries.length === 1 && filmCount <= 1) return entries[0].chips;
  // Several films on one line: each model keeps its own specs.
  return entries.map((entry) => (entry.model ? `${entry.model}: ${entry.chips.join(", ")}` : entry.chips.join(", ")));
}

/**
 * UI stage 1 (b2): an add-on inside a package (`dynamic_fields.included_by`, no price of its own)
 * reads «Included» / «В пакете», not an ordinary $0. A plain zero price stays a price.
 */
export function itemIncludedLabel(item: any, language: Language = "en"): string | null {
  if (!item?.dynamic_fields?.included_by || Number(item?.line_price) > 0) return null;
  return language === "ru" ? "В пакете" : "Included";
}
