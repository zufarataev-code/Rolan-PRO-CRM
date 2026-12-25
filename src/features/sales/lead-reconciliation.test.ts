import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { historyMatches, normalizeHistoryInput, normalizeSnapshot, snapshotOf, summarizeHistoricalTouches, type HistoryLead } from "./lead-reconciliation-core";
import { historyActivityId, planHistoryImport } from "./lead-reconciliation-plan";

const now = Date.parse("2026-12-24T18:00:00Z");
const lead: HistoryLead = {
  lead_id: "b44ab782-030c-4605-8070-31531a6f889f",
  name: "Example Customer", phone: "+13105550100", email: "example@example.test",
  created_at: new Date("2026-12-23T18:01:08Z"), updated_at: new Date("2026-12-24T13:00:00Z"),
};
const input = {
  identity: { name: " Example   Customer ", phone: "310-555-0100", email: "EXAMPLE@example.test", created_minute: "2026-12-23T10:01:00-08:00" },
  checked_at: "2026-12-24T09:00:00-08:00",
  decision: "response_observed",
  decision_detail: "Customer asked about availability.",
  next_action: "Review existing task.",
  next_touch_at: "2026-12-24T12:00:00-08:00",
  events: [
    { at: "2026-12-23T10:04:00-08:00", channel: "email", direction: "in", source_ref: "mail-b", detail: "When can we talk?" },
    { at: "2026-12-23T10:03:00-08:00", channel: "email", direction: "out", source_ref: "mail-a", detail: "Sent." },
    { at: "2026-12-23T10:02:00-08:00", channel: "zadarma_recording", direction: "out", source_ref: "recording-a", detail: "Result unverified." },
  ],
};
const row = () => normalizeHistoryInput(input, now)!;

test("exact identity and creation minute, no fallback to similar name or contact alone", () => {
  assert.ok(historyMatches(row(), lead));
  assert.ok(!historyMatches(row(), { ...lead, phone: "+13105550101" }));
  assert.ok(!historyMatches(row(), { ...lead, name: "Different customer" }));
  assert.ok(!historyMatches(row(), { ...lead, created_at: new Date("2026-12-23T18:00:59Z") }));
  assert.ok(!historyMatches(row(), { ...lead, email: null }));
});

test("bad times, nonexistent contact identifiers, invented response and future events reject", () => {
  assert.equal(normalizeHistoryInput({...input, identity:{...input.identity, phone:"", email:""}}, now), null);
  assert.equal(normalizeHistoryInput({...input, identity:{...input.identity, created_minute:"2026-12-23T18:01:08Z"}}, now), null);
  assert.equal(normalizeHistoryInput({...input, identity:{...input.identity, created_minute:"2026-12-23T18:01:00"}}, now), null);
  assert.equal(normalizeHistoryInput({...input, events:input.events.slice(1)}, now), null);
  assert.equal(normalizeHistoryInput({...input, checked_at:"2026-12-25T00:00:00Z"}, now), null);
  assert.equal(normalizeHistoryInput({...input, events:[...input.events,{...input.events[0],at:"2026-12-25T00:00:00Z"}]}, now), null);
  assert.equal(normalizeHistoryInput({...input, decision:"declined"}, now), null, "refusal cannot have another scheduled contact suggestion");
});

test("historical events sort by real original time, preserve distinct source messages, deduplicate exact observation", () => {
  const result = normalizeHistoryInput({...input, events:[...input.events,input.events[0],{...input.events[0],detail:"Second distinct message"}]}, now)!;
  assert.equal(result.events.length, 4);
  const summary = summarizeHistoricalTouches(result);
  assert.equal(summary.first_call?.source_ref, "recording-a");
  assert.equal(summary.first_outreach?.source_ref, "recording-a");
  assert.equal(summary.first_email?.source_ref, "mail-a");
  assert.equal(summary.last_reply?.source_ref, "mail-b");
  assert.equal(normalizeSnapshot(result, now)?.checked_at, "2026-12-24T17:00:00.000Z");
});

