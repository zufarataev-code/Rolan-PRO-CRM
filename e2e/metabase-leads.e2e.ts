import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import connection from "../analytics/airbyte-leads.json";
import { prisma } from "../src/lib/db";
import { assertSafeE2eTarget, assertServerUsesTestDatabase } from "./guard";

const base = process.env.E2E_BASE_URL || "http://127.0.0.1:3000";
assertSafeE2eTarget(base);
after(() => prisma.$disconnect());

test("The Airbyte source exposes one fact per lead and reflects corrections and deletions", async () => {
  await assertServerUsesTestDatabase(base, prisma);
  assert.deepEqual(connection.configurations.streams, [
    { namespace: "crm_reporting", name: "lead_facts", syncMode: "full_refresh_overwrite" },
  ]);
  await prisma.$transaction(async tx => {
    const lead_id = randomUUID();
    const key = createHash("sha256").update("rolanpro:lead:" + lead_id).digest("hex");
    const read = () => tx.$queryRaw<Record<string, unknown>[]>`
      SELECT * FROM crm_reporting.lead_facts WHERE lead_key = ${key}`;
    const created_at = new Date("2026-07-01T06:59:59Z");
    const status = await tx.pipelineStatus.findUniqueOrThrow({ where: { status_code: "NEW_LEAD" } });
    const lead = await tx.lead.create({ data: {
      lead_id, name: "Private fixture", email: "private@example.test", notes: "private",
      pipeline_status_id: status.pipeline_status_id, created_at,
    } });
    assert.deepEqual(await read(), [{
      lead_key: key, lead_date: new Date("2026-06-30"), created_at, lead_updated_at: lead.updated_at,
      source_key: "unknown", pipeline_status: "NEW_LEAD", outcome_stage: null, contact_tag: null,
      google_ads_customer_id: null, google_ads_campaign_id: null,
      meta_campaign_id: null, meta_adset_id: null, meta_ad_id: null,
    }]);

    await tx.lead.update({ where: { lead_id }, data: { source_tag: "google_ads", contact_tag: "REACHED" } });
    await tx.acquisitionTouchpoint.createMany({ data: [
      { lead_id, google_ads_customer_id: "123", google_ads_campaign_id: "456", captured_at: created_at, gclid: "private" },
      { lead_id, google_ads_customer_id: "123", google_ads_campaign_id: "789", captured_at: new Date("2026-07-02") },
    ] });
    const google = await read();
    assert.equal(google.length, 1);
    assert.equal(google[0].google_ads_campaign_id, "456");
    assert.equal(google[0].contact_tag, "REACHED");

    await tx.lead.update({ where: { lead_id }, data: {
      source_tag: "meta", source_tag_detail: "IG", external_source: "meta_lead_ads", external_submission_id: lead_id,
    } });
    const attrs = { provider: "meta_lead_ads", leadgen_id: lead_id, ad_id: "123456789012345678", campaign_id: "789", adset_id: "private" };
    const touch = await tx.acquisitionTouchpoint.create({ data: {
      lead_id, utm_medium: "paid_social", session_attributes: attrs,
    } });
    const [meta] = await read();
    assert.equal(meta.source_key, "meta:IG");
    assert.equal(meta.google_ads_campaign_id, null);
    assert.equal(meta.meta_campaign_id, "789");
    assert.equal(meta.meta_ad_id, attrs.ad_id);
    assert.equal(meta.meta_adset_id, null);
    await tx.acquisitionTouchpoint.update({ where: { acquisition_touchpoint_id: touch.acquisition_touchpoint_id },
      data: { session_attributes: { ...attrs, is_organic: true } } });
    assert.equal((await read())[0].meta_campaign_id, null);

    const sale = await tx.conversionEvent.create({ data: {
      lead_id, business_object_type: "lead", business_object_id: lead_id, event_type: "converted_lead",
      occurred_at: created_at, event_source: "test", conversion_value: 10, currency: "USD",
      transaction_id: lead_id, rule_version: "test",
    } });
    assert.equal((await read())[0].outcome_stage, "CLOSED_WON");
    const conversion_event_id = sale.conversion_event_id;
    await tx.conversionAdjustment.create({ data: {
      conversion_event_id, adjustment_type: "RETRACTION", financial_reference_id: lead_id,
      original_transaction_id: lead_id, occurred_at: created_at,
    } });
    assert.equal((await read())[0].outcome_stage, "CLOSED_LOST");
    await tx.conversionAdjustment.deleteMany({ where: { conversion_event_id } });
    await tx.conversionEvent.delete({ where: { conversion_event_id } });
    await tx.acquisitionTouchpoint.deleteMany({ where: { lead_id } });
    await tx.lead.delete({ where: { lead_id } });
    assert.deepEqual(await read(), []);
  });
});
