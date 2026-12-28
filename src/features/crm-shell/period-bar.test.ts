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
