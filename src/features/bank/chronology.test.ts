import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { dayRange, monthRange, runningBalances } from "./chronology";

// Owner, 2026-12-04: «интегрированы карты бизнес-счет. Это Бима и Chase Bank… сделать хронологию
// платежей по этим двум счетам, и сделать приход в CRM».

test("a month is the first day of it up to the first day of the next, any other text is no filter", () => {
  assert.deepEqual(monthRange("2026-11"), { gte: new Date("2026-11-01T00:00:00Z"), lt: new Date("2026-12-01T00:00:00Z") });
  assert.deepEqual(monthRange("2026-12"), { gte: new Date("2026-12-01T00:00:00Z"), lt: new Date("2027-01-01T00:00:00Z") });
  assert.equal(monthRange("2026-13"), null);
  assert.equal(monthRange("2026-1"), null);
  assert.equal(monthRange(""), null);
  assert.equal(monthRange(null), null);
});

test("the balance after each operation is worked back from what the bank holds now", () => {
  // Newest first. Plaid: positive = money out.
  const rows = [
    { id: "pay-rent", amount: 2000, pending: false },
    { id: "client", amount: -3500, pending: false },
    { id: "fuel", amount: 80, pending: false },
  ];
  const checking = runningBalances(rows, 10_000, "depository");
  assert.equal(checking.get("pay-rent"), 10_000);
  assert.equal(checking.get("client"), 12_000, "before the rent left there was $2 000 more");
  assert.equal(checking.get("fuel"), 8_500, "before the client paid there was $3 500 less");
  // A card: its balance is debt, and a charge makes it bigger.
  const card = runningBalances([{ id: "film", amount: 900, pending: false }, { id: "paid-off", amount: -500, pending: false }], 1_400, "credit");
  assert.equal(card.get("film"), 1_400);
  assert.equal(card.get("paid-off"), 500);
});

test("operations still pending at the bank get no balance and do not shift the others", () => {
  const result = runningBalances([{ id: "p", amount: 100, pending: true }, { id: "a", amount: 50, pending: false }, { id: "b", amount: 25, pending: false }], 1000, "depository");
  assert.equal(result.has("p"), false);
  assert.equal(result.get("a"), 1000);
  assert.equal(result.get("b"), 1050);
  assert.equal(runningBalances([{ id: "a", amount: 1, pending: false }], null, "depository").size, 0);
});

test("the bank page filters one account, money in or out and one period, with «Пришло / Ушло»", () => {
  const route = readFileSync(join(process.cwd(), "app/api/v1/finance/bank/overview/route.ts"), "utf8");
  assert.match(route, /accountId: params\.get\("account"\)/);
  assert.match(route, /month: params\.get\("month"\)/);
  const service = readFileSync(join(process.cwd(), "src/features/bank/service.ts"), "utf8");
  assert.match(service, /period: \{/);
  assert.match(service, /balanceAfter: balanceAfter\.get\(tx\.transaction_id\) \?\? null/);
  const page = readFileSync(join(process.cwd(), "components/bank-feeds.tsx"), "utf8");
  assert.match(page, /Все счета/);
  assert.match(page, /Только приход/);
  assert.match(page, /<PeriodBar/);
  assert.match(page, /&from=\$\{periodDayKey\(range\[0\]\)\}&to=\$\{periodDayKey\(range\[1\]\)\}/);
  assert.match(page, /Пришло \{money\(overview\.period\.incoming\)\}/);
  assert.match(page, /filterQuery\(filters\)/);
});

test("money in that may be a client's payment leaves out Stripe payouts, transfers and what the owner set aside", () => {
  const service = readFileSync(join(process.cwd(), "src/features/bank/service.ts"), "utf8");
  const start = service.indexOf("export async function bankIncomeToPost(");
  const body = service.slice(start, service.indexOf("\n}\n", start));
  assert.match(body, /amount: \{ lt: 0 \}/);
  assert.match(body, /\{ category_code: "CLIENT_PAYMENT" \}/);
  // What the owner set aside (checked, not a client's) is read only to recognise its second copy, and never returned.
  assert.match(body, /row\.category === "CLIENT_PAYMENT" \|\| \(row\.reviewStatus !== "confirmed" && isClientIncome\(row\)\)/);
  assert.match(body, /\{ category_code: "TRANSFER", name: \{ contains: "zelle", mode: "insensitive" \} \}/);
  assert.doesNotMatch(body, /STRIPE_PAYOUT/);
  const route = readFileSync(join(process.cwd(), "app/api/v1/finance/bank/income/route.ts"), "utf8");
  assert.match(route, /requireBankOwner/);
});

test("the period filter's days become a UTC date range; a wrong pair gives none", () => {
  const range = dayRange("2026-12-14", "2026-12-21");
  assert.equal(range?.gte.toISOString(), "2026-12-14T00:00:00.000Z");
  assert.equal(range?.lt.toISOString(), "2026-12-21T00:00:00.000Z");
  assert.equal(dayRange("2026-12-21", "2026-12-14"), null);
  assert.equal(dayRange("2026-12", "2026-12-14"), null);
  assert.equal(dayRange(null, null), null);
});
