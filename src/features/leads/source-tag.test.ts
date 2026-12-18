import assert from "node:assert/strict";
import test from "node:test";

import { callrailSourceFromNotes, detectLeadSource, evidenceFromStoredLead, resolveLeadSource, sourceChipLabel, sourceReason, sourceReport, sourceTagByCode, sourceView } from "./source-tag";
import { backfillLeadSources } from "./backfill-sources";
import { sourceColumns } from "./stamp-source";

test("click ids and utm pick Google Ads or Meta before the channel", () => {
  assert.equal(detectLeadSource({ gclid: "abc", channel: "website" }).code, "google_ads");
  assert.equal(detectLeadSource({ gbraid: "b", utmMedium: "cpc", utmSource: "google" }).code, "google_ads");
  assert.equal(detectLeadSource({ fbclid: "f", channel: "website" }).code, "meta");
  assert.equal(detectLeadSource({ utmSource: "instagram" }).detail, "IG");
  assert.equal(detectLeadSource({ utmSource: "facebook" }).detail, "FB");
});

test("a Google lead form is not the same chip as paid search", () => {
  assert.equal(detectLeadSource({ googleLeadForm: true, gclid: "x" }).code, "google_lead_form");
  assert.equal(detectLeadSource({ utmMedium: "lsa" }).code, "google_lead_form");
});

test("channel, referrer, referral and organic each have their own chip", () => {
  assert.equal(detectLeadSource({ channel: "callrail", callrailSource: "Google Organic" }).code, "call");
  assert.equal(detectLeadSource({ channel: "whatsapp" }).code, "whatsapp");
  assert.equal(detectLeadSource({ channel: "telegram" }).code, "telegram");
  assert.equal(detectLeadSource({ channel: "email" }).code, "email");
  assert.equal(detectLeadSource({ channel: "website" }).code, "website");
  assert.equal(detectLeadSource({ referrer: "https://www.yelp.com/biz/x" }).code, "yelp");
  assert.equal(detectLeadSource({ referralCode: "PARTNER1" }).code, "referral");
  assert.equal(detectLeadSource({ referrer: "https://www.google.com/maps/place/x" }).code, "organic");
  assert.equal(detectLeadSource({}).code, "unknown");
});

test("the AI stub runs only when the toggle is on and the rules found nothing", () => {
  const evidence = { channel: "website", message: "I saw you on Instagram" };
  assert.equal(detectLeadSource({ channel: "website" }).code, "website");
  assert.equal(resolveLeadSource({ message: "I saw you on Instagram" }, false).code, "unknown");
  const guessed = resolveLeadSource({ message: "I saw you on Instagram" }, true);
  assert.equal(guessed.code, "meta");
  assert.equal(guessed.method, "ai");
  assert.equal(sourceChipLabel(guessed), "Instagram · ИИ");
  assert.equal(resolveLeadSource(evidence, true).code, "website");
});

test("a manager can only pick a known source", () => {
  assert.equal(sourceTagByCode("yelp")?.method, "manual");
  assert.equal(sourceTagByCode("nope"), null);
});

test("the report counts leads and conversions inside 7, 30 and 90 days", () => {
  const now = Date.parse("2026-12-15T00:00:00Z");
  const report = sourceReport([
    { code: "website", createdAt: "2026-12-14T00:00:00Z", converted: true },
    { code: "call", createdAt: "2026-12-01T00:00:00Z", converted: false },
    { code: "yelp", createdAt: "2026-08-01T00:00:00Z", converted: true },
  ], now);
  assert.equal(report[7].find((row) => row.code === "website")?.conversions, 1);
  assert.equal(report[30].find((row) => row.code === "call")?.leads, 1);
  assert.equal(report[7].some((row) => row.code === "call"), false);
  assert.equal(report[90].some((row) => row.code === "yelp"), false);
});

test("the names older leads were stored under are read like the intakes", () => {
  assert.equal(detectLeadSource({ channel: "facebook_messenger" }).code, "meta");
  assert.equal(detectLeadSource({ channel: "facebook_messenger" }).detail, "FB");
  assert.equal(detectLeadSource({ channel: "callrail_review" }).code, "call");
  assert.equal(detectLeadSource({ channel: "website_landing" }).code, "website");
  assert.equal(detectLeadSource({ channel: "rolanpro.com" }).code, "website");
  assert.equal(detectLeadSource({ channel: "ai-chat" }).code, "website");
  assert.equal(detectLeadSource({ channel: "google_ads" }).code, "google_ads");
  assert.equal(detectLeadSource({ channel: "Google Ads" }).code, "google_ads");
  assert.equal(detectLeadSource({ channel: "google" }).code, "unknown");
  assert.equal(detectLeadSource({ channel: "legacy_order" }).code, "unknown");
});

test("a call from a Facebook ad is Facebook, a Facebook call is not Google Ads", () => {
  assert.equal(detectLeadSource({ channel: "callrail", callrailSource: "Facebook Paid" }).code, "meta");
  assert.equal(detectLeadSource({ channel: "callrail", callrailSource: "Facebook Paid" }).detail, "FB");
  assert.equal(detectLeadSource({ channel: "callrail", callrailSource: "Google Ads" }).code, "google_ads");
  assert.equal(detectLeadSource({ channel: "callrail", callrailSource: "RolanPro Website Visitors" }).code, "call");
});

