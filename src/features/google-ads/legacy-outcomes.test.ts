import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { reconcileLegacyGoogleAdsOutcomes, resetLegacyReconcileStateForTests } from "./legacy-outcomes";

test("a timed-out pass backs off and a concurrent pass does not start a second scan", async t => {
  resetLegacyReconcileStateForTests();
  t.after(() => resetLegacyReconcileStateForTests());
  const originals = { workspace: prisma.legacyWorkspace.findUnique, points: prisma.acquisitionTouchpoint.findMany, transaction: prisma.$transaction, sales: prisma.conversionEvent.findMany };
  t.after(() => {
    prisma.legacyWorkspace.findUnique = originals.workspace;
    prisma.acquisitionTouchpoint.findMany = originals.points;
    prisma.$transaction = originals.transaction;
    prisma.conversionEvent.findMany = originals.sales;
  });
  (prisma.legacyWorkspace as any).findUnique = async () => ({ payload: { orders: [{ id: "slow-project" }] } });
  (prisma.acquisitionTouchpoint as any).findMany = async () => [{ legacy_order_id: "slow-project", lead_id: "lead-1", acquisition_touchpoint_id: "touch-1" }];
  (prisma.conversionEvent as any).findMany = async () => [];
  let started = 0;
  (prisma as any).$transaction = async () => {
    started += 1;
    throw new Prisma.PrismaClientKnownRequestError("transaction timed out", { code: "P2028", clientVersion: "test" });
  };
  assert.deepEqual(await reconcileLegacyGoogleAdsOutcomes(), { recorded: 0, failed: 1 });
  assert.equal(started, 1);
  assert.deepEqual(await reconcileLegacyGoogleAdsOutcomes(), { recorded: 0, failed: 0 }, "the next cycle waits instead of opening more timed-out transactions");
  assert.equal(started, 1);
  resetLegacyReconcileStateForTests();
  (prisma.legacyWorkspace as any).findUnique = async () => ({ payload: { orders: [{ id: "slow-a" }, { id: "slow-b" }] } });
  (prisma.acquisitionTouchpoint as any).findMany = async () => [
    { legacy_order_id: "slow-a", lead_id: "lead-1", acquisition_touchpoint_id: "touch-a" },
    { legacy_order_id: "slow-b", lead_id: "lead-2", acquisition_touchpoint_id: "touch-b" },
  ];
  const attempted: string[] = [];
  (prisma as any).$transaction = async () => {
    attempted.push("try");
    throw new Prisma.PrismaClientKnownRequestError("transaction timed out", { code: "P2028", clientVersion: "test" });
  };
  assert.equal((await reconcileLegacyGoogleAdsOutcomes()).failed, 1);
  assert.equal(attempted.length, 1, "a timeout stops the batch instead of skipping the rest");

  resetLegacyReconcileStateForTests();
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => { release = resolve; });
  (prisma as any).$transaction = async (callback: any) => {
    started += 1;
    await held;
    return callback({
      $executeRaw: async () => 1,
      deal: { findFirst: async () => null },
      conversionEvent: { findFirst: async () => null },
      conversionAdjustment: { findFirst: async () => null },
    });
  };
  const first = reconcileLegacyGoogleAdsOutcomes();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(await reconcileLegacyGoogleAdsOutcomes(), { recorded: 0, failed: 0 });
  release();
  await first;
});

