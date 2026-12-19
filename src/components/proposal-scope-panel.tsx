"use client";

// Owner, 2026-12-18 (call): one КП — the whole scope with the discount (price before, discount, price after)
// next to the manager's named variants, a tick on every room, and a separate line with the difference.
// «Если они берут все, они получают скидку. Если они берут что-то меньше, то скидка уходит и цена возрастает.»

import { scopeSummary, type ScopeItem, type ScopeSettings } from "@/features/proposals/scope-pricing";

export type PublicScope = {
  discount_percent: number | null;
  discount_amount: number | null;
  rooms: Array<{ key: string; room_name: string; amount: number; included: boolean }>;
  options: Array<{ label: string; room_keys: string[]; total: number; difference: number; discount_lost: number }>;
};

function money(value: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(value);
}

/** The server's scope as settings for the same math on the page (room names as the page shows them). */
export function scopeSettingsFromPublic(scope: PublicScope): ScopeSettings {
  const nameOf = new Map(scope.rooms.map((room) => [room.key, room.room_name]));
  return {
    discountPercent: scope.discount_percent,
    discountAmount: scope.discount_amount,
    options: scope.options.map((option) => ({
      label: option.label,
      rooms: option.room_keys.map((key) => nameOf.get(key)).filter((name): name is string => Boolean(name)),
    })),
  };
}

/** The selection on the page, priced the same way as on the server. */
export function localScope(scope: PublicScope | null | undefined, items: ScopeItem[]) {
  if (!scope) return null;
  return scopeSummary(items, scopeSettingsFromPublic(scope));
}

export function ProposalScopePanel({
  scope,
  items,
  disabled,
  ru,
  onSetRooms,
}: {
  scope: PublicScope;
  items: ScopeItem[];
  disabled: boolean;
  ru: boolean;
  onSetRooms: (keep: string[]) => void;
}) {
  const live = localScope(scope, items);
  if (!live) return null;
  const allRooms = live.rooms.map((room) => room.room_name);
  const kept = live.rooms.filter((room) => room.included).map((room) => room.room_name);
  const same = (rooms: string[]) => rooms.length === kept.length && rooms.every((room) => kept.includes(room));
  const discountLabel = scope.discount_percent
    ? (ru ? `Скидка за весь объём (${scope.discount_percent}%)` : `Full-scope discount (${scope.discount_percent}%)`)
    : (ru ? "Скидка за весь объём" : "Full-scope discount");
  const current = live.current;

  return (
    <section className="surface proposal-scope-panel" id="proposal-scope">
      <div className="proposal-section-label">{ru ? "Объём работ" : "Your scope"}</div>
      <h2 className="surface-title">{ru ? "Весь объём или вариант" : "Full scope or an option"}</h2>
      {live.whole.discount > 0 ? (
        <p className="surface-subtitle">
          {ru
            ? "Скидка действует, только если взять все помещения. Уберёте хотя бы одно — скидка пропадёт."
            : "The discount applies only when every room is included. Remove any room and the discount no longer applies."}
        </p>
      ) : null}

      <div className="proposal-scope-cards">
        <button
          type="button"
          className={`proposal-scope-card${same(allRooms) ? " is-active" : ""}`}
          disabled={disabled}
          onClick={() => onSetRooms(allRooms)}
        >
          <span className="proposal-scope-card-title">{ru ? "Весь объём" : "Full scope"}</span>
          {live.whole.discount > 0 ? (
            <>
              <span className="proposal-scope-line"><span>{ru ? "Цена до скидки" : "Price before discount"}</span><s>{money(live.whole.price_before)}</s></span>
              <span className="proposal-scope-line is-discount"><span>{discountLabel}</span><span>−{money(live.whole.discount)}</span></span>
            </>
          ) : null}
          <strong className="proposal-scope-total">{money(live.whole.total)}</strong>
        </button>
        {live.options.map((option) => {
          const rooms = option.room_keys
            .map((key) => live.rooms.find((room) => room.key === key)?.room_name)
            .filter((name): name is string => Boolean(name));
          return (
            <button
              key={option.label}
              type="button"
              className={`proposal-scope-card${same(rooms) ? " is-active" : ""}`}
              disabled={disabled}
              onClick={() => onSetRooms(rooms)}
            >
              <span className="proposal-scope-card-title">{option.label}</span>
              <span className="proposal-scope-line"><span>{ru ? "Без скидки" : "No discount"}</span><span>{rooms.length} {ru ? "из" : "of"} {allRooms.length} {ru ? "помещ." : "rooms"}</span></span>
              <strong className="proposal-scope-total">{money(option.total)}</strong>
              <span className="proposal-scope-line is-difference">
                <span>{ru ? "Разница со всем объёмом" : "Difference vs. full scope"}</span>
                <span>{option.difference >= 0 ? "+" : "−"}{money(Math.abs(option.difference))}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="proposal-scope-rooms">
        {live.rooms.map((room) => (
          <label key={room.key} className="proposal-scope-room">
            <input
              type="checkbox"
              checked={room.included}
              disabled={disabled || (room.included && kept.length === 1)}
              onChange={(event) =>
                onSetRooms(event.target.checked ? [...kept, room.room_name] : kept.filter((name) => name !== room.room_name))
              }
            />
            <span>{room.room_name}</span>
            <span className="proposal-scope-room-price">{money(room.amount)}</span>
          </label>
        ))}
      </div>

      <div className="proposal-scope-summary">
        {current.full && current.discount > 0 ? (
          <>
            <span className="proposal-scope-line"><span>{ru ? "Цена до скидки" : "Price before discount"}</span><span>{money(current.price_before)}</span></span>
            <span className="proposal-scope-line is-discount"><span>{discountLabel}</span><span>−{money(current.discount)}</span></span>
          </>
        ) : null}
        <span className="proposal-scope-line is-total"><span>{ru ? "Итого по выбору" : "Your total"}</span><strong>{money(current.total)}</strong></span>
        {!current.full ? (
          <span className="proposal-scope-line is-difference">
            <span>
              {current.discount_lost > 0
                ? (ru ? `Разница со всем объёмом (скидка ${money(current.discount_lost)} не действует)` : `Difference vs. full scope (the ${money(current.discount_lost)} discount no longer applies)`)
                : (ru ? "Разница со всем объёмом" : "Difference vs. full scope")}
            </span>
            <span>{current.difference >= 0 ? "+" : "−"}{money(Math.abs(current.difference))}</span>
          </span>
        ) : null}
      </div>
    </section>
  );
}
