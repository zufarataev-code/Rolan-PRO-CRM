import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { PeriodBar } from "@/features/crm-shell/period-bar";

test("the server leaves this week's dates empty: the viewer's clock fills them in", () => {
  const html = renderToStaticMarkup(createElement(PeriodBar, { value: { unit: "week", offset: 0 }, onChange: () => {} }));
  assert.match(html, /<b data-period-label="true"><\/b>/);
  assert.doesNotMatch(html, /дек|янв|фев|мар|апр|мая|июн|июл|авг|сен|окт|ноя/);
});

test("a range the screen already knows is drawn on the server", () => {
  const html = renderToStaticMarkup(createElement(PeriodBar, { value: { unit: "week", offset: 0 }, onChange: () => {}, range: "21–27 дек" }));
  assert.match(html, /<b data-period-label="true">21–27 дек<\/b>/);
});

test("«Всё время» does not depend on the clock", () => {
  const html = renderToStaticMarkup(createElement(PeriodBar, { value: { unit: "all", offset: 0 }, onChange: () => {} }));
  assert.match(html, /<b data-period-label="true">Всё время<\/b>/);
});