test("a missing lead link never borrows another project's attribution", async t => {
  resetLegacyReconcileStateForTests();
  const originals = { workspace: prisma.legacyWorkspace.findUnique, points: prisma.acquisitionTouchpoint.findMany, transaction: prisma.$transaction, sales: prisma.conversionEvent.findMany };
  t.after(() => { prisma.legacyWorkspace.findUnique = originals.workspace; prisma.acquisitionTouchpoint.findMany = originals.points; prisma.$transaction = originals.transaction; prisma.conversionEvent.findMany = originals.sales; });
  (prisma.conversionEvent as any).findMany = async () => [];
  for (const leadId of [null, "11111111-1111-4111-8111-111111111111"]) {
    (prisma.legacyWorkspace as any).findUnique = async () => ({ payload: { orders: [{ id: "unlinked-order", canonicalLeadId: leadId, timeline: [{ key: "proposal_sent", at: new Date().toISOString() }] }] } });
    (prisma.acquisitionTouchpoint as any).findMany = async () => [{ legacy_order_id: "different-order", lead_id: leadId, acquisition_touchpoint_id: "unrelated-click" }];
    (prisma as any).$transaction = async (callback: any) => callback({
      $executeRaw: async () => 1,
      deal: { findFirst: async () => { throw new Error("An unrelated touchpoint must not produce an outcome"); } },
      conversionEvent: { findFirst: async () => null },
    });
    assert.deepEqual(await reconcileLegacyGoogleAdsOutcomes(), { recorded: 0, failed: 0 });
  }
});

test("actual proposal sharing qualifies once, while publishing its link does not", async t => {
  const replace = (model: any, method: string, implementation: any) => {
    const original = model[method];
    model[method] = implementation;
    t.after(() => { model[method] = original; });
  };
  const order = { id: "shared-proposal", timeline: [{ key: "premium_proposal_published", at: "2026-10-01T10:00:00Z" }] };
  const point = { legacy_order_id: order.id, lead_id: "lead-1", client_id: "client-1", acquisition_touchpoint_id: "touchpoint-1" };
  const events: any[] = [], outboxes: any[] = [];
  const tx = {
    $executeRaw: async () => 1,
    lead: { findUnique: async () => null },
    deal: { findFirst: async () => null },
    acquisitionTouchpoint: { findUnique: async () => point },
    googleAdsIntegrationSetting: { findUnique: async () => ({
      conversion_owner_customer_id: "1234567890", qualified_lead_action_id: "123",
      qualification_rules: { pipeline_status_code: "PROPOSAL_SENT" }, rule_version: "v1",
    }) },
    conversionEvent: {
      findFirst: async ({ where }: any) => where.event_type === "qualified_lead" ? events[0] ?? null : null,
      upsert: async ({ create, update }: any) => {
        assert.deepEqual(update, {}, "existing outcome facts stay immutable");
        const existing = events.find(event => event.transaction_id === create.transaction_id);
        if (existing) return existing;
        const event = { ...create, conversion_event_id: "qualified-1" };
        events.push(event);
        return event;
      },
    },
    conversionUploadOutbox: { upsert: async ({ create, update }: any) => {
      assert.deepEqual(update, {}, "existing delivery history stays immutable");
      const existing = outboxes.find(row => row.transaction_id === create.transaction_id);
      if (existing) return existing;
      outboxes.push(create);
      return create;
    } },
  };
  replace(prisma.legacyWorkspace, "findUnique", async () => ({ payload: { orders: [order] } }));
  replace(prisma.acquisitionTouchpoint, "findMany", async () => [point]);
  replace(prisma.conversionEvent, "findMany", async () => []);
  replace(prisma, "$transaction", async (callback: any) => callback(tx));
  const network = t.mock.method(globalThis, "fetch", async () => { throw new Error("This test must stay offline."); });
  assert.equal((await reconcileLegacyGoogleAdsOutcomes()).failed, 0);
  assert.equal(events.length, 0, "a prepared public link is not evidence of sharing");
  order.timeline.push({ key: "premium_proposal_sent", at: "2026-10-01T11:00:00Z" });
  assert.equal((await reconcileLegacyGoogleAdsOutcomes()).failed, 0);
  const recorded = structuredClone({ event: events[0], outbox: outboxes[0] });
  assert.equal((await reconcileLegacyGoogleAdsOutcomes()).failed, 0);
  assert.equal(events.length, 1);
  assert.equal(events[0].event_type, "qualified_lead");
  assert.equal(events[0].occurred_at.toISOString(), "2026-10-01T11:00:00.000Z");
  assert.equal(outboxes.length, 1);
  order.timeline.push({ key: "proposal_sent", at: "2026-10-01T12:00:00Z" });
  assert.equal((await reconcileLegacyGoogleAdsOutcomes()).failed, 0);
  assert.equal(events.length, 1, "the ordinary sharing event reuses the same outcome");
  assert.equal(outboxes.length, 1);
  assert.deepEqual({ event: events[0], outbox: outboxes[0] }, recorded);
  assert.equal(network.mock.callCount(), 0);
});