test("the owner reads Meta as Facebook and Instagram, each with its colour and 3D icon", () => {
  assert.deepEqual(
    [sourceView("meta", "FB").label, sourceView("meta", "IG").label, sourceView("meta", null).label],
    ["Facebook", "Instagram", "Facebook / Instagram"],
  );
  assert.equal(sourceView("meta", "IG").key, "meta:IG");
  assert.equal(sourceView("meta", "IG").icon, "/brand/source/instagram.webp");
  assert.equal(sourceView("call").icon, "/brand/source/call.webp");
  assert.equal(sourceView("referral").label, "Рекомендация");
  assert.equal(sourceView("nope").label, "Не определён");
  assert.notEqual(sourceView("meta", "FB").color, sourceView("meta", "IG").color);
});

test("every source has its 3D icon on disk", async () => {
  const { existsSync } = await import("node:fs");
  for (const code of ["meta", "instagram", "google_ads", "google_lead_form", "website", "call", "whatsapp", "telegram", "email", "yelp", "referral", "organic", "unknown"]) {
    assert.ok(existsSync(`public/brand/source/${code}.webp`), code);
  }
  assert.ok(existsSync("public/brand/source/fluent-emoji-LICENSE.txt"));
});

test("the line under the tag says how the source was found", () => {
  const reason = (tag: ReturnType<typeof detectLeadSource>, evidence: Parameters<typeof detectLeadSource>[0], backfill = false) =>
    sourceReason({ code: tag.code, method: tag.method, raw: sourceColumns(tag, evidence, backfill).source_raw });
  const of = (evidence: Parameters<typeof detectLeadSource>[0], backfill = false) => reason(detectLeadSource(evidence), evidence, backfill);
  assert.equal(of({ channel: "website", gclid: "x" }), "по метке рекламы Google (gclid)");
  assert.equal(of({ channel: "meta_lead_ads", utmSource: "fb" }), "форма Meta Lead Ads");
  assert.equal(of({ channel: "messenger", utmSource: "facebook" }), "написал в Messenger");
  assert.equal(of({ channel: "callrail", callrailSource: "RolanPro Website Visitors" }), "звонок через CallRail · RolanPro Website Visitors");
  assert.equal(of({ channel: "whatsapp" }), "написал в WhatsApp");
  assert.equal(of({ channel: "website" }), "форма на сайте");
  assert.equal(of({ channel: "website", utmSource: "nextdoor" }), "форма на сайте · utm_source=nextdoor");
  assert.equal(of({ channel: "website" }, true), "форма на сайте · по старым данным");
  assert.equal(of({}), "меток нет — выберите источник вручную");
  assert.equal(sourceReason({ code: "yelp", method: "manual", raw: null }), "выбран вручную");
  assert.equal(sourceReason({ code: "meta", method: "ai", raw: null }), "угадан по тексту заявки — проверьте");
  assert.equal(sourceReason({ code: "website", method: "rule", raw: "not json" }), "форма на сайте");
});

test("an older call lead gives back its CallRail source from the notes", () => {
  assert.equal(callrailSourceFromNotes("CallRail: Google Ads · inbound · 42s · 2026-12-01 · rp_la_1"), "Google Ads");
  assert.equal(callrailSourceFromNotes("CallRail: null · inbound · 0s"), null);
  assert.equal(callrailSourceFromNotes("no call here"), null);
  const evidence = evidenceFromStoredLead({ source: "callrail", external_source: "callrail", notes: "CallRail: Google Ads · inbound · 42s" });
  assert.equal(detectLeadSource(evidence).code, "google_ads");
  assert.equal(detectLeadSource(evidenceFromStoredLead({ source: "facebook_messenger", external_source: null })).code, "meta");
  assert.equal(detectLeadSource(evidenceFromStoredLead({ source: "website_form", external_source: null, touch: { gclid: "g" } as never })).code, "google_ads");
  assert.equal(detectLeadSource(evidenceFromStoredLead({ source: null, external_source: "rolanpro.com" })).code, "website");
});

test("the backfill only turns «не определён» into a found source and leaves the rest", async () => {
  const leads = [
    { lead_id: "messenger", source: "facebook_messenger", external_source: null, notes: null, acquisition_touchpoints: [] },
    { lead_id: "call", source: "callrail", external_source: "callrail", notes: "CallRail: Facebook Paid · inbound · 30s", acquisition_touchpoints: [] },
    { lead_id: "blank", source: null, external_source: null, notes: "hello", acquisition_touchpoints: [] },
  ];
  const updates: Array<{ where: { lead_id: string; source_tag: string; NOT: unknown }; data: { source_tag: string; source_raw: string } }> = [];
  let findWhere: unknown;
  const db = {
    lead: {
      findMany: async (args: { where: unknown }) => { findWhere = args.where; return leads; },
      updateMany: async (args: never) => { updates.push(args); return { count: 1 }; },
    },
  };
  const dry = await backfillLeadSources(db as never, { write: false });
  assert.equal(updates.length, 0);
  assert.deepEqual(dry, { checked: 3, tagged: 2, stillUnknown: 1, found: { meta: 2 } });
  assert.deepEqual(findWhere, { source_tag: "unknown", NOT: { source_tag_method: "manual" } });
  await backfillLeadSources(db as never, { write: true });
  assert.deepEqual(updates.map((update) => [update.where.lead_id, update.data.source_tag]), [["messenger", "meta"], ["call", "meta"]]);
  assert.ok(updates.every((update) => update.where.source_tag === "unknown" && JSON.parse(update.data.source_raw).backfill === true));
});

test("a lead a manager tagged meanwhile is not counted as tagged by the backfill", async () => {
  const db = {
    lead: {
      findMany: async () => [{ lead_id: "x", source: "website", external_source: null, notes: null, acquisition_touchpoints: [] }],
      updateMany: async () => ({ count: 0 }),
    },
  };
  assert.deepEqual(await backfillLeadSources(db as never, { write: true }), { checked: 1, tagged: 0, stillUnknown: 1, found: {} });
});
