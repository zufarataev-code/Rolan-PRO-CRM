/**
 * Owner, 2026-12-21: «второе коммерческое предложение с выбором другой плёнки, другое наполнение».
 * A second КП of the project may carry its own warranty (e.g. 2 years for another film). The client's
 * page then shows that warranty instead of the direction's usual text («5-year warranty: 3 years from the
 * manufacturer + 2 years from Rolan PRO»). Without it nothing changes.
 */

import { clientEnglish } from "./client-english";

type Localized = { en: string; ru: string };

export type ProposalWarranty = { years: number | null; note: string | null };

/** The proposal's own warranty, or null (the usual text). The note is English only, like the whole page. */
export function proposalWarranty(proposal: { warranty_years?: unknown; warranty_note?: unknown } | null | undefined): ProposalWarranty | null {
  if (!proposal) return null;
  const years = Number(proposal.warranty_years);
  const cleanYears = Number.isInteger(years) && years >= 1 && years <= 25 ? years : null;
  const note = clientEnglish(typeof proposal.warranty_note === "string" ? proposal.warranty_note.trim().slice(0, 200) : "", "") || null;
  return cleanYears || note ? { years: cleanYears, note } : null;
}

function yearsRu(years: number) {
  const n = years % 100;
  if (n % 10 === 1 && n !== 11) return `${years} год`;
  if (n % 10 >= 2 && n % 10 <= 4 && (n < 12 || n > 14)) return `${years} года`;
  return `${years} лет`;
}

/** The short figure of the warranty card («2 years»), or null to keep the usual one. */
export function warrantyBig(warranty: ProposalWarranty | null | undefined): Localized | null {
  if (!warranty?.years) return null;
  return { en: `${warranty.years} ${warranty.years === 1 ? "year" : "years"}`, ru: yearsRu(warranty.years) };
}

/** The warranty sentence of the page («2-year warranty. Covers the film and the installation.»), or null. */
export function warrantyLine(warranty: ProposalWarranty | null | undefined): Localized | null {
  if (!warranty) return null;
  const head = warranty.years
    ? { en: `${warranty.years}-year warranty.`, ru: `Гарантия ${yearsRu(warranty.years)}.` }
    : { en: "", ru: "" };
  const note = warranty.note ?? "";
  const en = [head.en, note].filter(Boolean).join(" ");
  const ru = [head.ru, note].filter(Boolean).join(" ");
  return en ? { en, ru } : null;
}