function fixture(t: TestContext) {
  const replace = (model: any, method: string, implementation: any) => {
    const original = model[method];
    model[method] = implementation;
    t.after(() => { model[method] = original; });
  };
  const order = { id: "refund-project", status: "completed" };
  const payload = { orders: [order], finance: { transactions: [] as any[] } };
  const original = { conversion_event_id: "original-sale", event_type: "converted_lead", transaction_id: "crm-project-refund-project-sale", conversion_value: new Prisma.Decimal(1000), currency: "USD" };
  const adjustments: any[] = [], outboxes: any[] = [];
  replace(prisma, "$transaction", async (callback: any) => callback(prisma));
  replace(prisma, "$executeRaw", async () => 1);
  replace(prisma.legacyWorkspace, "findUnique", async () => ({ payload }));
  replace(prisma.acquisitionTouchpoint, "findMany", async () => []);
  replace(prisma.conversionEvent, "findFirst", async () => original);
  replace(prisma.conversionEvent, "findUnique", async () => original);
  replace(prisma.conversionEvent, "findMany", async () => [{ transaction_id: original.transaction_id, deal: { legacy_order_id: order.id } }]);
  replace(prisma.conversionAdjustment, "findFirst", async ({ orderBy }: any) => {
    assert.deepEqual(orderBy, [{ adjustment_type: "desc" }, { occurred_at: "desc" }, { created_at: "desc" }]);
    return [...adjustments].reverse().sort((left, right) =>
      right.adjustment_type.localeCompare(left.adjustment_type)
      || (right.occurred_at?.getTime() ?? 0) - (left.occurred_at?.getTime() ?? 0)
      || (right.created_at?.getTime() ?? 0) - (left.created_at?.getTime() ?? 0)
    )[0] ?? null;
  });
  replace(prisma.conversionAdjustment, "count", async () => adjustments.length);
  replace(prisma.conversionAdjustment, "findUnique", async ({ where }: any) => {
    const key = where.conversion_event_id_financial_reference_id_adjustment_type;
    return adjustments.find(item => Object.entries(key).every(([field, value]) => item[field] === value)) ?? null;
  });
  replace(prisma.conversionAdjustment, "create", async ({ data }: any) => {
    const adjustment = { ...data, conversion_adjustment_id: `correction-${adjustments.length + 1}` };
    adjustments.push(adjustment);
    return adjustment;
  });
  replace(prisma.googleAdsIntegrationSetting, "findUnique", async () => ({ conversion_owner_customer_id: "1234567890", converted_lead_action_id: "123", upload_enabled: false }));
  replace(prisma.conversionAdjustmentOutbox, "findFirst", async ({ where }: any) => outboxes.find(item => item.conversion_adjustment_id === where.conversion_adjustment_id) ?? null);
  replace(prisma.conversionAdjustmentOutbox, "upsert", async ({ create, update }: any) => {
    assert.deepEqual(update, {}, "delivery history must not be rewritten");
    const row = { ...create, conversion_adjustment_outbox_id: `delivery-${outboxes.length + 1}` };
    outboxes.push(row);
    return row;
  });
  const network = t.mock.method(globalThis, "fetch", async () => { throw new Error("This test must stay offline."); });
  t.after(() => { assert.equal(network.mock.callCount(), 0); });
  resetLegacyReconcileStateForTests();
  return { order, payload, original, adjustments, outboxes };
}

