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

test("server applies to a private workspace with an owner gate and checks archive revision and exact deduplication plan", async () => {
  const { readFileSync } = await import("node:fs");
  const route = readFileSync("app/api/v1/legacy-crm/tintwiz-history-import/route.ts", "utf8");
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(route, /requireRequestSession\(request, \[ROLE_CODES\.OWNER\]\)/);
  assert.match(route, /auth\.session\.preview/);
  assert.match(route, /FOR SHARE/);
  assert.match(route, /TransactionIsolationLevel\.Serializable/);
  assert.match(route, /wizHistoryPreviewToken\(rows, revision, plan\)/);
  assert.match(route, /readyCodes: plan\.ready\.map/);
  assert.match(route, /reviewCodes: plan\.hold/);
  assert.match(html, /Коды для сверки:/);
  assert.match(route, /where: \{ workspace_id: HISTORY_ID, revision \}/);
  assert.doesNotMatch(route, /(?:updateMany|update|create)\([\s\S]{0,150}workspace_id: "primary"/);
  assert.doesNotMatch(html.slice(html.indexOf("function openWizHistoryCsv"), html.indexOf("function viewWizHistory")), /\bsave\s*\(/);
});

// Owner, 2026-12-23: «из раздела "Выполненные проекты" через строку поиска найти данный контакт, чтобы он подгрузился».
test("the archive search finds by name, address, number or phone digits and returns what the draft needs", () => {
  const entries = [
    { order: { id: "wiz-1", number: "PO-77", address: "1450 Ocean Ave, Santa Monica", _tintWizHistory: { shareCode: "AB12", sourceAreaSqft: 214, invoiceReference: "INV-77 · $5,000.00" } }, client: { name: "James Wilson", phone: "(310) 555-0101", email: "james@example.invalid", type: "residential" } },
    { order: { id: "wiz-2", number: "PO-78", address: "9 Main St, Burbank", _tintWizHistory: { shareCode: "ZZ9" } }, client: { name: "Ann Lee", phone: "(818) 555-0199" } },
  ];
  const byName = ctx.searchWizHistory(entries, "james", 0);
  assert.equal(byName.total, 1);
  assert.equal(byName.size, 2);
  assert.deepEqual({ ...byName.entries[0] }, { shareCode: "AB12", sourceAreaSqft: 214, invoiceReference: "INV-77 · $5,000.00", archiveId: "wiz-1", number: "PO-77", address: "1450 Ocean Ave, Santa Monica", name: "James Wilson", company: undefined, phone: "(310) 555-0101", email: "james@example.invalid", clientType: "residential" });
  assert.equal(ctx.searchWizHistory(entries, "burbank").entries[0].archiveId, "wiz-2");
  assert.equal(ctx.searchWizHistory(entries, "818-555").entries[0].archiveId, "wiz-2");
  assert.equal(ctx.searchWizHistory(entries, "PO-77").total, 1);
  assert.equal(ctx.searchWizHistory(entries, "").total, 2);
});

test("a manager searches the archive from «Выполненные проекты»; the import and the whole-file export stay the owner's", async () => {
  const { readFileSync } = await import("node:fs");
  const route = readFileSync("app/api/v1/legacy-crm/tintwiz-history-import/route.ts", "utf8");
  const get = route.slice(route.indexOf("async function getReader("), route.indexOf("export async function POST("));
  assert.match(get, /requireRequestSession\(request, \[ROLE_CODES\.OWNER, ROLE_CODES\.MANAGER\]\)/);
  assert.match(get, /auth\.session\.preview/);
  assert.match(get, /exportAll && !reader\.owner\) return apiError\(403/);
  assert.match(get, /searchWizHistory\(/);
  const post = route.slice(route.indexOf("export async function POST("));
  assert.match(post, /getOwner\(request\)/);
});

test("preview remains valid after unrelated primary edits but not when a new matching client or order appears", () => {
  const before = ctx.planWizHistoryCsv([base], { orders: [{ id: "unrelated", number: "PO-99", notes: "old" }] });
  const after = ctx.planWizHistoryCsv([base], { orders: [{ id: "unrelated", number: "PO-99", notes: "new" }] });
  const changed = ctx.planWizHistoryCsv([base], { clients: [{ phone: "+15555550123" }] });
  assert.equal(ctx.wizHistoryPreviewToken([base], 0, before), ctx.wizHistoryPreviewToken([base], 0, after));
  assert.notEqual(ctx.wizHistoryPreviewToken([base], 0, before), ctx.wizHistoryPreviewToken([base], 0, changed));
  const existing = ctx.planWizHistoryCsv([base], { orders: [{ _wizCode: base.code }] });
  assert.notEqual(ctx.wizHistoryPreviewToken([base], 0, before), ctx.wizHistoryPreviewToken([base], 0, existing));
  assert.notEqual(ctx.wizHistoryPreviewToken([base], 0, before), ctx.wizHistoryPreviewToken([base], 1, before));
  assert.notEqual(ctx.wizHistoryPreviewToken([base], 0, before), ctx.wizHistoryPreviewToken([{ ...base, price: "701" }], 0, before));
});

test("equal preview counts cannot authorize a swapped ready row", () => {
  const other = { ...base, code: "987654321", crm_tintwiz_internal_code: "7654321", po_number: "PO-99",
    contact_code: "contact2", contact_name: "Other Example", contact_phone: "5555550234",
    contact_email: "other@example.invalid", address: "99 Example Ave" };
  const rows = [base, other];
  const left = ctx.planWizHistoryCsv(rows, { orders: [{ number: other.po_number }] });
  const right = ctx.planWizHistoryCsv(rows, { orders: [{ number: base.po_number }] });
  assert.equal(left.ready.length, right.ready.length);
  assert.equal(left.hold.length, right.hold.length);
  assert.notEqual(ctx.wizHistoryPreviewToken(rows, 0, left), ctx.wizHistoryPreviewToken(rows, 0, right));
});
