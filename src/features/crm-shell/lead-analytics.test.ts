import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { LEAD_CHART_COLORS, LEAD_CHART_NEON, LEAD_FUNNEL_STEPS, leadAnalytics, leadOutcome, type LeadAnalyticsRow } from "./lead-analytics";
import type { CrmLeadLink } from "./types";

const lead = (id: string, receivedAt: string, extra: Partial<LeadAnalyticsRow> = {}): LeadAnalyticsRow => ({
  id,
  receivedAt,
  sourceTag: "website",
  sourceDetail: null,
  contactTag: null,
  stageCode: "NEW_LEAD",
  stageClosed: false,
  converted: false,
  ...extra,
});

const link = (stage: string, extra: Partial<CrmLeadLink> = {}): CrmLeadLink => ({ projectId: "p", number: "R-1", archived: false, stage, ordered: false, sum: 0, paid: 0, ...extra });

test("a lead reaches each step only as far as its project went", () => {
  assert.deepEqual(leadOutcome(lead("a", "2026-12-01")), { reached: false, reachedTagged: false, verifiedWon: false, project: false, measure: false, proposal: false, ordered: false, paid: false, sum: 0, paidSum: 0 });
  assert.equal(leadOutcome(lead("a", "2026-12-01", { contactTag: "REACHED" })).reached, true);
  const measured = leadOutcome(lead("a", "2026-12-01"), link("measure", { sum: 900 }));
  assert.deepEqual([measured.reached, measured.project, measured.measure, measured.proposal, measured.ordered, measured.sum], [true, true, true, false, false, 0]);
  const paid = leadOutcome(lead("a", "2026-12-01"), link("install", { ordered: true, sum: 2000, paid: 500 }));
  assert.deepEqual([paid.measure, paid.proposal, paid.ordered, paid.paid, paid.sum, paid.paidSum], [true, true, true, true, 2000, 500]);
  const archived = leadOutcome(lead("a", "2026-12-01"), link("done", { archived: true, ordered: true, sum: 2000, paid: 2000 }));
  assert.deepEqual([archived.project, archived.ordered, archived.sum, archived.paidSum], [false, false, 0, 0]);
});

test("the funnel, the sources and the money add up from the leads and their projects", () => {
  const rows = [
    lead("w1", "2026-12-01T18:00:00Z"),
    lead("w2", "2026-12-02T18:00:00Z", { contactTag: "REACHED" }),
    lead("f1", "2026-12-02T19:00:00Z", { sourceTag: "meta", sourceDetail: "FB" }),
    lead("f2", "2026-12-03T19:00:00Z", { sourceTag: "meta", sourceDetail: "FB", converted: true }),
  ];
  const links = { w2: link("proposal", { sum: 1500 }), f2: link("done", { ordered: true, sum: 3000, paid: 3000 }) };
  const result = leadAnalytics(rows, links);
  assert.deepEqual(result.funnel.map((step) => [step.key, step.count]), [["leads", 4], ["reached", 2], ["project", 2], ["measure", 2], ["proposal", 2], ["ordered", 1], ["paid", 1]]);
  assert.equal(result.totals.conversion, 25);
  assert.equal(result.totals.sum, 3000);
  assert.equal(result.totals.averageOrder, 3000);
  const fb = result.sources.find((source) => source.key === "meta:FB");
  assert.ok(fb);
  assert.deepEqual([fb.leads, fb.ordered, fb.conversion, fb.sum, fb.paidSum], [2, 1, 50, 3000, 3000]);
  const site = result.sources.find((source) => source.key === "website");
  assert.ok(site);
  assert.deepEqual([site.leads, site.ordered, site.sum], [2, 0, 0]);
});

test("short periods go by day with quiet days as zeros, long ones by week", () => {
  const short = leadAnalytics([lead("a", "2026-12-01"), lead("b", "2026-12-04")]);
  assert.equal(short.dynamics.unit, "day");
  assert.deepEqual(short.dynamics.buckets.map((bucket) => [bucket.key, bucket.leads]), [["2026-12-01", 1], ["2026-12-02", 0], ["2026-12-03", 0], ["2026-12-04", 1]]);
  const long = leadAnalytics([lead("a", "2026-10-01"), lead("b", "2026-10-02"), lead("c", "2026-12-10")]);
  assert.equal(long.dynamics.unit, "week");
  assert.equal(long.dynamics.buckets[0].key, "2026-09-28");
  assert.equal(long.dynamics.buckets[0].leads, 2);
  assert.equal(long.dynamics.buckets.reduce((sum, bucket) => sum + bucket.leads, 0), 3);
  assert.equal(long.dynamics.buckets.at(-1)?.key, "2026-12-07");
});