test("removing the last refund appends one restoration without rewriting prior corrections or the sale", async t => {
  const { payload, original, adjustments, outboxes } = fixture(t);
  assert.deepEqual(await reconcileLegacyGoogleAdsOutcomes(), { recorded: 0, failed: 0 });
  assert.equal(adjustments.length, 0, "refund-free sales without correction history need no restatement");
  payload.finance.transactions = [100, 50].map((amount, index) => ({ id: `refund-${index}`, orderId: "refund-project", type: "expense", category: "refund", amount }));
  assert.equal((await reconcileLegacyGoogleAdsOutcomes()).failed, 0);
  assert.equal(adjustments[0].adjusted_value.toFixed(2), "850.00");
  const first = { ...adjustments[0] };
  payload.finance.transactions.pop();
  assert.equal((await reconcileLegacyGoogleAdsOutcomes()).failed, 0);
  assert.equal(adjustments[1].adjusted_value.toFixed(2), "900.00");
  const second = { ...adjustments[1] };
  payload.finance.transactions = [];
  assert.equal((await reconcileLegacyGoogleAdsOutcomes()).failed, 0);
  assert.equal(adjustments[2].adjusted_value.toFixed(2), "1000.00");
  assert.equal(adjustments[2].financial_reference_id, "legacy-project-refund-project-revision-3");
  assert.equal(adjustments[2].reason, "Customer refund removed in CRM");
  assert.ok(adjustments[2].occurred_at >= adjustments[1].occurred_at);
  assert.deepEqual(await reconcileLegacyGoogleAdsOutcomes(), { recorded: 0, failed: 0 });
  assert.deepEqual(await reconcileLegacyGoogleAdsOutcomes(), { recorded: 0, failed: 0 });
  assert.equal(adjustments.length, 3, "repeated sync does not append another restoration");
  assert.equal(outboxes.length, 3);
  assert.deepEqual(adjustments.slice(0, 2), [first, second]);
  assert.ok(adjustments.every(item => item.original_transaction_id === original.transaction_id && item.adjustment_type === "RESTATEMENT"));
  assert.ok(outboxes.every(item => item.original_transaction_id === original.transaction_id && item.processing_status === "queued"));
  assert.equal(original.conversion_value.toFixed(2), "1000.00");
});

test("zero refunds do not undo an unrelated manual restatement", async t => {
  const { adjustments, outboxes } = fixture(t);
  const manual = { conversion_event_id: "original-sale", financial_reference_id: "owner-correction", adjustment_type: "RESTATEMENT", adjusted_value: new Prisma.Decimal(700) };
  adjustments.push(manual);
  assert.equal((await reconcileLegacyGoogleAdsOutcomes()).failed, 0);
  assert.deepEqual(adjustments, [manual]);
  assert.equal(outboxes.length, 0);
});

test("cancellation still retracts once and removing refunds never revives a retracted conversion", async t => {
  const { order, payload, adjustments, outboxes } = fixture(t);
  order.status = "cancelled";
  payload.finance.transactions = [{ orderId: order.id, type: "expense", category: "refund", amount: 100 }];
  assert.equal((await reconcileLegacyGoogleAdsOutcomes()).failed, 0);
  assert.equal(adjustments[0].adjustment_type, "RETRACTION");
  assert.equal(adjustments[0].adjusted_value, null);
  const retraction = { ...adjustments[0] };
  order.status = "completed";
  payload.finance.transactions = [];
  assert.deepEqual(await reconcileLegacyGoogleAdsOutcomes(), { recorded: 0, failed: 0 });
  assert.deepEqual(adjustments, [retraction]);
  assert.equal(outboxes.length, 1);
});

test("a backdated owner retraction behind a later legacy restatement prevents refund-removal restoration", async t => {
  const { order, payload, original, adjustments, outboxes } = fixture(t);
  adjustments.push(
    { financial_reference_id: "owner-backdated-retraction", adjustment_type: "RETRACTION", adjusted_value: null, occurred_at: new Date("2026-10-01T12:00:00Z") },
    { financial_reference_id: "legacy-project-refund-project-revision-1", adjustment_type: "RESTATEMENT", adjusted_value: new Prisma.Decimal(850), occurred_at: new Date("2026-10-20T12:00:00Z") },
  );
  const saved = adjustments.map(item => ({ ...item }));
  assert.equal((await reconcileLegacyGoogleAdsOutcomes()).failed, 0);
  assert.deepEqual(await reconcileLegacyGoogleAdsOutcomes(), { recorded: 0, failed: 0 });
  payload.finance.transactions = [{ orderId: order.id, type: "expense", category: "refund", amount: 50 }];
  assert.equal((await reconcileLegacyGoogleAdsOutcomes()).failed, 0);
  assert.deepEqual(adjustments, saved, "neither zero nor partial refunds revive a terminal retraction");
  assert.equal(outboxes.length, 0);
  assert.equal(original.conversion_value.toFixed(2), "1000.00");
});

