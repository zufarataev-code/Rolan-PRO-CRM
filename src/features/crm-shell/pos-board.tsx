"use client";

import { useState } from "react";

import type { FastOrderLine } from "@/features/crm-shell/quick-project";
import { fastOrderQty } from "@/features/crm-shell/quick-project";
import { filmsForOffering, offeringsForDirection, type MenuFilm, type MenuOffering } from "@/features/crm-shell/service-menu";

type Direction = { id: string; title: string; category: string };

/** Direction, then the service, then the film — each as a card. The size stays on this same screen. */
export function PosBoard({
  directions,
  offerings,
  films,
  lines,
  onDirection,
  onChange,
}: {
  directions: Direction[];
  offerings: MenuOffering[];
  films: MenuFilm[];
  lines: FastOrderLine[];
  onDirection: (id: string) => void;
  onChange: (lines: FastOrderLine[]) => void;
}) {
  const [directionId, setDirectionId] = useState("");
  const [offering, setOffering] = useState<MenuOffering | null>(null);
  const [film, setFilm] = useState<MenuFilm | null>(null);
  const [widthIn, setWidthIn] = useState("");
  const [heightIn, setHeightIn] = useState("");
  const [count, setCount] = useState("1");
  const [qty, setQty] = useState("1");
  const [price, setPrice] = useState("");
  const [sizeError, setSizeError] = useState("");

  const direction = directions.find((item) => item.id === directionId);
  const choices = offeringsForDirection(offerings, directionId);
  const filmChoices = offering ? filmsForOffering(films, offering) : [];
  const sized = (offering?.unit || "sqft") === "sqft";

  const openDirection = (id: string) => {
    setDirectionId(id);
    setOffering(null);
    setFilm(null);
    onDirection(id);
  };
  const openOffering = (item: MenuOffering) => {
    setOffering(item);
    setFilm(null);
    setPrice(item.price ? String(item.price) : "");
  };
  const add = () => {
    if (!offering || !direction) return;
    const draft: FastOrderLine = {
      offeringId: offering.id,
      offeringName: offering.name,
      serviceId: direction.id,
      catalogId: offering.noFilm ? "" : (film?.id || ""),
      noFilm: offering.noFilm,
      label: film && !offering.noFilm ? `${offering.name} · ${film.name}` : offering.name,
      unit: sized ? "sqft" : offering.unit || "each",
      qty: Number(qty) || 0,
      unitPrice: Number(price) || offering.price || 0,
      widthIn: Number(widthIn) || 0,
      heightIn: Number(heightIn) || 0,
      count: Number(count) || 0,
    };
    if (fastOrderQty(draft) <= 0) {
      setSizeError(sized ? "Укажите ширину, высоту и сколько стёкол" : "Укажите количество");
      return;
    }
    setSizeError("");
    onChange([...lines, draft]);
    setWidthIn("");
    setHeightIn("");
    setQty("1");
    setCount("1");
  };

  return (
    <div className="rp-pos">
      <p className="rp-intake-step">Услуги</p>
      {!directionId ? (
        <div className="rp-pos-grid" role="list">
          {directions.map((item) => (
            <button key={item.id} type="button" className="rp-pos-card" onClick={() => openDirection(item.id)}>
              <b>{item.title}</b>
            </button>
          ))}
        </div>
      ) : (
        <>
          <button type="button" className="rp-pos-back" onClick={() => { setDirectionId(""); setOffering(null); setFilm(null); }}>← Направления</button>
          <p className="rp-intake-step">{direction?.title} · услуга</p>
          <div className="rp-pos-grid">
            {choices.length ? choices.map((item) => (
              <button key={item.id} type="button" className={offering?.id === item.id ? "rp-pos-card is-on" : "rp-pos-card"} onClick={() => openOffering(item)}>
                <b>{item.name}</b>
                <small>{item.price ? `$${item.price}` : "цена по прайсу"} · {item.unit === "sqft" ? "кв. фут" : item.unit}</small>
              </button>
            )) : <p>В прайсе этого направления пока нет услуг. Проект можно открыть по направлению, плёнку выберут позже.</p>}
          </div>
          {offering && filmChoices.length ? (
            <>
              <p className="rp-intake-step">Плёнка</p>
              <div className="rp-pos-grid">
                {filmChoices.map((item) => (
                  <button key={item.id} type="button" className={film?.id === item.id ? "rp-pos-card is-on" : "rp-pos-card"} onClick={() => setFilm(item)}>
                    <b>{item.name}</b>
                  </button>
                ))}
              </div>
            </>
          ) : null}
          {offering ? (
            <div className="rp-pos-size">
              <p className="rp-intake-step">Размер и цена · замер не обязателен</p>
              {sized ? (
                <div className="rp-pos-size-row">
                  <label>Ширина, дюймы<input inputMode="decimal" value={widthIn} onChange={(event) => setWidthIn(event.target.value)} /></label>
                  <label>Высота, дюймы<input inputMode="decimal" value={heightIn} onChange={(event) => setHeightIn(event.target.value)} /></label>
                  <label>Сколько стёкол<input inputMode="numeric" value={count} onChange={(event) => setCount(event.target.value)} /></label>
                </div>
              ) : (
                <label>Количество<input inputMode="decimal" value={qty} onChange={(event) => setQty(event.target.value)} /></label>
              )}
              <label>Цена за {sized ? "кв. фут" : "единицу"}, $<input inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} /></label>
              {sizeError ? <p className="rp-intake-error" role="alert">{sizeError}</p> : null}
              <button type="button" className="rp-pos-add" onClick={add}>Добавить в заказ</button>
            </div>
          ) : null}
        </>
      )}
      {lines.length ? (
        <ul className="rp-pos-lines">
          {lines.map((line, index) => (
            <li key={`${line.offeringId}-${index}`}>
              <span><b>{line.label}</b><small>{fastOrderQty(line)} {line.unit === "sqft" ? "кв. фут" : line.unit} · ${line.unitPrice}</small></span>
              <button type="button" onClick={() => onChange(lines.filter((_, i) => i !== index))}>Убрать</button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
