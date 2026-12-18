// Owner, 2026-12-18 (call): «Если они берут все, они получают скидку. Если они берут что-то меньше, то скидка
// уходит и цена возрастает» and «разница, должна быть отдельная строка с разницей». One КП: the whole scope with
// the manager's discount (price before, discount, price after), side by side with the manager's named variants
// (rooms left out, no discount), and the client can tick rooms himself. No room name is special: «Фасад это
// просто название комнаты».
//
// A room is in the scope while one of its required lines is selected. The discount counts only when every room
// is in. Choice-group (film variant) lines and extras are not tied to a room here: they follow the client's own
// ticks as before.

export type ScopeItem = {
  room_name: string | null;
  line_price: number;
  is_optional: boolean;
  client_selected: boolean;
};

export type ScopeOption = { label: string; rooms: string[] };

export type ScopeSettings = {
  discountPercent: number | null;
  discountAmount: number | null;
  options: ScopeOption[];
};

const round2 = (value: number) => Math.round(value * 100) / 100;

function cleanNumber(value: unknown) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(typeof value === "object" && value !== null && "toString" in value ? String(value) : value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

/** The manager's whole-scope discount and named variants, or null when the КП has neither. */
export function scopeSettingsOf(proposal: {
  scope_discount_percent?: unknown;
  scope_discount_amount?: unknown;
  scope_options?: unknown;
}): ScopeSettings | null {
  const percent = cleanNumber(proposal.scope_discount_percent);
  const amount = cleanNumber(proposal.scope_discount_amount);
  const options = normalizeScopeOptions(proposal.scope_options);
  if (!percent && !amount && !options.length) return null;
  return {
    discountPercent: percent ? Math.min(percent, 90) : null,
    discountAmount: percent ? null : amount,
    options,
  };
}

/** Named variants: a label and the rooms it keeps (at least one, never all the rooms twice). */
export function normalizeScopeOptions(value: unknown): ScopeOption[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, 6)
    .map((option) => {
      const raw = option && typeof option === "object" ? (option as Record<string, unknown>) : {};
      const label = String(raw.label ?? "").trim().slice(0, 80);
      const rooms = Array.isArray(raw.rooms)
        ? [...new Set(raw.rooms.map((room) => String(room ?? "").trim().slice(0, 160)).filter(Boolean))]
        : [];
      return { label, rooms };
    })
    .filter((option) => option.label && option.rooms.length);
}

/** The rooms of the КП that can be taken out: rooms with a required line, in the order of the КП. */
export function scopeRoomNames(items: ScopeItem[]) {
  const names: string[] = [];
  items.forEach((item) => {
    const room = item.room_name?.trim();
    if (room && !item.is_optional && !names.includes(room)) names.push(room);
  });
  return names;
}

export function scopeRoomIncluded(items: ScopeItem[], room: string) {
  return items.some((item) => !item.is_optional && item.room_name?.trim() === room && item.client_selected);
}

export function scopeDiscountFor(base: number, settings: ScopeSettings | null) {
  if (!settings || base <= 0) return 0;
  if (settings.discountPercent) return round2((base * settings.discountPercent) / 100);
  if (settings.discountAmount) return round2(Math.min(settings.discountAmount, base));
  return 0;
}

/** Totals of the selection as it stands: the discount only when every room is in. */
export function scopeTotals(items: ScopeItem[], settings: ScopeSettings | null) {
  const base = round2(items.reduce((sum, item) => sum + (item.client_selected ? Number(item.line_price) || 0 : 0), 0));
  const rooms = scopeRoomNames(items);
  // A КП without rooms shows no whole-scope block, so it takes no discount either.
  const full = rooms.length > 0 && rooms.every((room) => scopeRoomIncluded(items, room));
  const discount = full ? scopeDiscountFor(base, settings) : 0;
  return { base, full, discount, total: round2(base - discount) };
}

/**
 * What a set of rooms would cost: required lines of those rooms, lines without a room, and the extras the client
 * ticked. The discount counts only for the whole scope.
 */
export function scopeTotalForRooms(items: ScopeItem[], settings: ScopeSettings | null, keep: string[]) {
  const rooms = scopeRoomNames(items);
  const kept = new Set(keep);
  const base = round2(
    items.reduce((sum, item) => {
      const room = item.room_name?.trim();
      const price = Number(item.line_price) || 0;
      if (!item.is_optional && room && rooms.includes(room)) return sum + (kept.has(room) ? price : 0);
      if (item.is_optional && room && rooms.includes(room) && !kept.has(room)) return sum;
      return sum + (item.client_selected ? price : 0);
    }, 0),
  );
  const full = rooms.length > 0 && rooms.every((room) => kept.has(room));
  const discount = full ? scopeDiscountFor(base, settings) : 0;
  return { base, full, discount, total: round2(base - discount) };
}

/** The client's page: rooms with their price, the whole scope, each named variant and its difference. */
export function scopeSummary(items: ScopeItem[], settings: ScopeSettings | null) {
  if (!settings) return null;
  const rooms = scopeRoomNames(items);
  if (!rooms.length) return null;
  const whole = scopeTotalForRooms(items, settings, rooms);
  const current = scopeTotals(items, settings);
  return {
    discount_percent: settings.discountPercent,
    discount_amount: settings.discountAmount,
    rooms: rooms.map((room, index) => ({
      key: `r${index}`,
      room_name: room,
      amount: round2(
        items
          .filter((item) => !item.is_optional && item.room_name?.trim() === room)
          .reduce((sum, item) => sum + (Number(item.line_price) || 0), 0),
      ),
      included: scopeRoomIncluded(items, room),
    })),
    whole: { price_before: whole.base, discount: whole.discount, total: whole.total },
    options: settings.options
      .map((option) => {
        const keep = option.rooms.filter((room) => rooms.includes(room));
        if (!keep.length) return null;
        const totals = scopeTotalForRooms(items, settings, keep);
        return {
          label: option.label,
          room_keys: keep.map((room) => `r${rooms.indexOf(room)}`),
          total: totals.total,
          // This variant against the whole scope with its discount (negative: the variant costs less).
          difference: round2(totals.total - whole.total),
          discount_lost: totals.full ? 0 : whole.discount,
        };
      })
      .filter((option): option is NonNullable<typeof option> => Boolean(option)),
    current: {
      full: current.full,
      price_before: current.base,
      discount: current.discount,
      total: current.total,
      difference: round2(current.total - whole.total),
      discount_lost: current.full ? 0 : whole.discount,
    },
  };
}