const WEB_LEAD = "22222222-2222-4222-8222-222222222222";
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
const consent = (state: string, days: number) => ({ ad_user_data: state, effective_at: daysAgo(days), created_at: daysAgo(days) });
const webOrder = (over: any = {}) => ({ id: "web-project", canonicalLeadId: WEB_LEAD, timeline: [{ key: "proposal_sent", at: daysAgo(2).toISOString() }], ...over });
const paidOrder = (over: any = {}) => webOrder({ depositReceived: true, paid: 100, projectEstimateSnapshot: { revenue: 2500 }, timeline: [{ key: "proposal_sent", at: daysAgo(4).toISOString() }, { key: "accepted_by_payment", at: daysAgo(3).toISOString() }], ...over });
const webLead = (over: any = {}) => ({ lead_id: WEB_LEAD, email: "fixture@example.invalid", phone: null, created_at: daysAgo(5), deals: [], consents: [consent("GRANTED", 5)], ...over });

/** Offline stand-ins for the database, Google and Meta: `meta.calls` counts any Meta producer reached. */
function contactOnly(t: TestContext) {
  const replace = (model: any, method: string, implementation: any) => {
    const original = model[method];
    model[method] = implementation;
    t.after(() => { model[method] = original; });
  };
  const state: any = { orders: [], points: [], leads: [], deal: null };
  const events: any[] = [], outboxes: any[] = [], leadQueries: any[] = [], pointQueries: any[] = [], meta = { calls: 0 };
  const tx = {
    $executeRaw: async () => 1,
    deal: { findFirst: async () => state.deal },
    acquisitionTouchpoint: { findFirst: async () => null, findUnique: async () => state.points[0] ?? null },
    googleAdsIntegrationSetting: { findUnique: async () => ({
      conversion_owner_customer_id: "1234567890", qualified_lead_action_id: "123", converted_lead_action_id: "456",
      qualification_rules: { pipeline_status_code: "PROPOSAL_SENT" }, rule_version: "v1",
    }) },
    conversionEvent: {
      findFirst: async ({ where }: any) => events.find(event => event.event_type === where.event_type) ?? null,
      findUnique: async () => { meta.calls += 1; return null; },
      upsert: async ({ create, update }: any) => {
        assert.deepEqual(update, {}, "existing outcome facts stay immutable");
        const existing = events.find(event => event.transaction_id === create.transaction_id);
        if (existing) return existing;
        const event = { ...create, conversion_event_id: `event-${events.length + 1}` };
        events.push(event);
        return event;
      },
    },
    conversionUploadOutbox: { upsert: async ({ create, update }: any) => {
      assert.deepEqual(update, {}, "existing delivery history stays immutable");
      const existing = outboxes.find(row => row.transaction_id === create.transaction_id);
      if (existing) return existing;
      outboxes.push(create);
      return create;
    } },
    conversionAdjustment: { findFirst: async () => null },
    lead: { findUnique: async () => { meta.calls += 1; return null; } },
    metaCapiOutbox: { createMany: async () => { meta.calls += 1; return { count: 0 }; } },
  };
  replace(prisma.legacyWorkspace, "findUnique", async () => ({ payload: { orders: state.orders } }));
  replace(prisma.acquisitionTouchpoint, "findMany", async (args: any) => { pointQueries.push(args); return state.points; });
  replace(prisma.conversionEvent, "findMany", async () => events.filter(event => event.event_type === "converted_lead").map(event => ({ transaction_id: event.transaction_id, deal: null })));
  // Applies the query's own filters, newest-consent ordering and limit, so the tests exercise what was asked of the database.
  replace(prisma.lead, "findMany", async (args: any) => {
    leadQueries.push(args);
    const consents = args.select.consent_snapshots;
    return state.leads
      .filter((lead: any) => args.where.lead_id.in.includes(lead.lead_id) && lead.created_at >= args.where.created_at.gte)
      .map((lead: any) => ({ ...lead, consent_snapshots: lead.consents
        .filter((row: any) => row.effective_at <= consents.where.effective_at.lte)
        .sort((a: any, b: any) => b.effective_at - a.effective_at || b.created_at - a.created_at)
        .slice(0, consents.take).map((row: any) => ({ ad_user_data: row.ad_user_data })) }));
  });
  replace(prisma, "$transaction", async (callback: any) => callback(tx));
  const network = t.mock.method(globalThis, "fetch", async () => { throw new Error("This test must stay offline."); });
  t.after(() => assert.equal(network.mock.callCount(), 0));
  resetLegacyReconcileStateForTests();
  return {
    events, outboxes, leadQueries, pointQueries, meta,
    again: () => reconcileLegacyGoogleAdsOutcomes(),
    run: (setup: any) => {
      Object.assign(state, { points: [], leads: [], deal: null }, setup);
      events.length = outboxes.length = leadQueries.length = pointQueries.length = meta.calls = 0;
      return reconcileLegacyGoogleAdsOutcomes();
    },
  };
}