test("preview ties to exact lead, duplicate input and ambiguous matches cannot apply", () => {
  const one = planHistoryImport([row()], [lead], new Map());
  assert.equal(one.counts.ready, 1);
  assert.equal(one.plan[0].lead_id, lead.lead_id);
  const zero = planHistoryImport([row()], [], new Map());
  assert.equal(zero.counts.unmatched, 1);
  const ambiguous = planHistoryImport([row()], [lead, {...lead, lead_id:"duplicate"}], new Map());
  assert.equal(ambiguous.counts.ambiguous, 1);
  const duplicate = planHistoryImport([row(),row()], [lead], new Map());
  assert.equal(duplicate.counts.duplicate, 2);
  assert.equal(duplicate.counts.ready, 0);
});

test("preview token changes with live revision, exact repeat is already, old snapshot cannot replace newer", () => {
  const snapshot = snapshotOf(row());
  const one = planHistoryImport([row()], [lead], new Map());
  const revised = planHistoryImport([row()], [{ ...lead, updated_at: new Date("2026-12-24T13:01:00Z") }], new Map());
  assert.notEqual(one.token, revised.token);
  const repeat = planHistoryImport([row()], [lead], new Map([[lead.lead_id,snapshot]]));
  assert.equal(repeat.counts.already,1);
  assert.notEqual(one.token, repeat.token);
  const stale = planHistoryImport([row()], [lead], new Map([[lead.lead_id,{...snapshot, checked_at:"2026-12-24T17:30:00.000Z"}]]));
  assert.equal(stale.counts.stale,1);
  const id = historyActivityId(lead.lead_id,snapshot);
  assert.equal(id, historyActivityId(lead.lead_id,snapshot));
  assert.match(id,/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(id, historyActivityId(lead.lead_id,{...snapshot,next_action:"changed"}));
});

test("historical route is owner session only and writes only immutable historical activity", () => {
  const route=readFileSync("app/api/v1/leads/history-reconciliation/route.ts","utf8");
  assert.match(route,/requireRequestSession\(request, \[ROLE_CODES\.OWNER\]\)/);
  assert.match(route,/auth\.session\.preview/);
  assert.match(route,/request\.headers\.get\("origin"\)/);
  assert.match(route,/payload\.action === "preview"[\s\S]+payload\.token !== plan\.token[\s\S]+activityLog\.createMany/);
  assert.match(route,/action_key: LEAD_RECONCILIATION_ACTION/);
  assert.match(route,/Serializable/);
  assert.match(route,/FOR SHARE/);
  assert.doesNotMatch(route,/tx\.(?:lead|deal|project|conversionEvent|metaCapiOutbox|notification|task)\.(?:create|update|delete|upsert)/);
  assert.doesNotMatch(route,/handleLeadMissedCall|ensureQualifiedLeadConversion|enqueueLeadStage|sendSms/);
});

test("TintWiz stage is optional, bounded, explicitly contact-only evidence and survives snapshot round trip", () => {
  const evidence = {stage:"proposal_viewed",project_ref:"PO #123",match:"contact_only"};
  const enriched = normalizeHistoryInput({...input,tintwiz_stage:evidence},now)!;
  assert.deepEqual(enriched.tintwiz_stage,evidence);
  assert.deepEqual(normalizeSnapshot(snapshotOf(enriched),now)?.tintwiz_stage,evidence);
  assert.equal(normalizeHistoryInput({...input,tintwiz_stage:{...evidence,stage:"closed_won"}},now),null);
  assert.equal(normalizeHistoryInput({...input,tintwiz_stage:{...evidence,match:"confirmed_project"}},now),null);
  assert.equal(normalizeHistoryInput({...input,tintwiz_stage:{...evidence,project_ref:""}},now),null);
  assert.ok(!normalizeHistoryInput(input,now)?.tintwiz_stage);
  assert.notEqual(historyActivityId(lead.lead_id,snapshotOf(enriched)),historyActivityId(lead.lead_id,snapshotOf(row())));
});
