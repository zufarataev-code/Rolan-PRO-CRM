/**
 * Owner, 2026-12-18: «сделай кнопку „Скрыть размеры в коммерческом предложении“ … клиенты наши размеры
 * пересылают конкурентам … пока они approve не дадут нам, мы размеры им не показываем». «Характеристика,
 * защита, как работает, описание, общее количество скорфитов и цена. Все без размеров.»
 *
 * The sizes are taken out on the server, so they are not in the page's data either: a forwarded link
 * shows no width, height, pane or drawing. Square feet and price stay. Once the client approves, the
 * proposal shows its sizes again.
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

/** A copy of a snapshot without any size field, at any depth. */
export function withoutSizes<T>(value: T): T {
  if (Array.isArray(value)) return value.map((entry) => withoutSizes(entry)) as T;
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (SIZE_KEYS.has(key.toLowerCase())) continue;
    out[key] = withoutSizes(entry);
  }
  return out as T;
}

/** A line's text without «40 × 70», «1016x1778 mm» or «40" × 70"» sizes; sq ft stays. */
export function textWithoutSizes<T>(text: T): T {
  if (typeof text !== "string") return text;
  return text
    .replace(/\d+(?:[.,]\d+)?\s*(?:"|in|mm|cm|ft|')?\s*[×xX*]\s*\d+(?:[.,]\d+)?\s*(?:"|in|mm|cm|ft|')?/g, "")
    .replace(/\(\s*\)/g, "")
    .replace(/\s*[·,]\s*(?=[·,]|$)/g, "")
    .replace(/\s{2,}/g, " ")
    .trim() as T;
}
