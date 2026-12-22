/**
 * Voice or photo notes become draft measurement rows. Nothing is saved into the
 * project until a person confirms the draft.
 */

export type MeasurementDraftRow = {
  room: string;
  name: string;
  widthIn: number;
  heightIn: number;
  qty: number;
  film: string;
  notes: string;
};

export type MeasurementDraft = {
  rows: MeasurementDraftRow[];
  wishes: string[];
  source: string;
};

const SIZE = /(\d+(?:[.,]\d+)?)\s*(?:x|х|×|\*)\s*(\d+(?:[.,]\d+)?)/i;

function inches(value: string) {
  const n = Number(value.replace(",", "."));
  return Number.isFinite(n) && n >= 4 && n <= 600 ? Math.round(n * 100) / 100 : null;
}

/** Pulls room, size, count and film wish out of dictated or typed notes. */
export function parseMeasurementDraft(text: string, source = "text"): MeasurementDraft {
  const rows: MeasurementDraftRow[] = [];
  const wishes: string[] = [];
  let room = "Комната";
  for (const raw of String(text || "").split(/\n+/)) {
    const line = raw.trim();
    if (!line) continue;
    const size = line.match(SIZE);
    if (!size) {
      if (/плёнк|пленк|film|solar|smart|защит/i.test(line)) wishes.push(line.slice(0, 160));
      else if (line.length <= 40 && !/\d/.test(line)) room = line.replace(/[:：]$/, "");
      continue;
    }
    const widthIn = inches(size[1] || "");
    const heightIn = inches(size[2] || "");
    if (!widthIn || !heightIn) continue;
    const qtyMatch = line.match(/(\d+)\s*(?:шт|окон|окна|pcs|qty)/i);
    const film = /плёнк|пленк|film/i.test(line) ? line.slice(0, 80) : "";
    rows.push({
      room,
      name: line.replace(SIZE, "").replace(/\s+/g, " ").trim().slice(0, 80) || "Окно",
      widthIn,
      heightIn,
      qty: Math.min(50, Math.max(1, Number(qtyMatch?.[1]) || 1)),
      film,
      notes: "",
    });
  }
  return { rows: rows.slice(0, 80), wishes: wishes.slice(0, 12), source };
}

export function measurementCaptureEnabled(settings: unknown) {
  return Boolean(settings && typeof settings === "object" && (settings as { measurementCaptureEnabled?: unknown }).measurementCaptureEnabled === true);
}
