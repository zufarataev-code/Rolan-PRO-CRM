"use client";

import { useEffect, useRef, useState } from "react";

import {
  EMPTY_ADDRESS_PARTS, MIN_ADDRESS_QUERY, findAddressSuggestions, joinAddress, splitAddress, stateCode,
  type AddressParts, type AddressSuggestion,
} from "@/features/crm-shell/address-suggest";

type Props = {
  value: string;
  onChange: (value: string) => void;
  name?: string;
  placeholder?: string;
  invalid?: boolean;
  multiline?: boolean;
  /** A suggestion was taken (the box already shows its one-line address). */
  onPick?: (item: AddressSuggestion) => void;
  onBlur?: () => void;
  lang?: "ru" | "en";
};

/**
 * An address box with the CRM's address search under it: start with the house number and street,
 * suggestions from the map appear while typing, Enter or a tap takes one. A typed address that the map
 * does not know is kept as typed.
 */
export function AddressInput({ value, onChange, name, placeholder = "Номер дома и улица — подсказки появятся", invalid, multiline, onPick, onBlur, lang = "ru" }: Props) {
  const [items, setItems] = useState<AddressSuggestion[]>([]);
  const [state, setState] = useState<"idle" | "searching" | "empty">("idle");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const typed = useRef(false);
  const hideTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!typed.current) return;
    const q = value.trim();
    if (q.length < MIN_ADDRESS_QUERY) {
      setItems([]);
      setState("idle");
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setState("searching");
      setOpen(true);
      void findAddressSuggestions(q, { signal: controller.signal }).then((found) => {
        if (controller.signal.aborted) return;
        setItems(found);
        setActive(0);
        setState(found.length ? "idle" : "empty");
      });
    }, 160);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [value]);

  useEffect(() => () => window.clearTimeout(hideTimer.current), []);

  const pick = (item: AddressSuggestion | undefined) => {
    if (!item) return;
    typed.current = false;
    onChange(item.address);
    onPick?.(item);
    setItems([]);
    setState("idle");
    setOpen(false);
  };

  const common = {
    name,
    value,
    autoComplete: "off",
    placeholder,
    "aria-invalid": Boolean(invalid),
    "aria-autocomplete": "list" as const,
    onFocus: () => { if (items.length) setOpen(true); },
    onBlur: () => {
      hideTimer.current = window.setTimeout(() => setOpen(false), 180);
      onBlur?.();
    },
    onChange: (event: { target: { value: string } }) => {
      typed.current = true;
      onChange(event.target.value);
    },
    onKeyDown: (event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (!open || !items.length) return;
      if (event.key === "ArrowDown") { event.preventDefault(); setActive((i) => Math.min(items.length - 1, i + 1)); }
      else if (event.key === "ArrowUp") { event.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
      else if (event.key === "Enter") { event.preventDefault(); pick(items[active]); }
      else if (event.key === "Escape") setOpen(false);
    },
  };

  return (
    <span className="rp-addr">
      {multiline ? <textarea rows={2} {...common} /> : <input {...common} />}
      {open && (state !== "idle" || items.length) ? (
        <span className="rp-addr-box" role="listbox">
          {state === "searching" && !items.length ? <span className="rp-addr-note">{lang === "en" ? "Searching…" : "Ищу адрес…"}</span> : null}
          {state === "empty" ? <span className="rp-addr-note">{lang === "en" ? "No match. Add the city or keep it as typed." : "Адрес не найден. Допишите город или оставьте как есть."}</span> : null}
          {items.map((item, index) => (
            <button
              key={item.address}
              type="button"
              role="option"
              aria-selected={index === active}
              className={index === active ? "is-active" : ""}
              onMouseDown={(event) => { event.preventDefault(); pick(item); }}
            >
              <b>{item.main}</b>
              <small>{item.secondary}</small>
            </button>
          ))}
        </span>
      ) : null}
    </span>
  );
}

/**
 * Owner, 2026-12-17: «одна умная строка… а потом распределяет» — the standard US card. The smart line
 * searches the map; a taken suggestion (or a typed line, when nothing was taken) is laid out into
 * Street (number + street), Apt/Suite, City, State and ZIP, each one editable by hand.
 */
/** The client's own form (/lead-card) is in English; the CRM keeps the Russian labels. */
const FIELD_LABELS = {
  ru: { search: "Умный поиск: номер дома и улица", street: "Улица и номер (Street)", unit: "Кв. / офис (Apt, Suite)", city: "Город (City)", state: "Штат (State)" },
  en: { search: "Start typing: house number and street", street: "Street", unit: "Apt, Suite", city: "City", state: "State" },
} as const;

export function AddressFields({ parts, onChange, invalid, label = "Адрес проекта", lang = "ru" }: {
  parts: AddressParts;
  onChange: (parts: AddressParts) => void;
  invalid?: boolean;
  label?: string;
  lang?: "ru" | "en";
}) {
  const text = FIELD_LABELS[lang];
  const [line, setLine] = useState(() => joinAddress(parts));
  const picked = useRef(false);
  const lastJoined = useRef(joinAddress(parts));

  // A client picked from the search brings their address: show it on the smart line too.
  useEffect(() => {
    const joined = joinAddress(parts);
    if (joined !== lastJoined.current) {
      lastJoined.current = joined;
      setLine(joined);
    }
  }, [parts]);

  const set = (next: AddressParts) => {
    lastJoined.current = joinAddress(next);
    onChange(next);
  };
  const field = (key: keyof AddressParts) => (event: { target: { value: string } }) => {
    const value = key === "state" ? event.target.value.toUpperCase().slice(0, 2) : event.target.value;
    const next = { ...parts, [key]: value };
    set(next);
    setLine(joinAddress(next));
  };

  return (
    <div className={`rp-addr-card${invalid ? " is-bad" : ""}`}>
      <span className="rp-addr-title">{label}</span>
      <AddressInput
        value={line}
        invalid={invalid}
        placeholder={text.search}
        lang={lang}
        onChange={(value) => {
          picked.current = false;
          setLine(value);
          // A cleared search line clears the address that will be saved, so the required check can run.
          if (!value.trim() && joinAddress(parts)) set({ ...EMPTY_ADDRESS_PARTS });
        }}
        onPick={(item) => {
          picked.current = true;
          const typed = splitAddress(line);
          set({ street: item.street, unit: item.unit || typed.unit || parts.unit, city: item.city, state: stateCode(item.state), zip: item.zip });
        }}
        onBlur={() => {
          // Nothing taken from the list: lay out what was typed, so the fields are never left empty.
          if (picked.current || !line.trim() || line.trim() === joinAddress(parts)) return;
          set(splitAddress(line));
        }}
      />
      <div className="rp-addr-grid">
        <label className="rp-addr-street">{text.street}<input name="addressStreet" value={parts.street} onChange={field("street")} autoComplete="address-line1" /></label>
        <label>{text.unit}<input name="addressUnit" value={parts.unit} onChange={field("unit")} autoComplete="address-line2" /></label>
        <label>{text.city}<input name="addressCity" value={parts.city} onChange={field("city")} autoComplete="address-level2" /></label>
        <label>{text.state}<input name="addressState" value={parts.state} onChange={field("state")} autoComplete="address-level1" maxLength={2} /></label>
        <label>ZIP<input name="addressZip" value={parts.zip} onChange={field("zip")} inputMode="numeric" autoComplete="postal-code" maxLength={10} /></label>
      </div>
    </div>
  );
}

export { EMPTY_ADDRESS_PARTS };
