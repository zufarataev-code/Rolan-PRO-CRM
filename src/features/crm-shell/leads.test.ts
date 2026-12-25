import assert from "node:assert/strict";
import test from "node:test";

import { dayKey, filterLeads, LEAD_SCALE, leadFilters, leadRows, leadScaleStep, leadsInPeriod, leadSourceSummary, periodRange, stageChoices, weekDays, type ApiLead, type LeadStage } from "./leads";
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
  assert.deepEqual(leadFilters(tagged, stages).map((chip) => `${chip.id}:${chip.count}`), ["active:4", "tag:none:1", "tag:REACHED:1", "tag:NOT_REACHED:1", "tag:WRONG_PHONE:1", "NEW_LEAD:3", "CONTACTING:1", "closed:1"]);
  assert.deepEqual(filterLeads(tagged, "tag:REACHED", "").map((row) => row.id), ["a"]);
  assert.deepEqual(filterLeads(tagged, "tag:none", "").map((row) => row.id), ["c"]);
  const summary = leadSourceSummary(tagged);
  assert.deepEqual(summary.map((item) => [item.label, item.total, item.byTag.REACHED, item.byTag.NOT_REACHED, item.byTag.WRONG_PHONE, item.untagged]), [
    ["Meta · Lead Ads", 3, 1, 1, 0, 1],
    ["Сайт", 2, 0, 0, 1, 1],
  ]);
});

test("the stage scale: four steps by hand, then «Проект»; a closed lead stands off the scale", () => {
  assert.deepEqual(LEAD_SCALE.map((step) => step.code), ["NEW_LEAD", "CONTACTING", "CONTACTED", "QUALIFIED", "PROJECT_CREATED"]);
  assert.deepEqual(LEAD_SCALE.map((step) => step.manual), [true, true, true, true, false]);
  const at = (stageCode: string, stageClosed = false, converted = false) => leadScaleStep({ stageCode, stageClosed, converted });
  assert.equal(at("NEW_LEAD"), 0);
  assert.equal(at("LEAD"), 0, "the older code for a new lead");
  assert.equal(at("CONTACTED"), 2);
  assert.equal(at("QUALIFIED"), 3);
  assert.equal(at("CONSULTATION_SCHEDULED"), 4, "a workflow stage after the project counts as «Проект» reached");
  assert.equal(at("CLOSED_WON", true), 4);
  assert.equal(at("SPAM", true), -1);
  assert.equal(at("CONTACTED", false, true), 4, "a converted lead has its project");
});

test("the period filter counts days in local time, weeks from Monday", () => {
  const now = new Date(2026, 11, 16, 19, 30); // Wednesday, Dec 16
  const local = (day: number, hour = 12) => new Date(2026, 11, day, hour).toISOString();
  const items = [local(16, 8), local(16, 0), local(15, 23), local(14, 1), local(13, 22), local(7), local(1), local(10, 12)].map((receivedAt) => ({ receivedAt }));
  const count = (period: string, day = "") => leadsInPeriod(items, period, day, now).length;
  assert.equal(count("today"), 2);
  assert.equal(count("yesterday"), 1);
  assert.equal(count("week"), 4, "Monday Dec 14 to now");
  assert.equal(count("lastweek"), 3, "Dec 7 to Dec 13");
  assert.equal(count("30d"), 8);
  assert.equal(count("all"), 8);
  assert.equal(count("all", "2026-12-15"), 1, "a picked day narrows to that day");
  const [from, to] = periodRange("week", now)!;
  assert.deepEqual([dayKey(from), dayKey(to)], ["2026-12-14", "2026-12-21"]);
  const days = weekDays(items, "week", now);
  assert.deepEqual(days.map((day) => day.title), ["Пн 14", "Вт 15", "Ср 16", "Чт 17", "Пт 18", "Сб 19", "Вс 20"]);
  assert.deepEqual(days.map((day) => day.count), [1, 1, 2, 0, 0, 0, 0]);
  assert.deepEqual(days.map((day) => day.future), [false, false, false, true, true, true, true]);
  assert.equal(weekDays(items, "lastweek", now)[0].title, "Пн 7");
  assert.deepEqual(weekDays(items, "30d", now), [], "the day strip is only for a week");
});

test("historical observations filter independently without rewriting the working stage or call tag", () => {
  const reconciliation = {
    checked_at:"2026-12-24T17:00:00Z", decision:"declined" as const, decision_detail:"Explicit refusal in email",
    next_action:"No further outreach", next_touch_at:null, events:[
      {at:"2026-12-24T16:00:00Z",channel:"email" as const,direction:"in" as const,source_ref:"ref",detail:"No thank you"},
    ],
  };
  const data=leadRows([lead("a","NEW_LEAD",{historical_reconciliation:reconciliation}),lead("b","NEW_LEAD")],stages,now);
  assert.equal(data[0].stageCode,"NEW_LEAD");
  assert.equal(data[0].contactTag,null);
  assert.equal(data[0].stageClosed,false);
  assert.equal(data[0].reconciliation?.decision,"declined");
  assert.deepEqual(filterLeads(data,"history:declined","").map(r=>r.id),["a"]);
  assert.deepEqual(filterLeads(data,"history:none","").map(r=>r.id),["b"]);
  assert.ok(leadFilters(data,stages).some(chip=>chip.id==="history:declined"&&chip.count===1));
});

test("TintWiz proposal evidence is separately filterable and does not alter actual CRM stage or outcome", () => {
  const reconciliation = { checked_at:"2026-12-24T17:00:00Z", decision:"review" as const, decision_detail:"Same contact only", next_action:"Check project", next_touch_at:null, events:[], tintwiz_stage:{stage:"proposal_viewed" as const,project_ref:"PO #123",match:"contact_only" as const} };
  const data=leadRows([lead("a","NEW_LEAD",{historical_reconciliation:reconciliation}),lead("b","NEW_LEAD")],stages,now);
  assert.equal(data[0].stageCode,"NEW_LEAD");
  assert.equal(data[0].outcomeStage,null);
  assert.equal(data[0].contactTag,null);
  assert.deepEqual(filterLeads(data,"tintwiz:proposal_viewed", "").map(r=>r.id),["a"]);
  assert.ok(leadFilters(data,stages).some(chip=>chip.id==="tintwiz:proposal_viewed"&&chip.count===1));
});