test("no leads, no division by zero", () => {
  const empty = leadAnalytics([]);
  assert.equal(empty.totals.conversion, 0);
  assert.equal(empty.totals.averageOrder, 0);
  assert.deepEqual(empty.dynamics.buckets, []);
});


test("verified wins come from canonical outcome, not a planned installation, raw status or payment alone", () => {
  const rows = [
    lead("scheduled", "2026-12-01", { sourceTag: "meta", sourceDetail: "FB", converted: true }),
    lead("raw", "2026-12-02", { sourceTag: "meta", sourceDetail: "FB", stageCode: "CLOSED_WON" }),
    lead("confirmed", "2026-12-03", { sourceTag: "meta", sourceDetail: "FB", stageCode: "CLOSED_WON", outcomeStage: "CLOSED_WON" }),
    lead("refund", "2026-12-04", { sourceTag: "meta", sourceDetail: "FB", outcomeStage: "CLOSED_LOST" }),
    lead("archive", "2026-12-05", { sourceTag: "meta", sourceDetail: "IG", outcomeStage: "CLOSED_WON" }),
    lead("ambiguous-meta", "2026-12-06", { sourceTag: "meta", sourceDetail: null, outcomeStage: "CLOSED_WON" }),
  ];
  const result = leadAnalytics(rows, {
    scheduled: link("install", { ordered: true, sum: 6057 }),
    refund: link("done", { ordered: true, sum: 800, paid: 800 }),
    archive: link("done", { archived: true, ordered: true, sum: 1000, paid: 1000 }),
  });
  const fb = result.sources.find(source => source.key === "meta:FB");
  assert.deepEqual([fb?.leads, fb?.verifiedWon, fb?.verifiedConversion, fb?.ordered], [4, 1, 25, 2]);
  assert.equal(result.sources.find(source => source.key === "meta")?.verifiedWon, 1);
  assert.equal(result.sources.find(source => source.key === "meta:IG")?.verifiedWon, 0);
  assert.equal(result.totals.verifiedWon, 2);
  assert.equal(result.totals.reachedTagged, 0);
  assert.equal(result.dynamics.buckets.reduce((n, day) => n + day.verifiedWon, 0), 2);
});

test("a funnel step has the colour of its column on the projects board, and no two steps share one", () => {
  const board = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8").match(/const ORDER_KANBAN_FUNNEL = \[[\s\S]*?\n\];/)?.[0] ?? "";
  const column = (id: string) => board.match(new RegExp(`id: '${id}'.*? color: '(#[0-9a-f]{6})'`))?.[1];
  const step = (key: string) => LEAD_FUNNEL_STEPS.find((item) => item.key === key)?.color;
  for (const [key, id] of [["leads", "lead"], ["reached", "consult"], ["measure", "measure"], ["proposal", "proposal"], ["ordered", "install"], ["paid", "payment"]]) {
    assert.ok(column(id), id);
    assert.equal(step(key), column(id), key);
  }
  for (const tone of ["color", "neon"] as const) assert.equal(new Set(LEAD_FUNNEL_STEPS.map((item) => item[tone])).size, LEAD_FUNNEL_STEPS.length);
  // The chart speaks the funnel's language: the same blue for leads, the same green for orders.
  assert.deepEqual(LEAD_CHART_COLORS, { leads: step("leads"), verifiedWon: step("ordered") });
  const neon = (key: string) => LEAD_FUNNEL_STEPS.find((item) => item.key === key)?.neon;
  assert.deepEqual(LEAD_CHART_NEON, { leads: neon("leads"), verifiedWon: neon("ordered") });
  assert.deepEqual(leadAnalytics([lead("a", "2026-12-01")]).funnel.map((item) => item.neon), LEAD_FUNNEL_STEPS.map((item) => item.neon));
});
