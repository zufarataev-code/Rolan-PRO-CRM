import assert from "node:assert/strict";
import test from "node:test";

import { filterLeads, leadFilters, leadRows, leadSourceSummary, stageChoices, type ApiLead, type LeadStage } from "./leads";
import { LEAD_STAGES } from "../sales/lead-stages";

const stages = LEAD_STAGES as unknown as LeadStage[];
const now = Date.parse("2026-11-18T08:00:00Z");
const lead = (id: string, code: string, extra: Partial<ApiLead> = {}): ApiLead => ({
  lead_id: id, name: `Lead ${id}`, phone: "+13105550100", email: null, source: "website", notes: null,
  pipeline_status: { status_code: code, name_ru: code, is_closed: ["DISQUALIFIED", "CLOSED_LOST", "SPAM", "CLOSED_WON"].includes(code) },
  created_at: "2026-11-17T20:00:00Z", ...extra,
});
const rows = leadRows([
  lead("a", "NEW_LEAD", { notes: "Smart film for office", claimed_at: "2026-11-18T07:55:00Z" }),
  lead("b", "CONTACTED", { outcome_stage: "CLOSED_WON" }),
  lead("c", "SPAM", { stage_history: [{ occurred_at: "2026-11-17T21:00:00Z", pipeline_status_code: "SPAM", reason: "дубль" }] }),
  lead("d", "QUALIFIED", { source: "callrail", claimed_at: "2026-11-18T06:00:00Z" }),
  { ...lead("e", "NEW_LEAD"), pipeline_status: null },
], stages, now);

test("leads are arranged the way the working screen arranges them", () => {
  assert.deepEqual(rows.map((row) => row.id), ["a", "b", "c", "d"]);
  const [a, b, c, d] = rows;
  assert.equal(a.stageName, "Новый лид");
  assert.equal(a.beingConverted, true);
  assert.equal(d.beingConverted, false, "a reservation older than ten minutes is no longer shown");
  assert.deepEqual([b.statusCode, b.stageCode, b.stageClosed, b.stageLocked], ["CONTACTED", "CLOSED_WON", true, true]);
  assert.deepEqual(c.history, [{ at: "2026-11-17T21:00:00Z", stage: "Спам / дубль", reason: "дубль" }]);
  assert.equal(d.sourceLabel, "Звонок · CallRail");
});

test("filters: active, closed, one stage, and search", () => {
  assert.deepEqual(filterLeads(rows, "active", "").map((row) => row.id), ["a", "d"]);
  assert.deepEqual(filterLeads(rows, "closed", "").map((row) => row.id), ["b", "c"]);
  assert.deepEqual(filterLeads(rows, "QUALIFIED", "").map((row) => row.id), ["d"]);
  assert.deepEqual(filterLeads(rows, "active", "smart FILM").map((row) => row.id), ["a"]);
  assert.deepEqual(leadFilters(rows, stages).map((chip) => `${chip.id}:${chip.count}`), ["active:2", "tag:none:2", "NEW_LEAD:1", "QUALIFIED:1", "closed:2"]);
});

test("only manual stages can be chosen, plus the stage the lead is in", () => {
  const codes = stageChoices(rows[1], stages).map((choice) => choice.code);
  assert.ok(codes.includes("CLOSED_WON"));
  assert.ok(!codes.includes("PROPOSAL_SENT"));
  assert.deepEqual(stageChoices(rows[0], stages).map((choice) => choice.code), stages.filter((stage) => stage.manual).map((stage) => stage.code));
});

test("call outcome tags: row field, filter chips and the per-source summary", () => {
  const tagged = leadRows([
    lead("a", "NEW_LEAD", { source: "meta_lead_ads", contact_tag: "REACHED" }),
    lead("b", "CONTACTING", { source: "meta_lead_ads", contact_tag: "NOT_REACHED" }),
    lead("c", "NEW_LEAD", { source: "meta_lead_ads" }),
    lead("d", "NEW_LEAD", { source: "website", contact_tag: "WRONG_PHONE" }),
    lead("e", "SPAM", { source: "website", contact_tag: "BOGUS" as never }),
  ], stages, now);
  assert.deepEqual(tagged.map((row) => row.contactTag), ["REACHED", "NOT_REACHED", null, "WRONG_PHONE", null]);
  assert.deepEqual(leadFilters(tagged, stages).map((chip) => `${chip.id}:${chip.count}`), ["active:4", "channel:meta:3", "tag:none:1", "tag:REACHED:1", "tag:NOT_REACHED:1", "tag:WRONG_PHONE:1", "NEW_LEAD:3", "CONTACTING:1", "closed:1"]);
  assert.deepEqual(filterLeads(tagged, "tag:REACHED", "").map((row) => row.id), ["a"]);
  assert.deepEqual(filterLeads(tagged, "tag:none", "").map((row) => row.id), ["c"]);
  const summary = leadSourceSummary(tagged);
  assert.deepEqual(summary.map((item) => [item.label, item.total, item.byTag.REACHED, item.byTag.NOT_REACHED, item.byTag.WRONG_PHONE, item.untagged]), [
    ["Meta · Lead Ads", 3, 1, 1, 0, 1],
    ["Сайт", 2, 0, 0, 1, 1],
  ]);
});

test("paid channels filter the same leads; a real callback request appears without creating any project", () => {
  const rows = leadRows([
    { ...lead("fixture","NEW_LEAD"), lead_id: "meta-example", source: "meta_lead_ads", inbox_channel: "meta" },
    { ...lead("fixture","NEW_LEAD"), lead_id: "google-example", source: "website", inbox_channel: "google_ads",
      website_updates: [{ kind: "callback_requested", revision: 3, request_message: "Tomorrow, 3–4 pm PT" }] },
    { ...lead("fixture","NEW_LEAD"), lead_id: "organic-example", source: "website" },
  ], stages);
  assert.deepEqual(filterLeads(rows,"channel:meta","").map(r=>r.id),["meta-example"]);
  assert.deepEqual(filterLeads(rows,"channel:google_ads","").map(r=>r.id),["google-example"]);
  assert.equal(rows.find(r=>r.id==="google-example")?.callbackPreference,"Tomorrow, 3–4 pm PT");
  assert.ok(leadSourceSummary(rows).some(s=>s.source==="google_ads" && s.total===1));
});
