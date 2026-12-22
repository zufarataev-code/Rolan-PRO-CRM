import assert from "node:assert/strict";
import test from "node:test";
import * as ctx from "./wiz-history-import";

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
  const [{ order, client }] = ctx.buildWizHistoryEntries(plan.ready, "2026-12-22T00:00:00Z", "owner", () => String(++ids));
  assert.equal(order.status, "completed");
  assert.equal(order.paid, 0);
  assert.equal("paidAt" in order, false);
  assert.equal("depositReceived" in order, false);
  assert.equal("actSignedAt" in order, false);
  assert.equal("installationAt" in order, false);
  assert.equal("_wizPrice" in order, false);
  assert.equal(order.extraServices.length, 0);
  assert.equal(order._tintWizHistory.invoiceReference, "600.00");
  assert.equal(order._tintWizHistory.quoteReference, "700.00");
  assert.equal(client._wizContactCode, base.contact_code);
  assert.equal(ctx.planWizHistoryCsv([base], { archivedOrders: [order], clients: [client] }).existing.length, 1);
});

test("requires a verified internal link and holds collisions across identifier namespaces", () => {
  assert.equal(ctx.planWizHistoryCsv([{ ...base, crm_tintwiz_internal_code: "" }], {}).hold.length, 1);
  const other = {
    ...base, code: base.crm_tintwiz_internal_code, crm_tintwiz_internal_code: "7777777",
    po_number: "Zakaz #777", contact_code: "another", contact_name: "Another Example",
    contact_phone: "5555550234", contact_email: "other@example.invalid", address: "777 Example Ave",
  };
  const conflict = ctx.planWizHistoryCsv([base, other], {});
  assert.equal(conflict.ready.length, 0);
  assert.equal(conflict.hold.length, 2);
});

test("server applies to a private workspace with an owner gate and checks both revisions", async () => {
  const { readFileSync } = await import("node:fs");
  const route = readFileSync("app/api/v1/legacy-crm/tintwiz-history-import/route.ts", "utf8");
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(route, /requireRequestSession\(request, \[ROLE_CODES\.OWNER\]\)/);
  assert.match(route, /auth\.session\.preview/);
  assert.match(route, /FOR SHARE/);
  assert.match(route, /TransactionIsolationLevel\.Serializable/);
  assert.match(route, /primary\.revision, revision, rows/);
  assert.match(route, /where: \{ workspace_id: HISTORY_ID, revision \}/);
  assert.doesNotMatch(route, /(?:updateMany|update|create)\([\s\S]{0,150}workspace_id: "primary"/);
  assert.doesNotMatch(html.slice(html.indexOf("function openWizHistoryCsv"), html.indexOf("function viewWizHistory")), /\bsave\s*\(/);
});
