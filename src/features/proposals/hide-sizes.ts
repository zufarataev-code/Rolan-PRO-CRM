/**
 * Owner, 2026-12-18: «сделай кнопку „Скрыть размеры в коммерческом предложении“ … клиенты наши размеры
 * пересылают конкурентам … пока они approve не дадут нам, мы размеры им не показываем». «Характеристика,
 * защита, как работает, описание, общее количество скорфитов и цена. Все без размеров.»
 *
 * The sizes are taken out on the server, so they are not in the page's data either: a forwarded link
 * shows no width, height, pane or drawing. Square feet and price stay. Once the client approves, the
 * proposal shows its sizes again.
 *
 * Owner, 2026-12-21: «клиент не может видеть замеры… чтобы он потом не смог передать другим… в КП только
 * квадратура, предложение и общая схема подключения на примере одного офиса». So single glasses do not
 * leave the server either: the windows of a line are folded into their rooms and only the line's total
 * sq ft is sent (one glass's own sq ft with the usual ceiling height gives its size away).
 */

/** Statuses after the client's approval: the sizes are theirs to see. */
const REVEALED_STATUSES = new Set(["approved", "agreement_signed", "accepted", "deposit_paid", "paid", "converted", "completed"]);

const SIZE_KEYS = new Set([
  "width", "height", "width_in", "height_in", "width_mm", "height_mm",
  "actual_width", "actual_height", "panels", "panel_layout", "dimensions", "size",
]);

export function proposalSizesHidden(proposal: { hide_sizes?: unknown; status?: unknown; agreement?: { signed_at?: unknown } | null }) {
  if (proposal?.hide_sizes !== true) return false;
  if (REVEALED_STATUSES.has(String(proposal.status ?? ""))) return false;
  if (proposal.agreement?.signed_at) return false;
  return true;
}

/** Ids and keys the page works with: a «3x4» inside them is not a size. */
const TECHNICAL_KEY = /(?:^|_)(?:id|ids|key|group|code|included_by|url)$/i;

/** A copy of a snapshot without any size field or size written in a text, at any depth. */
export function withoutSizes<T>(value: T): T {
  if (Array.isArray(value)) return value.map((entry) => withoutSizes(entry)) as T;
  if (typeof value === "string") return textWithoutSizes(value);
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (SIZE_KEYS.has(key.toLowerCase())) continue;
    out[key] = typeof entry === "string" && TECHNICAL_KEY.test(key) ? entry : withoutSizes(entry);
  }
  return out as T;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/** The measured sq ft of one КП line: its windows added up (a window's sq ft already counts its quantity). */
export function measuredSqft(snapshot: unknown): number {
  const record = snapshot as { windows?: unknown; sqft?: unknown } | null | undefined;
  const windows = Array.isArray(record?.windows) ? record.windows : [];
  if (!windows.length) return Number(record?.sqft) || 0;
  return round2(windows.reduce((sum: number, win: any) => sum + (Number(win?.sqft) || 0), 0));
}

/** The sq ft a КП line is sold by: its own quantity when it is in sq ft (rounded once), else the measurement. */
export function lineSqft(item: any): number {
  const quantity = Number(item?.quantity) || 0;
  if (quantity > 0 && /sq\s*\.?\s*f(?:ee)?t|кв\.?\s*ф/i.test(String(item?.unit_label ?? ""))) return round2(quantity);
  return measuredSqft(item?.measurement_snapshot) || round2(Number(item?.measurement?.sqft) || 0);
}

/**
 * A line's measurement without its single glasses: one entry per room (how many glasses, the glass type and
 * the smart control when they are the same for the room) and one sq ft total for the whole line.
 * `hideCount` also takes out how many glasses there are.
 */
export function withoutGlasses<T>(snapshot: T, options: { hideCount?: boolean; sqft?: number } = {}): T {
  const record = snapshot as Record<string, unknown> | null | undefined;
  if (!record || typeof record !== "object" || !Array.isArray(record.windows)) return snapshot;
  const rooms = new Map<string, any[]>();
  for (const win of record.windows as any[]) {
    const room = String(win?.room_name ?? "");
    rooms.set(room, [...(rooms.get(room) ?? []), win]);
  }
  const same = (values: unknown[]) => (values.every((value) => value === values[0]) ? values[0] ?? null : null);
  const windows = [...rooms.values()].map((wins) => {
    const smart = wins.map((win) => win?.smart).filter(Boolean);
    return {
      room_name: wins[0]?.room_name ?? null,
      ...(options.hideCount ? {} : { quantity: wins.reduce((sum, win) => sum + (Number(win?.quantity) || 1), 0) }),
      glass_type: same(wins.map((win) => win?.glass_type)),
      ...(smart.length
        ? { smart: { control_mode: same(smart.map((entry) => entry.control_mode)), control: same(smart.map((entry) => entry.control)) } }
        : {}),
    };
  });
  return {
    ...record,
    windows,
    sqft: options.sqft || measuredSqft(record),
    ...(options.hideCount ? { glass_count_hidden: true } : {}),
  } as T;
}

/** «11 openings · 658.92 sq ft» → "" : the number of glasses goes, and a bare sq ft is already in the line. */
export function textWithoutGlassCount<T>(text: T): T {
  if (typeof text !== "string") return text;
  const rest = text
    .replace(/(?:^|(?<=[\s·,;(]))\d+\s*(?:openings?|windows?|glass(?:es)?|panes?|окон|окна|окно|проём(?:а|ов)?|проем(?:а|ов)?|ст[её]к(?:ол|ла|ло))(?![\p{L}])\s*[·,;]?\s*/giu, "")
    .trim();
  return (/^[\d.,\s]+(?:sq\s?ft|sqft|кв\.?\s?фут\S*)?$/i.test(rest) ? "" : rest) as T;
}

// «40», «40.5», «40 1/2» with its unit and an optional W / H mark: 40"W, 70 in H, 1016 mm.
const NUMBER = String.raw`\d+(?:[.,]\d+)?(?:[ -]\d+\/\d+)?`;
const UNIT = String.raw`(?:\s*(?:"|″|”|''|'|′|’|inches|inch|in|mm|cm|ft|feet|дюйм\p{L}*|мм|см)(?![\p{L}]))?`;
const MARK = String.raw`(?:\s*(?:wide|width|tall|high|height|W|H|Ш|В)(?![\p{L}]))?`;
const PAIR = new RegExp(String.raw`(?<![\p{L}\d.,/])${NUMBER}${UNIT}${MARK}\s*(?:[×xX*хХ]|by|на)\s*${NUMBER}(?![\d/])${UNIT}${MARK}`, "giu");
const NAMED = new RegExp(String.raw`(?<![\p{L}])(?:width|height|ширина|высота)\s*[:=]?\s*${NUMBER}${UNIT}`, "giu");

/** A text without «40 × 70», «1016x1778 mm», «40 1/2" W × 70" H» or «width 40 in»; sq ft stays, «2 × 300W» too. */
export function textWithoutSizes<T>(text: T): T {
  if (typeof text !== "string") return text;
  return text
    // «1 × 300W power supply» is watts, not a width: a real pair marks its first side as well.
    .replace(PAIR, (pair) => (/^\d+\s*[×xX*хХ]\s*\d+\s*W$/i.test(pair) ? pair : ""))
    .replace(NAMED, "")
    .replace(/\(\s*\)/g, "")
    .replace(/\s*[·,]\s*(?=[·,]|$)/g, "")
    .replace(/\s{2,}/g, " ")
    .trim() as T;
}
