import assert from "node:assert/strict";
import { test } from "node:test";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { PeriodBar } from "./period-bar";

// The component is compiled for Next.js (automatic JSX); the test runner needs React by name.
(globalThis as { React?: typeof React }).React = React;

test("the server leaves a dated period label to the viewer's own day", () => {
  const week = renderToStaticMarkup(createElement(PeriodBar, { value: { unit: "week", offset: 0 }, onChange: () => {} }));
  assert.match(week, /data-period-label/);
  assert.doesNotMatch(week, /дек|янв|фев|мар|апр|мая|июн|июл|авг|сен|окт|ноя/);

  const all = renderToStaticMarkup(createElement(PeriodBar, { value: { unit: "all", offset: 0 }, onChange: () => {} }));
  assert.match(all, /Всё время/);
});

test("Today remains visible even when all time or the current week is selected", () => {
  for (const unit of ["all", "week", "day"] as const) {
    const html = renderToStaticMarkup(createElement(PeriodBar, { value: { unit, offset: 0 }, onChange: () => {} }));
    assert.match(html, /class="rp-period-today">Сегодня/);
    assert.doesNotMatch(html, /data-off/);
  }
});
test("calendar renders the shared controls but restricts units to day, week, month", () => {
  const html = renderToStaticMarkup(createElement(PeriodBar, {
    value: { unit: "week", offset: 0 }, onChange: () => {}, onToday: () => {}, onStep: () => {},
    range: "28 дек – 3 янв 2027", units: ["day", "week", "month"], count: 9
  }));
  assert.match(html, /28 дек – 3 янв 2027/);
  assert.match(html, /data-period-count="true">9/);
  assert.doesNotMatch(html, />Год<|>Всё</);
});


test("a short caption preserves the full date-basis name and tooltip", () => {
  const html = renderToStaticMarkup(createElement(PeriodBar, {
    value: { unit: "week", offset: 0 }, onChange: () => {},
    label: "Создание, замер или монтаж • Лос-Анджелес", caption: "Дата проектов · LA",
  }));
  assert.match(html, /aria-label="Создание, замер или монтаж • Лос-Анджелес"/);
  assert.match(html, /title="Создание, замер или монтаж • Лос-Анджелес">Дата проектов · LA</);
});

test("finance can include the quarter in the common period controls without changing other modules", () => {
  const html = renderToStaticMarkup(createElement(PeriodBar<"day"|"week"|"month"|"quarter"|"year">, {
    value: { unit: "quarter", offset: 0 }, onChange: () => {},
    range: "4 квартал 2026", options: [{id:"day",title:"День"},{id:"week",title:"Неделя"},{id:"month",title:"Месяц"},{id:"quarter",title:"Квартал"},{id:"year",title:"Год"}],
  }));
  assert.match(html, /data-rp-period/);
  assert.match(html, /aria-pressed="true">Квартал/);
  assert.match(html, /4 квартал 2026/);
  assert.match(html, /class="rp-period-today">Сегодня/);
  assert.doesNotMatch(html, />Всё</);
});
