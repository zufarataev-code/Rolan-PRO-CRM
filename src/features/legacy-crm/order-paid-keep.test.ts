import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function load(name: string) {
  const start = html.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  const next = html.indexOf("\nfunction ", start + 1);
  return html.slice(start, next < 0 ? html.length : next);
}

function sandbox(order: Record<string, unknown>) {
  let n = 0;
  const context = vm.createContext({
    db: { orders: [order] },
    state: { currentUserId: "owner" },
    uid: () => String(++n),
    save: () => {},
    getOrder: (id: string) => (id === order.id ? order : null),
  });
  vm.runInContext(["orderPayments", "orderPaidTotal", "syncOrderPaid", "paymentLocalDate", "keepLegacyOrderPaid", "addOrderPayment"].map(load).join("\n"), context);
  return context;
}

test("a new payment adds to an amount paid before the payment list existed", () => {
  const order: Record<string, any> = { id: "o1", paid: 500, paidAt: "2026-12-01T12:00:00Z" };
  sandbox(order).addOrderPayment("o1", { amount: 200, method: "zelle", date: "2026-12-10" });
  assert.equal(order.paid, 700);
  assert.equal(order.payments.length, 2);
  assert.equal(order.payments[0].amount, 500);
  assert.equal(order.payments[0].date, "2026-12-01");
  assert.equal(order.payments[0].legacyPaid, true);
  assert.equal(order.payments[0].accountId, null);
});

test("an order with payments already listed only gets the new payment", () => {
  const order: Record<string, any> = { id: "o1", paid: 300, payments: [{ id: "p", amount: 300 }] };
  sandbox(order).addOrderPayment("o1", { amount: 100 });
  assert.equal(order.paid, 400);
  assert.equal(order.payments.length, 2);
});

test("an unpaid order gets no extra line", () => {
  const order: Record<string, any> = { id: "o1", paid: 0 };
  sandbox(order).addOrderPayment("o1", { amount: 100 });
  assert.equal(order.paid, 100);
  assert.equal(order.payments.length, 1);
});
