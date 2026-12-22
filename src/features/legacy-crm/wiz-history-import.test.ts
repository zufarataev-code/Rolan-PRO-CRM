import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const slice = html.slice(html.indexOf("function planWizHistoryCsv("), html.indexOf("function importWizRows("));
const ctx = vm.createContext({});
vm.runInContext(slice, ctx);
const base = {
  code: "876543210", crm_tintwiz_internal_code: "1234567", po_number: "Zakaz #55",
  contact_code: "contact1", contact_name: "Example Name", contact_phone: "(555) 555-0123",
  contact_email: "test@example.invalid", address: "123 Example Ave", status: "Paid in Full",
  invoice_total: "600.00", price: "700.00", invoice_status: "Paid",
  created_at: "2026-01-01 14:51:00", first_install_at: "2026-01-03 10:00:00",
};

test("matches stable codes in current projects and the archive without changing either", () => {
  const current = { orders: [{ _wizCode: "1234567", number: "other" }], archivedOrders: [] };
  const archived = { orders: [], archivedOrders: [{ _wizCode: base.code, number: "other" }] };
  for (const state of [current, archived]) {
    const snapshot = JSON.stringify(state);
    const plan = ctx.planWizHistoryCsv([base], state);
    assert.equal(plan.existing.length, 1);
    assert.equal(plan.ready.length, 0);
    assert.equal(JSON.stringify(state), snapshot);
  }
});

test("holds reused PO and contact identities, and leaves live jobs for a separate plan", () => {
  const plans = [
    ctx.planWizHistoryCsv([base], { orders: [{ number: "zakaz# 55" }] }),
    ctx.planWizHistoryCsv([base], { clients: [{ phone: "+15555550123" }] }),
    ctx.planWizHistoryCsv([base], { clients: [{ email: "TEST@EXAMPLE.INVALID" }] }),
    ctx.planWizHistoryCsv([base, { ...base, code: "234567890" }], {}),
  ];
  assert.deepEqual(plans.map(p => p.hold.length), [1, 1, 1, 2]);
  assert.equal(ctx.planWizHistoryCsv([{ ...base, status: "Install Scheduled" }], {}).notHistory.length, 1);
});

test("archives reference values without revenue, payment, signing or calendar side effects", () => {
  const plan = ctx.planWizHistoryCsv([base], {});
  let ids = 0;
  const [{ order, client }] = ctx.buildWizHistoryEntries(plan.ready, "2026-12-22T00:00:00Z", "owner", () => ++ids);
  assert.equal(order.status, "completed");
  assert.equal(order.paid, 0);
  assert.equal(order.paidAt, undefined);
  assert.equal(order.depositReceived, undefined);
  assert.equal(order.actSignedAt, undefined);
  assert.equal(order.installationAt, undefined);
  assert.equal(order._wizPrice, undefined);
  assert.equal(order.extraServices.length, 0);
  assert.equal(order._tintWizHistory.invoiceReference, "600.00");
  assert.equal(order._tintWizHistory.quoteReference, "700.00");
  assert.equal(client._wizContactCode, base.contact_code);
  assert.equal(ctx.planWizHistoryCsv([base], { archivedOrders: [order], clients: [client] }).existing.length, 1);
});
