import { createHash } from "node:crypto";
import { historyMatches, snapshotOf, type HistoryInput, type HistoryLead, type LeadHistorySnapshot } from "./lead-reconciliation-core";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export function snapshotDigest(snapshot: LeadHistorySnapshot) {
  return sha(JSON.stringify(snapshot));
}

/** Deterministic per lead+snapshot, so replay cannot add another note. */
export function historyActivityId(leadId: string, snapshot: LeadHistorySnapshot): string {
  const h = sha("lead-history-v1:" + leadId + ":" + snapshotDigest(snapshot));
  return [h.slice(0, 8), h.slice(8, 12), "5" + h.slice(13, 16), "a" + h.slice(17, 20), h.slice(20, 32)].join("-");
}

type Latest = Map<string, LeadHistorySnapshot>;
type PlanRow = {
  row: number;
  state: "ready" | "unmatched" | "ambiguous" | "duplicate" | "stale" | "already";
  lead_id?: string;
  updated_at?: string;
  current_digest?: string;
  snapshot?: LeadHistorySnapshot;
};

export function planHistoryImport(rows: HistoryInput[], leads: HistoryLead[], latest: Latest) {
  const plan: PlanRow[] = rows.map((input, index) => {
    const matches = leads.filter(lead => historyMatches(input, lead));
    if (matches.length !== 1) return { row: index + 1, state: matches.length ? "ambiguous" : "unmatched" };
    const lead = matches[0], snapshot = snapshotOf(input), prior = latest.get(lead.lead_id);
    const digest = snapshotDigest(snapshot);
    const current_digest = prior ? snapshotDigest(prior) : "";
    const state = current_digest === digest ? "already" : prior && Date.parse(prior.checked_at) >= Date.parse(snapshot.checked_at) ? "stale" : "ready";
    return { row: index + 1, state, lead_id: lead.lead_id, updated_at: lead.updated_at.toISOString(), current_digest, snapshot };
  });
  // Never apply two competing observations for one exact lead in a batch.
  const multiplicity = new Map<string, number>();
  for (const entry of plan) if (entry.lead_id) multiplicity.set(entry.lead_id, (multiplicity.get(entry.lead_id) ?? 0) + 1);
  for (const entry of plan) if (entry.lead_id && (multiplicity.get(entry.lead_id) ?? 0) > 1) entry.state = "duplicate";
  const counts = { ready: 0, unmatched: 0, ambiguous: 0, duplicate: 0, stale: 0, already: 0 };
  for (const entry of plan) counts[entry.state]++;
  // Revision-bound token covers source rows, exact lead IDs, current lead revisions and previous evidence.
  const token = sha(JSON.stringify({ rows, plan }));
  return { token, counts, plan };
}