test("a signed website lead with granted consent and a contact qualifies its project once, without Meta", async t => {
  const fx = contactOnly(t);
  const order = webOrder();
  assert.deepEqual(await fx.run({ orders: [order], leads: [webLead()] }), { recorded: 0, failed: 0 });
  const [event] = fx.events;
  assert.equal(fx.events.length, 1);
  assert.equal(event.event_type, "qualified_lead");
  assert.equal(event.transaction_id, `crm-lead-${WEB_LEAD}-qualified`);
  assert.equal(event.lead_id, WEB_LEAD);
  assert.equal(event.client_id, null, "a client's other jobs and contact are never borrowed");
  assert.equal(event.attribution_touchpoint_id, null, "no paid attribution is invented");
  assert.equal(event.occurred_at.toISOString(), order.timeline[0].at);
  assert.equal(event.event_source, "OTHER");
  assert.equal(fx.outboxes.length, 1);
  assert.equal(fx.outboxes[0].transaction_id, event.transaction_id);
  assert.equal(fx.outboxes[0].action_id, "123");
  assert.equal(fx.meta.calls, 0, "a Google-only outcome must not start feeding Meta");
  assert.equal(fx.leadQueries.length, 1, "one bounded lead query, not one per project");
  const [query] = fx.leadQueries;
  assert.deepEqual(query.where.lead_id, { in: [WEB_LEAD] });
  const since = query.where.created_at.gte, asOf = query.select.consent_snapshots.where.effective_at.lte;
  assert.equal(asOf.getTime() - since.getTime(), 63 * 86_400_000, "the window and the consent are judged at one reconciliation time");
  assert.ok(Math.abs(Date.now() - asOf.getTime()) < 60_000);
  assert.deepEqual(query.select.consent_snapshots.orderBy, [{ effective_at: "desc" }, { created_at: "desc" }]);
  assert.equal(query.select.consent_snapshots.take, 1);
  const saved = structuredClone({ events: fx.events, outboxes: fx.outboxes });
  assert.deepEqual(await fx.again(), { recorded: 0, failed: 0 });
  assert.deepEqual({ events: fx.events, outboxes: fx.outboxes }, saved, "repeated sync neither duplicates nor rewrites the outcome");
  assert.equal(fx.meta.calls, 0);
});

