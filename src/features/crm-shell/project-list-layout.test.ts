import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Owner, 2026-12-17 (iPad, «Список»): «не прогружаются проекты… и там видны искривления». The CRM lets long words
// break anywhere, which squeezed the next-step column to one letter and made each row about 300 px tall.
const page = readFileSync("app/crm/projects/page.tsx", "utf8");

test("the project table keeps normal word breaks, one-line headings and a least width per text column", () => {
  assert.match(page, /<table className="[^"]*\[overflow-wrap:normal\][^"]*"/);
  assert.match(page, /<tr className="text-left whitespace-nowrap">/);
  assert.match(page, /<th className="min-w-\[14rem\][^"]*">Следующий шаг<\/th>/);
  assert.match(page, /<th className="min-w-\[12rem\][^"]*">Клиент · адрес<\/th>/);
  assert.match(page, /line-clamp-2 break-words">\{card\.next\}/);
});

test("the list draws the first rows at once and the rest as the person scrolls", () => {
  assert.match(page, /const LIST_PAGE = 60;/);
  assert.match(page, /allRows\.slice\(0, limit\)/);
  assert.match(page, /new IntersectionObserver\(/);
  assert.match(page, /Показать ещё · \{left\}/);
});