test("a paid website project records one sale with its original date and value, without Meta", async t => {
  const fx = contactOnly(t);
  const order = paidOrder();
  assert.deepEqual(await fx.run({ orders: [order], leads: [webLead()] }), { recorded: 1, failed: 0 });
  const sale = fx.events.find(event => event.event_type === "converted_lead");
  assert.equal(fx.events.length, 2, "the proposal and the sale");
  assert.equal(sale.transaction_id, "crm-project-web-project-sale");
  assert.equal(sale.lead_id, WEB_LEAD);
  assert.equal(sale.client_id, null);
  assert.equal(sale.attribution_touchpoint_id, null);
  assert.equal(sale.occurred_at.toISOString(), order.timeline[1].at);
  assert.equal(sale.conversion_value.toFixed(2), "2500.00");
  assert.equal(sale.currency, "USD");
  assert.equal(fx.outboxes.find(row => row.transaction_id === sale.transaction_id).action_id, "456");
  assert.equal(fx.meta.calls, 0, "neither the stage nor the sale reaches Meta");
  assert.deepEqual(await fx.again(), { recorded: 1, failed: 0 });
  assert.equal(fx.events.length, 2);
  assert.equal(fx.outboxes.length, 2);
  assert.equal(fx.meta.calls, 0);
});

test("consent is judged as of the reconciliation time: the newest record already in force decides", async t => {
  const fx = contactOnly(t);
  const lead = (consents: any[]) => webLead({ consents });
  await fx.run({ orders: [webOrder()], leads: [lead([consent("DENIED", 5), consent("GRANTED", 1)])] });
  assert.equal(fx.events.length, 1, "a later grant replaces an earlier refusal");
  await fx.run({ orders: [webOrder()], leads: [lead([consent("GRANTED", 5), consent("DENIED", -2)])] });
  assert.equal(fx.events.length, 1, "a withdrawal dated in the future is not yet in force");
  const unusable = [
    [consent("GRANTED", 5), consent("DENIED", 1)],
    [consent("GRANTED", 5), consent("UNKNOWN", 1)],
    [consent("DENIED", 5), consent("GRANTED", -2)],
    [consent("GRANTED", -1)],
    [],
  ];
  for (const consents of unusable) {
    assert.deepEqual(await fx.run({ orders: [webOrder()], leads: [lead(consents)] }), { recorded: 0, failed: 0 });
    assert.equal(fx.events.length, 0, "withdrawn, unknown, future-granted or missing consent records nothing");
    assert.equal(fx.outboxes.length, 0);
  }
  // The query itself, not only the stand-in, must ask for consent in force at this pass's reconciliation time.
  const before = Date.now();
  await fx.run({ orders: [webOrder()], leads: [lead([consent("GRANTED", 5)])] });
  const asOf = fx.leadQueries[0].select.consent_snapshots.where.effective_at.lte.getTime();
  assert.ok(asOf >= before && asOf <= Date.now());
});

test("only facts already dated by the reconciliation time count, so a mixed timeline records its past half", async t => {
  const fx = contactOnly(t);
  const inDays = (days: number) => daysAgo(-days).toISOString();
  const early = paidOrder({ timeline: [{ key: "proposal_sent", at: daysAgo(2).toISOString() }, { key: "accepted_by_payment", at: inDays(2) }] });
  assert.deepEqual(await fx.run({ orders: [early], leads: [webLead()] }), { recorded: 0, failed: 0 });
  assert.deepEqual(fx.events.map(event => event.event_type), ["qualified_lead"], "the past proposal records; a future acceptance waits");
  assert.equal(fx.events[0].occurred_at.toISOString(), early.timeline[0].at);
  const late = paidOrder({ timeline: [{ key: "proposal_sent", at: inDays(2) }, { key: "accepted_by_payment", at: daysAgo(3).toISOString() }] });
  assert.deepEqual(await fx.run({ orders: [late], leads: [webLead()] }), { recorded: 1, failed: 0 });
  assert.deepEqual(fx.events.map(event => event.event_type), ["converted_lead"], "the past sale records; a future proposal waits");
  assert.equal(fx.events[0].occurred_at.toISOString(), late.timeline[1].at);
  assert.equal(fx.meta.calls, 0);
});

test("a project is ineligible unless its own lead is current, unshared, consented and contactable", async t => {
  const fx = contactOnly(t);
  const click = { legacy_order_id: "other-project", lead_id: WEB_LEAD, client_id: null, acquisition_touchpoint_id: "other-click", session_attributes: null };
  const cases: Array<[string, any, number]> = [
    ["no lead link", { orders: [webOrder({ canonicalLeadId: undefined })], leads: [webLead()] }, 0],
    ["a dangling lead id", { orders: [webOrder()], leads: [] }, 1],
    ["acquisition recorded for another project", { orders: [webOrder()], points: [click], leads: [webLead()] }, 0],
    ["a lead claimed by two projects", { orders: [webOrder(), webOrder({ id: "copied-project" })], leads: [webLead()] }, 0],
    ["a lead bound to another project's deal", { orders: [webOrder()], leads: [webLead({ deals: [{ legacy_order_id: "other-project" }] })] }, 1],
    ["a deal of this project owned by another lead", { orders: [webOrder()], deal: { deal_id: "deal-1", lead_id: "33333333-3333-4333-8333-333333333333" }, leads: [webLead()] }, 1],
    ["no usable email or phone", { orders: [webOrder()], leads: [webLead({ email: "not-an-email", phone: "12" })] }, 1],
    ["a lead outside the upload window", { orders: [webOrder()], leads: [webLead({ created_at: daysAgo(64), consents: [consent("GRANTED", 64)] })] }, 1],
    ["outcomes outside the upload window", { orders: [paidOrder({ timeline: [{ key: "proposal_sent", at: daysAgo(70).toISOString() }, { key: "accepted_by_payment", at: daysAgo(69).toISOString() }] })], leads: [webLead()] }, 0],
    ["only a stage dated in the future", { orders: [webOrder({ timeline: [{ key: "proposal_sent", at: daysAgo(-2).toISOString() }] })], leads: [webLead()] }, 0],
    ["only a sale dated in the future", { orders: [paidOrder({ timeline: [{ key: "accepted_by_payment", at: daysAgo(-2).toISOString() }] })], leads: [webLead()] }, 0],
    ["an outcome that predates the lead", { orders: [paidOrder({ timeline: [{ key: "proposal_sent", at: daysAgo(10).toISOString() }, { key: "accepted_by_payment", at: daysAgo(9).toISOString() }] })], leads: [webLead()] }, 1],
    ["a project with a long legacy id", { orders: [webOrder({ id: "x".repeat(121) })], leads: [webLead()] }, 0],
  ];
  for (const [name, setup, queries] of cases) {
    assert.deepEqual(await fx.run(setup), { recorded: 0, failed: 0 }, name);
    assert.equal(fx.events.length, 0, name);
    assert.equal(fx.outboxes.length, 0, name);
    assert.equal(fx.leadQueries.length, queries, name);
    assert.equal(fx.meta.calls, 0, name);
  }
  // Loose-looking text must never reach the uuid column, where it would fail the whole pass.
  await fx.run({ orders: [webOrder({ canonicalLeadId: `11111111-${"-".repeat(27)}` })], leads: [webLead()] });
  assert.deepEqual(fx.pointQueries[0].where.OR[1], { lead_id: { in: [] } });
  assert.equal(fx.leadQueries.length, 0);
});

test("click-based projects still feed Google and Meta as before", async t => {
  const fx = contactOnly(t);
  const click = { legacy_order_id: "web-project", lead_id: WEB_LEAD, client_id: "client-1", acquisition_touchpoint_id: "click-1", session_attributes: null };
  assert.deepEqual(await fx.run({ orders: [paidOrder()], points: [click] }), { recorded: 1, failed: 0 });
  assert.equal(fx.leadQueries.length, 0, "the contact-only lookup never runs for an attributed project");
  assert.equal(fx.events.length, 2);
  assert.ok(fx.events.every(event => event.attribution_touchpoint_id === "click-1" && event.client_id === "client-1"));
  assert.ok(fx.meta.calls >= 2, "the stage and the sale are still offered to Meta");
});
